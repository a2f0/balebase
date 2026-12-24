#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(CDPATH='' cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
REAL_BUN_BIN="$(command -v bun)"
export REAL_BUN_BIN
FIXTURE="$(mktemp -d "$REPO_ROOT/.staging-test.XXXXXX")"
trap 'rm -rf "$FIXTURE"' EXIT

mkdir -p "$FIXTURE/scripts/deploy" "$FIXTURE/scripts/lib" "$FIXTURE/terraform/scripts" \
  "$FIXTURE/terraform/stacks/staging" "$FIXTURE/.secrets/staging" "$FIXTURE/bin" \
  "$FIXTURE/packages/api" "$FIXTURE/packages/app-web" "$FIXTURE/packages/website"
cp "$REPO_ROOT/scripts/deploy/deployStaging.sh" "$FIXTURE/scripts/deploy/"
cp "$REPO_ROOT/scripts/lib/cloudflareEnv.sh" "$REPO_ROOT/scripts/lib/workerDeploy.sh" \
  "$FIXTURE/scripts/lib/"
cp "$REPO_ROOT/scripts/deploy/createStagingConfigs.ts" "$FIXTURE/scripts/deploy/"
cp "$REPO_ROOT/scripts/lib/parseJsonc.ts" "$FIXTURE/scripts/lib/"
cp "$REPO_ROOT/terraform/scripts/run.sh" "$FIXTURE/terraform/scripts/"
for verifier in checkDomains verifyDeployment verifyInboundEmail; do
  cat > "$FIXTURE/scripts/deploy/$verifier.sh" <<'EOF'
#!/usr/bin/env bash
printf 'verify %s tier=%s token=%s\n' "${BASH_SOURCE[0]##*/}" "${DEPLOY_TIER:-}" "${CLOUDFLARE_API_TOKEN:-}" >> "$MOCK_LOG"
EOF
done
for target in api app-web website; do
  cp "$REPO_ROOT/packages/$target/wrangler.jsonc" "$FIXTURE/packages/$target/"
done
STAGING_APP_ENV="$FIXTURE/.secrets/staging/app.env"
STAGING_SHARED_ENV="$FIXTURE/.secrets/staging/shared.env"
cat > "$STAGING_APP_ENV" <<'EOF'
TF_VAR_cloudflare_api_token=test-token
TF_VAR_cloudflare_account_id=test-account
BETTER_AUTH_SECRET=test-auth
PLAID_CLIENT_ID=test-plaid-client
PLAID_SECRET=test-plaid-secret
PLAID_TOKEN_ENCRYPTION_KEY=test-plaid-encryption
STRIPE_SECRET_KEY=sk_test_fixture
STRIPE_WEBHOOK_SECRET=whsec_fixture
STAGING_STRIPE_PRO_PRICE_ID=price_fixture
STAGING_STRIPE_PUBLISHABLE_KEY=pk_test_fixture
CLOUDFLARE_EMAIL_API_TOKEN=test-email-token
TF_STATE_ACCESS_KEY_ID=test-state-key
TF_STATE_SECRET_ACCESS_KEY=test-state-secret
EOF
cat > "$FIXTURE/bin/terraform" <<'EOF'
#!/usr/bin/env bash
printf 'terraform %s aws=%s\n' "$*" "${AWS_ACCESS_KEY_ID:-}" >> "$MOCK_LOG"
if [[ "$*" == *' output -raw d1_database_id' ]]; then
  printf '00000000-0000-4000-8000-000000000000\n'
elif [[ "$*" == *' output -raw d1_database_name' ]]; then
  printf 'fixture-db-staging\n'
elif [[ "$*" == *' output -raw r2_bucket_name' ]]; then
  printf 'fixture-objects-staging\n'
fi
EOF
cat > "$FIXTURE/bin/bun" <<'EOF'
#!/usr/bin/env bash
if [[ "$1" == "scripts/deploy/createStagingConfigs.ts" ]]; then
  exec "$REAL_BUN_BIN" "$@"
fi
printf 'bun %s VITE_API_URL=%s VITE_WEBSITE_URL=%s PUBLIC_APP_URL=%s PUBLIC_RELEASE_TIER=%s\n' \
  "$*" "${VITE_API_URL:-}" "${VITE_WEBSITE_URL:-}" "${PUBLIC_APP_URL:-}" "${PUBLIC_RELEASE_TIER:-}" >> "$MOCK_LOG"
