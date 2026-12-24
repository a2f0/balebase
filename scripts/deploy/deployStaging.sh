#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR="$(CDPATH='' cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

# shellcheck source=scripts/lib/cloudflareEnv.sh
# shellcheck disable=SC1091
source "$SCRIPT_DIR/../lib/cloudflareEnv.sh"
# shellcheck source=scripts/lib/workerDeploy.sh
# shellcheck disable=SC1091
source "$SCRIPT_DIR/../lib/workerDeploy.sh"
load_staging_api_env "$REPO_ROOT"

STAGING_D1_DATABASE_ID="$(
  bash "$REPO_ROOT/terraform/scripts/run.sh" staging output -raw d1_database_id
)"
STAGING_D1_DATABASE_NAME="$(
  bash "$REPO_ROOT/terraform/scripts/run.sh" staging output -raw d1_database_name
)"
STAGING_R2_BUCKET_NAME="$(
  bash "$REPO_ROOT/terraform/scripts/run.sh" staging output -raw r2_bucket_name
)"
export STAGING_D1_DATABASE_ID STAGING_D1_DATABASE_NAME STAGING_R2_BUCKET_NAME
if [[ ! "$STAGING_D1_DATABASE_ID" =~ ^[0-9a-fA-F-]{36}$ ]]; then
  echo "ERROR: Staging Terraform has no valid D1 database ID." >&2
  exit 1
fi
if [[ -z "$STAGING_D1_DATABASE_NAME" || -z "$STAGING_R2_BUCKET_NAME" ]]; then
  echo "ERROR: Staging Terraform has no D1 database or R2 bucket name." >&2
  exit 1
fi

cd "$REPO_ROOT"
echo "Running repository checks..."
bun --bun run check
bun --bun run test
bun scripts/deploy/createStagingConfigs.ts

bun --bun run --cwd "$REPO_ROOT/packages/api" deploy staging --check
bun --bun run --cwd "$REPO_ROOT/packages/app-web" build:release staging --check

api_config="$REPO_ROOT/packages/api/wrangler.staging.jsonc"
if [[ "${DRY_RUN:-0}" == "1" ]]; then
  bun --bun run --cwd "$REPO_ROOT/packages/api" deploy staging
else
  release_api_worker "$REPO_ROOT" "$api_config" staging
fi

build_staging_frontends "$REPO_ROOT"
deploy_staging_frontends "$REPO_ROOT"
if [[ "${DRY_RUN:-0}" == "1" ]]; then
  echo "Staging dry run completed."
  exit 0
fi

DEPLOY_TIER=staging bash "$SCRIPT_DIR/checkDomains.sh"
apply_args=(apply -input=true)
if [[ "${AUTO_APPROVE:-0}" == "1" ]]; then
  apply_args=(apply -auto-approve)
fi
bash "$REPO_ROOT/terraform/scripts/run.sh" staging "${apply_args[@]}"
DEPLOY_TIER=staging bash "$SCRIPT_DIR/verifyDeployment.sh"
DEPLOY_TIER=staging bash "$SCRIPT_DIR/verifyInboundEmail.sh"
echo "Staging deployment completed."
