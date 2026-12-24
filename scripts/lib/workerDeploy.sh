#!/usr/bin/env bash

# Steps shared by the production and staging deploy scripts. Load the tier's
# environment with cloudflareEnv.sh before calling them.

# Load staging's credentials and application secrets, which never come from the
# caller's environment, and refuse any Stripe key outside test mode. Call it as
# a plain command, like the loaders in cloudflareEnv.sh.
load_staging_api_env() {
  local repo_root="$1"

  unset BETTER_AUTH_SECRET PLAID_CLIENT_ID PLAID_SECRET \
    CHECKR_API_KEY CHECKR_BACKGROUND_PACKAGE \
    PLAID_TOKEN_ENCRYPTION_KEY STRIPE_SECRET_KEY STRIPE_WEBHOOK_SECRET \
    STAGING_STRIPE_PRO_PRICE_ID STAGING_STRIPE_PORTAL_CONFIGURATION_ID \
    STAGING_STRIPE_PUBLISHABLE_KEY
  load_cloudflare_tier_env staging "$repo_root"
  validate_auth_env
  validate_plaid_env
  validate_stripe_env any

  if [[ "$STRIPE_SECRET_KEY" != sk_test_* && "$STRIPE_SECRET_KEY" != rk_test_* ]]; then
    echo "ERROR: Staging requires a Stripe test-mode secret key." >&2
    return 1
  fi
  if [[ "${STAGING_STRIPE_PRO_PRICE_ID:-}" != price_* ]]; then
    echo "ERROR: STAGING_STRIPE_PRO_PRICE_ID must be a Stripe price ID." >&2
    return 1
  fi
  if [[ -n "${STAGING_STRIPE_PUBLISHABLE_KEY:-}" &&
    "$STAGING_STRIPE_PUBLISHABLE_KEY" != pk_test_* ]]; then
    echo "ERROR: STAGING_STRIPE_PUBLISHABLE_KEY must be a test-mode key." >&2
    return 1
  fi
}

put_worker_secret() {
  local config="$1"
  local secret_name="$2"

  printf '%s' "${!secret_name}" | bunx --bun --no-install wrangler secret put \
    "$secret_name" --config "$config" >/dev/null
}

# Upload the API Worker's secrets from the loaded environment. Checkr is
# optional, so its values are uploaded only when set.
put_api_worker_secrets() {
  local config="$1"
  local secret_name

  for secret_name in BETTER_AUTH_SECRET PLAID_CLIENT_ID PLAID_SECRET \
    PLAID_TOKEN_ENCRYPTION_KEY STRIPE_SECRET_KEY STRIPE_WEBHOOK_SECRET; do
    put_worker_secret "$config" "$secret_name"
  done
  for secret_name in CHECKR_API_KEY CHECKR_BACKGROUND_PACKAGE SMTP_INGRESS_TOKEN; do
    if [[ -n "${!secret_name:-}" ]]; then
      put_worker_secret "$config" "$secret_name"
    fi
  done
}

# Migrate D1, upload the secrets, then publish the API Worker. Pass the tier's
# Wrangler config, then the API package's deploy arguments.
release_api_worker() {
  local repo_root="$1"
  local config="$2"
  shift 2

  echo "Applying D1 migrations..."
  bunx --bun --no-install wrangler d1 migrations apply DB --remote --config "$config"
  echo "Updating API Worker secrets..."
  put_api_worker_secrets "$config"
  echo "Deploying API Worker..."
  bun --bun run --cwd "$repo_root/packages/api" deploy "$@"
}

# Build the app and website against the staging hostnames.
build_staging_frontends() {
  local repo_root="$1"

  VITE_API_URL=https://api-staging.balebase.com \
    VITE_WEBSITE_URL=https://website-staging.balebase.com \
    bun --bun run --cwd "$repo_root/packages/app-web" build:release staging
  PUBLIC_APP_URL=https://app-staging.balebase.com PUBLIC_RELEASE_TIER=staging \
    bun --bun run --cwd "$repo_root/packages/website" build
}

# Deploy the staging app and website Workers. DRY_RUN=1 only packages them.
deploy_staging_frontends() {
  local repo_root="$1"
  local package
  local config

  for package in app-web website; do
    config="$repo_root/packages/$package/wrangler.staging.jsonc"
    if [[ "${DRY_RUN:-0}" == "1" ]]; then
      bunx --bun --no-install wrangler deploy --config "$config" --dry-run
    else
      bunx --bun --no-install wrangler deploy --config "$config"
    fi
  done
}