EOF
cat > "$FIXTURE/bin/bunx" <<'EOF'
#!/usr/bin/env bash
[[ "$1" == "--bun" ]] || { echo 'Expected Wrangler to run on Bun' >&2; exit 1; }
shift
if [[ "$*" == *'secret put'* ]]; then
  secret_value="$(cat)"
  printf 'bunx %s token=%s account=%s value=%s\n' "$*" "${CLOUDFLARE_API_TOKEN:-}" "${CLOUDFLARE_ACCOUNT_ID:-}" "$secret_value" >> "$MOCK_LOG"
else
  printf 'bunx %s token=%s account=%s\n' "$*" "${CLOUDFLARE_API_TOKEN:-}" "${CLOUDFLARE_ACCOUNT_ID:-}" >> "$MOCK_LOG"
fi
EOF
chmod +x "$FIXTURE/bin/terraform" "$FIXTURE/bin/bun" "$FIXTURE/bin/bunx"

assert_release_preflight_order() {
  "$REAL_BUN_BIN" -e '
const lines = (await Bun.file(process.env.MOCK_LOG).text()).trim().split("\n");
const release = lines.findIndex((line) => /migrations apply|secret put|packages\/api deploy staging VITE/.test(line));
for (const command of ["packages/api deploy staging --check", "packages/app-web build:release staging --check"]) {
  const preflight = lines.findIndex((line) => line.includes(command));
  if (preflight < 0 || release < 0 || preflight >= release) throw new Error("Missing pre-deployment Sentry check: " + command);
}
'
}

export MOCK_LOG="$FIXTURE/commands.log"
PATH="$FIXTURE/bin:$PATH" DRY_RUN=1 bash "$FIXTURE/scripts/deploy/deployStaging.sh" > "$FIXTURE/output.log"
assert_release_preflight_order

[[ "$(grep -c 'wrangler deploy ' "$MOCK_LOG" || true)" -eq 2 ]] || {
  echo 'Expected two frontend staging dry-run deployments' >&2
  exit 1
}
for target in app-web website; do
  [[ "$(grep -cF "wrangler deploy --config $FIXTURE/packages/$target/wrangler.staging.jsonc --dry-run" "$MOCK_LOG" || true)" == 1 ]] || {
    echo "Missing $target staging dry-run deployment" >&2
    exit 1
  }
done
[[ "$(grep -cF "packages/api deploy staging VITE" "$MOCK_LOG" || true)" -eq 1 ]]
[[ "$(grep -cF "packages/app-web build:release staging VITE" "$MOCK_LOG" || true)" -eq 1 ]]
[[ "$(cat "$MOCK_LOG")" == *'VITE_API_URL=https://api-staging.balebase.com'* ]]
[[ "$(cat "$MOCK_LOG")" == *'VITE_WEBSITE_URL=https://website-staging.balebase.com'* ]]
[[ "$(cat "$MOCK_LOG")" == *'PUBLIC_APP_URL=https://app-staging.balebase.com'* ]]
[[ "$(grep -cF 'packages/website build VITE_API_URL= VITE_WEBSITE_URL= PUBLIC_APP_URL=https://app-staging.balebase.com PUBLIC_RELEASE_TIER=staging' "$MOCK_LOG" || true)" -eq 1 ]] || {
  echo 'Staging website build is not marked as the staging tier' >&2
  exit 1
}
if grep -Eq 'migrations apply|secret put|terraform .* apply|wrangler deploy .*wrangler\.jsonc' "$MOCK_LOG"; then
  echo 'Dry run attempted a remote mutation or production deployment' >&2
  exit 1
fi

