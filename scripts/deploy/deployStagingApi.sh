#!/usr/bin/env bash

# Deploy only the staging API, to the Worker, database, and bucket that already
# exist. It never runs Terraform; deployStaging.sh provisions and attaches them.
set -euo pipefail

SCRIPT_DIR="$(CDPATH='' cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

# shellcheck source=scripts/lib/cloudflareEnv.sh
# shellcheck disable=SC1091
source "$SCRIPT_DIR/../lib/cloudflareEnv.sh"
# shellcheck source=scripts/lib/workerDeploy.sh
# shellcheck disable=SC1091
source "$SCRIPT_DIR/../lib/workerDeploy.sh"

cd "$REPO_ROOT"
changes="$(git status --porcelain --untracked-files=all)"
if [[ -n "$changes" && "${DRY_RUN:-0}" != "1" ]]; then
  echo "ERROR: Commit or remove local changes before deploying staging." >&2
  exit 1
fi
load_staging_api_env "$REPO_ROOT"

# Fail before changing anything unless the domain, Worker, database, and bucket
# are all staging's own.
bun scripts/deploy/prepareStagingApi.ts
bun --bun run --cwd "$REPO_ROOT/packages/api" deploy staging --check

if [[ "${DRY_RUN:-0}" == "1" ]]; then
  bun --bun run --cwd "$REPO_ROOT/packages/api" deploy staging
  echo "Staging API dry run completed."
  exit 0
fi

release_api_worker "$REPO_ROOT" \
  "$REPO_ROOT/packages/api/wrangler.staging.jsonc" staging
DEPLOY_TIER=staging bash "$SCRIPT_DIR/verifyDeployment.sh"
