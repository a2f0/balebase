# Balebase

Balebase is small business management software for expenses, contracts,
employee paperwork, documents, equipment, and forms. This repo is available on
the web at <https://balebase.com>. The browser app at
<https://app.balebase.com> and the iOS and Android apps all use the API at
<https://api.balebase.com>. Balebase runs on Cloudflare Workers, D1, and R2.

## Quick start

Install [mise](https://mise.jdx.dev/), or install the [Bun](https://bun.sh/)
version pinned in `.mise.toml` directly and skip `mise install`. Node.js and npm
are not required.

```sh
mise install                 # the Bun and Ruby versions pinned in .mise.toml
bun run install:dependencies
bun run hooks:install
bun run --cwd packages/api db:migrate:local
bun run dev
# API:     http://localhost:8787
# App:     http://localhost:5173
# Website: http://localhost:4321
```

The local API reads `BETTER_AUTH_SECRET` and optional integration keys from
`.secrets`, a gitignored link to `../matrix-secrets/balebase` that the
[matrix repository](https://github.com/a2f0/matrix/blob/main/docs/secrets.md)
manages and backs up. See [local secrets](docs/operations.md#local-secrets).
The dev launcher stops before starting Wrangler if `.secrets/prod/app.env`
is absent or `BETTER_AUTH_SECRET` is empty. Dependency installation and API
unit tests do not need that file; see the
[focused verification path](CONTRIBUTING.md#check-a-change).

Wrangler persists the local D1 database and R2 bucket under
`packages/api/.wrangler/`. The web app defaults to the local API. Override it by
copying `packages/app-web/.env.example` to `packages/app-web/.env`. To build
and run the native apps, see the
[Capacitor shell's local development](packages/app-capacitor/README.md#develop-locally).

## Layout

[Find the code](CONTRIBUTING.md#find-the-code) maps each kind of change to
its package, script, or infrastructure directory.

Release builds report filtered errors to Sentry, with separate projects for
web, API, Android, and iOS in staging and production. Development builds stay
local. See [error diagnostics](docs/operations.md#error-diagnostics) for setup,
collection limits, and source-map uploads.

The hosted website and browser app use the CT click tracker in production and
staging. Tracking honors Do Not Track and Global Privacy Control browser
settings. See [click tracking](docs/product.md#click-tracking) for collected
fields, administrator access, and opt-outs.

## Common commands

[Check a change](CONTRIBUTING.md#check-a-change) covers focused checks and the
tools the full check and browser suites need; the rest of
[CONTRIBUTING.md](CONTRIBUTING.md) covers code organization, editor setup, and
pull requests.

```sh
bun run check:fast # format, lint source, and type-check (no infrastructure tools)
bun run check     # full lint and type checks, including infrastructure
bun run test      # package tests and script regression tests
bun run verify    # everything CI runs, including browser suites and builds
bun run build     # production builds
bun run format    # apply source and Markdown fixes
```

Provisioning and deploys read their Cloudflare credentials from `.secrets`, as
the [deployment guide](docs/operations.md#provision-cloudflare-resources)
describes.

## Reference

- [Product behavior and integrations](docs/product.md): authentication,
  organizations, library, inbox, equipment, contracts, forms, finance,
  employee forms, and billing.
- [Deployment and maintenance](docs/operations.md): local secrets, Cloudflare
  provisioning, production and staging deploys, and data retention commands.
- [Unfinished job items](docs/job-items.md): how maintenance runs report what
  they left unfinished and why, and the reasons each job gives.
- [Native apps](packages/app-capacitor/README.md): local iOS and Android
  builds, the staging app, and the store release lanes.
- [Release readiness](docs/readiness.md): store candidate audits and the
  readiness lanes.
- [Infrastructure](terraform/README.md): Terraform state and domains.
- [Dependency upgrades](docs/dependency-upgrades.md): compatibility constraints
  and the upgrade workflow.
- [Residential template library](docs/residential-template-library.md):
  sources and upkeep of the bundled template.