"$REAL_BUN_BIN" -e '
import { readFileSync } from "node:fs";
import { join } from "node:path";
const root = process.argv[1];
const read = (app) => JSON.parse(readFileSync(join(root, "packages", app, "wrangler.staging.jsonc"), "utf8"));
const api = read("api");
if (api.upload_source_maps !== false) throw new Error("Staging must preserve disabled source-map uploads");
if (api.name !== "balebase-api-staging") throw new Error("API Worker name is not staging");
if (api.vars.BETTER_AUTH_URL !== "https://api-staging.balebase.com") throw new Error("API URL is not staging");
if (api.vars.CORS_ORIGIN !== "https://app-staging.balebase.com") throw new Error("CORS origin is not staging");
if (api.vars.INBOUND_EMAIL_DOMAIN !== "inbox-staging.balebase.com") throw new Error("Inbound email domain is not staging");
if (api.vars.PLAID_ENV !== "sandbox") throw new Error("Plaid environment is not sandbox");
if (api.vars.STRIPE_PUBLISHABLE_KEY !== "pk_test_fixture") throw new Error("Stripe publishable key is not staging");
if (api.d1_databases.length !== 1 || api.d1_databases[0].database_name !== "fixture-db-staging" || api.d1_databases[0].database_id !== "00000000-0000-4000-8000-000000000000") throw new Error("D1 binding ignored Terraform output");
if (api.r2_buckets.length !== 1 || api.r2_buckets[0].bucket_name !== "fixture-objects-staging") throw new Error("R2 binding ignored Terraform output");
if (JSON.stringify(api.triggers.crons) !== JSON.stringify(["* * * * *", "*/5 * * * *"])) throw new Error("Staging should keep the production maintenance schedule and recovery triggers");
if (api.queues.producers[0].binding !== "FINANCE_SYNC_QUEUE" || api.queues.producers[0].queue !== "balebase-api-staging-finance-sync" || api.queues.consumers[0].queue !== "balebase-api-staging-finance-sync") throw new Error("Staging must use its own finance queue");
if (read("app-web").name !== "balebase-client-staging") throw new Error("Client Worker name is not staging");
if (read("website").name !== "balebase-website-staging") throw new Error("Website Worker name is not staging");
for (const app of ["api", "app-web", "website"]) {
  const config = read(app);
  if (config.workers_dev !== false || config.preview_urls !== false) throw new Error("Staging " + app + " must serve only its custom domain");
}
' "$FIXTURE"

# The tier's optional shared.env loads first, and app.env overrides it.
cat > "$STAGING_SHARED_ENV" <<'EOF'
TF_VAR_cloudflare_api_token=shared-token
TF_VAR_cloudflare_account_id=test-account
EOF
sed -i.bak '/^TF_VAR_cloudflare_account_id=/d' "$STAGING_APP_ENV"
: > "$MOCK_LOG"
PATH="$FIXTURE/bin:$PATH" DRY_RUN=0 AUTO_APPROVE=1 bash "$FIXTURE/scripts/deploy/deployStaging.sh" > "$FIXTURE/output.log"
assert_release_preflight_order
if grep -q 'shared-token' "$MOCK_LOG"; then
  echo 'Staging shared.env overrode the app.env Cloudflare token' >&2
  exit 1
fi
for target in app-web website; do
  [[ "$(grep -cF "wrangler deploy --config $FIXTURE/packages/$target/wrangler.staging.jsonc token=test-token account=test-account" "$MOCK_LOG" || true)" -eq 1 ]] || {
    echo "Normal deployment did not target the $target staging Worker with staging credentials" >&2
    exit 1
  }
done
[[ "$(grep -cF "packages/api deploy staging VITE" "$MOCK_LOG" || true)" -eq 1 ]]
[[ "$(grep -cF "wrangler d1 migrations apply DB --remote --config $FIXTURE/packages/api/wrangler.staging.jsonc token=test-token account=test-account" "$MOCK_LOG" || true)" -eq 1 ]]
for secret_name in BETTER_AUTH_SECRET PLAID_CLIENT_ID PLAID_SECRET PLAID_TOKEN_ENCRYPTION_KEY STRIPE_SECRET_KEY STRIPE_WEBHOOK_SECRET; do
  [[ "$(grep -cF "wrangler secret put $secret_name --config $FIXTURE/packages/api/wrangler.staging.jsonc token=test-token account=test-account" "$MOCK_LOG" || true)" -eq 1 ]] || {
    echo "Normal deployment did not upload $secret_name to the staging API" >&2
    exit 1
  }
done
[[ "$(cat "$MOCK_LOG")" == *'value=sk_test_fixture'* ]]
[[ "$(cat "$MOCK_LOG")" == *'value=test-auth'* ]]
if grep -q 'secret put CHECKR_' "$MOCK_LOG"; then
  echo 'Normal deployment uploaded unset optional Checkr secrets' >&2
  exit 1
fi
[[ "$(grep -cF "terraform -chdir=$FIXTURE/terraform/stacks/staging apply -auto-approve aws=test-state-key" "$MOCK_LOG" || true)" -eq 1 ]]
for verifier in checkDomains verifyDeployment verifyInboundEmail; do
  [[ "$(grep -cF "verify $verifier.sh tier=staging token=test-token" "$MOCK_LOG" || true)" -eq 1 ]] || {
    echo "Normal deployment did not run $verifier for staging" >&2
    exit 1
  }
done
if grep -Eq 'wrangler deploy .*wrangler\.jsonc|terraform .*stacks/prod' "$MOCK_LOG"; then
  echo 'Normal deployment targeted production resources' >&2
  exit 1
fi

sed -i.bak 's/sk_test_fixture/sk_live_fixture/' "$STAGING_APP_ENV"
: > "$MOCK_LOG"
if PATH="$FIXTURE/bin:$PATH" DRY_RUN=1 bash "$FIXTURE/scripts/deploy/deployStaging.sh" > "$FIXTURE/output.log" 2>&1; then
  echo 'Staging accepted a live Stripe key' >&2
  exit 1
fi
[[ ! -s "$MOCK_LOG" ]] || { echo 'Staging ran commands after rejecting a live Stripe key' >&2; exit 1; }

sed -i.bak -e 's/sk_live_fixture/sk_test_fixture/' -e 's/pk_test_fixture/pk_live_fixture/' "$STAGING_APP_ENV"
: > "$MOCK_LOG"
if PATH="$FIXTURE/bin:$PATH" DRY_RUN=1 bash "$FIXTURE/scripts/deploy/deployStaging.sh" > "$FIXTURE/output.log" 2>&1; then
  echo 'Staging accepted a live Stripe publishable key' >&2
  exit 1
fi
[[ ! -s "$MOCK_LOG" ]] || { echo 'Staging ran commands after rejecting a live publishable key' >&2; exit 1; }

echo 'Staging deployment isolation checks passed.'

# The customer-forwarding release can precede the platform cutover. Once an
# operator opts in, two active addresses in the wrong tenant must still fail.
cp "$REPO_ROOT/scripts/deploy/verifyInboundEmail.sh" "$FIXTURE/scripts/deploy/"
verify_bindings() {
  DEPLOY_TIER=staging PATH="$FIXTURE/bin:$PATH" bash "$FIXTURE/scripts/deploy/verifyInboundEmail.sh" --bindings-only
}
cat > "$FIXTURE/bin/curl" <<'STUB'
#!/usr/bin/env bash
case "$*" in
  *'zones?name=balebase.com'*) echo '{"result":[{"id":"fixture-zone"}]}' ;;
  *'workers/scripts/balebase-api-staging/settings'*)
    jq -n --arg org "${TEST_WORKER_ORG:-balebase-workspace}" '{success:true,result:{bindings:[{type:"plain_text",name:"PLATFORM_MAILBOX_ORGANIZATION_ID",text:$org},{type:"d1",name:"DB",database_id:"fixture-db-id"}]}}' ;;
  *'d1/database/fixture-db-id/query'*)
    jq -e '.sql | contains("legal@inbox-staging.balebase.com")' >/dev/null || exit 2
    jq -n --arg org "${TEST_RECIPIENT_ORG:?}" '{success:true,result:[{results:[{recipients:2,organizations:1,organization_id:$org}]}]}' ;;
  *'zones/fixture-zone/dns_records'*)
    jq -n --arg target "${TEST_MX_TARGET:-route1.mx.cloudflare.net}" '{success:true,result:[{content:$target},{content:"route2.mx.cloudflare.net"},{content:"route3.mx.cloudflare.net"}]}' ;;
  *) exit 2 ;;
esac
STUB
chmod +x "$FIXTURE/bin/curl"
verify_bindings
echo 'TF_VAR_platform_mailbox_organization_id=balebase-workspace' >> "$STAGING_APP_ENV"
if TEST_RECIPIENT_ORG=other-workspace verify_bindings; then
  echo 'Platform inbox verification accepted the wrong workspace' >&2
  exit 1
fi
if TEST_WORKER_ORG=other-workspace TEST_RECIPIENT_ORG=balebase-workspace verify_bindings; then
  echo 'Platform inbox verification accepted the wrong deployed Worker configuration' >&2
  exit 1
fi
if TEST_MX_TARGET=mx.other-provider.test TEST_RECIPIENT_ORG=balebase-workspace verify_bindings; then
  echo 'Platform inbox verification accepted mixed MX providers' >&2
  exit 1
fi
TEST_RECIPIENT_ORG=balebase-workspace verify_bindings

: > "$MOCK_LOG"
if TEST_RECIPIENT_ORG=other-workspace PATH="$FIXTURE/bin:$PATH" bash "$FIXTURE/terraform/scripts/run.sh" staging apply -auto-approve; then
  echo 'Terraform accepted platform addresses in the wrong workspace' >&2
  exit 1
fi
[[ ! -s "$MOCK_LOG" ]] || { echo 'Terraform ran before checking the workspace' >&2; exit 1; }
