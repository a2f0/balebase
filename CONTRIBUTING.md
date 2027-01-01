# Contributing

Start with the [quick start](README.md#quick-start). Run commands from the
repository root unless a command specifies `--cwd`.

`.mise.toml` pins Bun and Ruby to the CI versions. To run one command without
activating mise, use `mise exec -- bun run check:fast`. In agent shells,
prepend the pinned binary directories under `~/.local/share/mise/installs` to
PATH without running `mise trust`.

Bun manages dependencies and runs all JavaScript tooling, including commitlint,
lint-staged, and Wrangler. Commands use `--bun` to keep that runtime even when
Node.js is installed. `install:dependencies` also runs dependency install
scripts on Bun, including packages whose install command invokes `node`
directly.

## Find the code

Every workspace lives under `packages/`, and infrastructure lives in
`terraform/`.

| Change | Start here |
| --- | --- |
| API routes, authorization, persistence (Hono on Workers, with D1 and R2), in a folder per feature | `packages/api/src` |
| Request and response schemas for every route | `packages/validators/src` |
| Typed client for those routes | `packages/api-client/src` |
| Client runtime without React (the API, auth, its version, connectivity, offline work, saved transactions) that hosts build on | [`packages/client-sdk`](packages/client-sdk/README.md) |
| Database schema | `packages/api/migrations` |
| Built-in form templates and their seed migrations | `packages/api/templateLibrary`, [residential template library](docs/residential-template-library.md) |
| Application screens, in one folder per feature, and the host interface each shell fills in | `packages/app/src` |
| Web shell and its Worker | `packages/app-web` |
| Native shell, mobile projects, and Fastlane lanes | [`packages/app-capacitor`](packages/app-capacitor/README.md) (store tiers in `nativeReleaseTargets.json`), `scripts/dev/run*.sh`, `scripts/release/`, `scripts/lib/nativeRelease.sh` |
| Error diagnostics, release maps and tiers, click tracking | `packages/diagnostics`, `scripts/deploy/*Sentry*.ts`, `scripts/lib/sentryRelease.ts` |
| Shared components, icons, styles, and pricing copy | [`packages/ui`](packages/ui/README.md) |
| Logo and generated images | `assets/brand`, `images` in `agent-tool.json`; see [images](packages/ui/README.md#images) |
| Public website (static Astro) | `packages/website/src` |
| Deployment and live verification | `scripts/deploy`, [`terraform`](terraform/README.md) |
| Account and data administration | `scripts/admin` |
| Development launchers and local Scope assessments | `scripts/dev`, `scripts/dev/scope` |
| Repository checks and test harnesses | `scripts/checks`, `scripts/testing` |
| Shared script helpers | `scripts/lib` |
| Agent review and merge policy | `agent-tool.json`, `AGENTS.md` |

Package scripts remain the supported entrypoints for CI, hooks, and people.
Group repository scripts by purpose as shown above; keep infrastructure scripts
with their Terraform stacks and Fastlane lanes in the native package. Move every
caller, fixture, and Turbo input together when relocating a script. Reusable
Git, GitHub, hook, and validation-report mechanics belong in the pinned
agent-tool, with repository policy in `agent-tool.json`.

## Use the shared pieces

Reach for these before writing a helper; each line names the file that owns
it.

### Contract (`packages/validators/src`)

- Each route is defined once, as zod schemas for its query, body, and
  response; to add one, define it in the area's validators file, send its
  response with `respond`, and add an endpoint to the area's client.
- `rules.ts` holds zod-free limits and allowed values that the app imports for
  form limits and options; issue priorities and title, description, and image
  limits are in `issueRules.ts`.
- Build body and query schemas from those rules and the fields in `fields.ts`,
  such as `requiredText`, `optionalText`, `calendarDate`, and `PersonSchema`,
  each carrying the message for the rule it enforces.
- Template section and question IDs are exact strings: parse them with
  `DefinitionIdSchema`, which never trims them.
- Offline receipts hash the parsed operation, so never change how
  `OfflineOperationSchema` in `offline.ts` parses or normalizes one.
- Each area client in `@balebase/api-client` lists its endpoints typed by the
  contract, so a disagreement fails to compile and zod stays out of the app
  bundle; a refused request throws `ApiError` with the API's message, `code`,
  and `response`.

### API (`packages/api/src`)

- Each feature has a folder, such as `billing/` or `contracts/`, that holds
  its routes, records, helpers, and tests. Modules that three or more
  features use live in `shared/`, and the Worker entry points (`index.ts`,
  `app.ts`, and `types.ts`) stay at the top. Paths below are relative to
  `packages/api/src`.
- `shared/` sits below every feature in both the API and the app: Biome's
  `noRestrictedImports` overrides in `biome.jsonc` let shared modules import
  only each other and the entry points (the types in `types.ts` and
  `auth/apiEnv.ts` here, `host.ts` and the SDK in `balebase.ts` in the app).
  Code that needs a feature belongs in that feature, as the activity feed
  route does in `activity/activity.ts` while the recording helpers stay in
  `shared/activity.ts` and `shared/systemActivity.ts`.
- Send JSON with `respond(context, route, body)`, and read input with
  `readBody(context, route, message)` and `readQuery` from
  `shared/respond.ts`, which answer 400 with the first broken rule's message;
  only checks that need the database, the date, or other server state stay in
  handlers.
- Under `bun test`, `respond` fails a test whose response breaks its schema,
  and `contract.test.ts` checks that the API serves exactly the contract's
  routes.
- Type routers and contexts with `ApiEnv` from `auth/apiEnv.ts`, which holds
  only types so any module can import it without reaching the middleware.
- `auth/auth.ts` configures Better Auth, and `auth/authMiddleware.ts` builds on
  it, so modules either one imports at runtime must not import route modules;
  hooks that touch a feature's rows live in a route-free module, as
  `employeeForms/invitationRequirements.ts` does.
- Gate owner- and admin-only routes with `requireManager()`, or branch on
  `canManage(context)`, from `organizations/organizationMembers.ts`.
- Mount platform admin routers below `/api/admin`, where `app.ts` applies the
  one `requireAuth` and `requireRole("admin")` guard.
- A mounted router's `onError` replaces the app's, so a router with its own
  must end in `respondToUnexpectedError` from `shared/unexpectedError.ts`, or
  its failures go unreported.
- Read untrusted JSON that no contract schema covers with `isRecord` from
  `shared/jsonInput.ts`.
- Send mail with `sendMail` from `shared/mailSender.ts`, which names the
  sender with `productName`.
- Read plan limits with `organizationPlanLimits(env, organizationId)` from
  `billing/billingEntitlements.ts`; checkout, subscriptions, seats, the
  webhook, retention, and deletion each have a `billing/billing*.ts` module.
- Signing links, signer order, recipient notices, and completion
  (`notifyRecipients`, `firstSigners`, `advanceContract`) live in
  `contracts/contractWorkflow.ts`; `contracts/contractRecords.ts` holds the
  row queries.
- Page lists with `shared/cursorPagination.ts`: query one extra row in a
  stable order (a date plus a unique ID for date lists), let `cursorPage` trim
  it and derive the opaque cursor, and filter and authorize in the query
  before pagination; clients treat cursors as opaque.
- Read uploads and webhook bodies with `readBoundedForm` and
  `readBoundedRequest` from `shared/storage.ts`, which refuse an oversized
  body while it streams, and serve stored files with `storedDownload`, or an
  object already read with `downloadResponse` (`contentDisposition` builds
  its header).
- Write every new upload with `trackedPut`, which queues its key for cleanup
  before the bytes reach R2; the row that references it must hold
  `uploadStillQueued`, and a migration trigger then deletes the queued record.
- Each MCP tool in `mcp/mcp*Tools.ts` names its contract route, and
  `mcp/mcpToolSchema.ts` generates its arguments from the route's path,
  query, and body; a tool adds a title, a description, argument
  `descriptions` (a dotted name such as `recipients.email` reaches inside
  one), `omit` for optional fields it leaves out, and `require` for optional
  fields it must insist on, such as `expectedCurrentVersion`.
- The MCP catalog tests in `mcp/mcp.test.ts` fail when a tool's route is
  not served or its arguments drift from the route's.
- Issues are created in `issues/issues.ts` (general) and `forms/forms.ts`
  (form-specific) and replayed by `offline/offlineRecords.ts`; they share the
  `issues` table and its activity triggers, so change a field in both route
  families and the offline operation schema, after reading the
  [issue](docs/product.md#issues-and-transaction-activity) and
  [device-first form](docs/product.md#forms-on-this-device) behavior.

### Database (`packages/api/migrations`)

- D1 counts rows that triggers write in `meta.changes`, and the test D1 does
  too, so check a guarded write's count as zero or non-zero, never `!== 1`.
- `bun run test:d1` (part of `bun run test`) applies every migration to a
  throwaway local D1. The API tests use bun:sqlite, which accepts SQL that D1
  refuses, such as a compound SELECT of more than five terms.
- Migrations run before the new Worker is published
  ([deploy production](docs/operations.md#deploy-production)), so a migration
  must not drop a trigger, column, or constraint the previous Worker relies
  on; drop it a release later.
- A migration that converts or backfills existing rows needs a seeded test
  until production has applied it. Applied migrations never run against old
  rows again (a new database has none), so delete their backfill tests
  rather than maintain them; keep tests of the schema they leave behind.
- Built-in form templates are JSON in `packages/api/templateLibrary`, published
  by generated migrations; see
  [validation and updates](docs/residential-template-library.md#validation-and-updates).

### App (`packages/app/src`)

- `packages/app` holds every screen and never imports Capacitor; a shell
  renders it with `renderApp` from `@balebase/app/client`, passing the host
  services in `host.ts`.
- Each feature has one folder, such as `forms/`, `finance/`, or
  `organizations/`, holding its screens, state, helpers, and tests.
  `workspace/` holds the shell, routes, paths, and navigation guard,
  `routing/` the browser history, kept pages, and scroll positions
  ([Moving between pages](docs/product.md#moving-between-pages)), and
  `shared/` the feature-neutral hooks and primitives that several features
  use. The entry points (`App.tsx`, `client.tsx`, and the exported `host.ts`
  and `balebase.ts`), `styles/`, and `testing/` stay at the root.
- Reach the API and client state through the app's one SDK, `balebase()` in
  `balebase.ts`: `balebase().api` for routes, `balebase().fetch` for API files,
  and `balebase().network` for connectivity.
  [Using the client SDK](docs/client-sdk.md) covers other hosts.
- Load with `useLoad`, mutate with `useAction`, and page cursor lists with
  `useCursorPages` and `InfiniteScroll`, all in `shared/`.
- Give state whose fields change together one union and one reducer, as
  `shared/cursorPagesState.ts` does: tag each request in its events so only
  the request in flight can finish it, and test the transitions directly.
- Show errors with `errorMessage` from `@balebase/client-sdk` or with
  `ErrorToast` from `billing/ErrorToast.tsx`, which links to Billing when an
  upgrade resolves the error.
- Reach work done on the device through `balebase().offline`; its storage,
  sync queue, and form state machine live in the SDK, and `offline/` holds
  only the hooks and screens over them. Reach saved Finance transactions
  through `balebase().financeCache` the same way.
- Add a workspace section with a route in `workspace/workspaceRoutes.tsx` and
  a page and sidebar item in `workspace/WorkspaceShell.tsx`.
- Build paths with the `workspace/workspacePaths.ts` helpers, match a section
  with `isWithin`, read a route's record ID with `recordIdForPath`, and link
  with `AppLink` or `AppButtonLink` from `shared/AppLink.tsx`.
- List records with `ListRow` from `shared/ListRow.tsx`: an icon, a one-line
  title over its meta, any details, and the row's actions in a menu opened
  from its menu button or by right-clicking the row; `open` makes the whole
  row a link or button.
- Format dates with `shared/labels.ts`, using `formatCalendarDate` for
  YYYY-MM-DD days, and roles with `hasRole` and `formatRoles` from
  `organizations/organizationState.ts`.
- Use `Select` from [`@balebase/ui/react`](packages/ui/README.md#react-primitives)
  for dropdowns, labelled by `Field` or an associated label; compact inline
  controls can use `aria-label` and `className="inputSm"`.
- Every issue form renders `IssueFields` from `issues/IssueForm.tsx`.
- Split a screen as Finance is split: `finance/Finance.tsx` owns loading and
  mutations, `FinanceAccounts.tsx` and `FinanceTransactionHistory.tsx` render
  their parts, and `financeFormat.ts` formats amounts.

### Native and diagnostics

- `packages/app-capacitor/nativeReleaseTargets.json` defines each store tier
  once, and `fastlane/lib/release_build_number.rb` picks both stores' build
  numbers; see [releases](packages/app-capacitor/README.md#releases).
- `@balebase/diagnostics` holds the private Sentry client options
  (`clientOptions.ts`), `releaseTier` (`config.ts`), and the one click-tracking
  module (`clickTracking.ts`).

`bun run mobile:sync` writes the native images into both checked-in Capacitor
projects and restores the Gradle wrapper JAR from the pinned CLI template.
Commit native source and configuration; generated web bundles, images, Android plugin
paths, signing material, and build products remain ignored. After changing Capacitor
dependencies, sync and commit the updated iOS Swift package manifest, which pins
the plugin paths resolved by Bun. CI builds and syncs
the mobile bundle; native SDK builds are described in the operations guide.
The Fastlane lanes need the
[shell's Ruby bundle](packages/app-capacitor/README.md#set-up); `check` runs
RuboCop and `test` runs the lane tests through it.

## Check a change

```sh
bun run check:fast
bun run --cwd packages/app test src/finance/Finance.test.tsx
bun run --cwd packages/api test src/app.test.ts
```

Run API tests through the package command: its working directory loads
`packages/api/bunfig.toml`, whose `testing/responseContractPreload.ts` preload
checks response schemas after each test. API tests use in-memory database
fixtures and test bindings; they do not need `.secrets`, Wrangler login, local
migrations, or a running API. Installing dependencies is still required.

Build API tests from `packages/api/src/testing/`, not local D1 adapters or
binding literals:

- `createTestDatabase` (`database.ts`) applies every migration with foreign
  keys on; only migration tests stop `before` one and call `applyMigrations`.
- `toD1` (`d1.ts`) serves it as D1, with atomic batches and trigger-written
  rows counted in `meta.changes`, and `queryHooks` inject faults that fail the
  test if they never run.
- `testBindings` (`bindings.ts`), `testApp` (`session.ts`), the `seed*`
  builders and `insertBilling` (`seed.ts`), and `requester` and `withFetch`
  (`http.ts`) supply bindings, a signed-in app, rows, JSON requests, and
  outbound HTTP.
- An area's shared builders live in its `*Fixture.ts`, such as
  `billingFixture.ts`, and a module's tests sit beside it, as
  `billing/billingCheckout.test.ts` does.

App test names say where a test runs, and `src/testFileNames.test.ts` fails
when a file's name and environment disagree:

- In `packages/app/src`, `*.test.ts` checks plain logic and `*.test.tsx`
  renders on the server with `renderToStaticMarkup`.
- `*.dom.test.ts` and `*.dom.test.tsx` mount in happy-dom through `installDom`
  from `src/testing/dom.ts`, whose `respond` stubs `fetch` per test; hold
  timers with `holdTimers` from the same file, and signal scrolling with
  `IntersectionObserverFixture` from `src/testing/intersectionObserver.ts`.
- Other tests stub `fetch` with the `respond` that `installFetch` from
  `src/testing/fetch.ts` returns.
- Tests in `packages/app/browser` run in Chrome through
  `bun run --cwd packages/app test:browser`.

`check:fast` runs Biome, Markdownlint, file-name checks, and all TypeScript
checks. It needs only the installed JavaScript toolchain. It leaves dependency
reachability, shell lint, and Terraform checks to `check`.

CI runs `bun run verify` and is the authority on whether a change works, so
[`scripts/testing/verify.json`](scripts/testing/verify.json) is the one list
of its steps: `check`, `test`, every browser suite, `build`, and
`mobile:sync`. CI also checks the branch name and that the sync leaves the
committed native projects unchanged. Before pushing, the focused checks above
are enough; run `verify` locally when you need CI's whole result. The other
plans in `scripts/testing/` define `check`, `check:fast`, `lint`, and `test`.
These run groups run their steps in order and record source-bound receipts;
run them directly and find the evidence with
`agent-tool runs list --head <commit>`.

The full check needs ShellCheck, Terraform, TFLint, and the Ruby bundle.
Browser tests need Chrome or Chromium; set `CHROME_PATH` to its executable when
needed. Puppeteer suites launch it with `chromeLaunchOptions` from
`scripts/testing/chrome.ts`, which gives each browser a disposable profile,
and end it with `closeChrome`, which kills Chrome instead of waiting for a
shutdown that has no time limit. Tests that create a Git fixture pass
`gitFixtureEnv()` from `scripts/testing/gitFixture.ts` to its Git commands:
hooks export `GIT_DIR` and similar variables, and a fixture that inherits them
runs against the real checkout.

The web shell's service worker update suite uses Playwright's Chromium, Firefox,
and WebKit engines. Run `bun run --cwd packages/app-web browsers:install` once
before its browser tests; CI installs them automatically. The web shell's
suites launch Chromium, or the Chrome at `CHROME_PATH`, with `launchChromium`
from `packages/app-web/browser/chromium.ts`, and end it with `closeChromium`.
That closes it within a measured budget and past it kills it with a warning,
so teardown fits Bun's default hook timeout. Its `--disable-features` repeats
Playwright's list, because Chrome reads only the last one, and adds
`UnexportableKeyDeletion`, without which Google Chrome on macOS spends about
5 s in the keychain after the suite's private contexts close.

The `test:deploy` and `test:env` steps inside `bun run test` exercise local
fixtures and command stubs. They do not deploy, contact a live service, or use
real cloud credentials. Live verification, such as
`bun run deploy:staging:verify`, and Scope assessments are separate opt-in
commands.

## Screenshots

`bun run screenshots` captures the main workspace pages of the web app with
Playwright's bundled Chromium. Install it once with
`bun run --cwd packages/app-web browsers:install`. Extra arguments go to
Playwright, so `bun run screenshots --project=mobile` captures one layout.

The capture starts its own servers on ports 34010 and 34020 and never reuses
running ones: the API over an in-memory database, and the web app pointed at
it. It needs no `.secrets` and reaches no deployed service. The capture lives
in `packages/app-web/playwright.screenshots.config.ts` and
`packages/app-web/screenshots/`, apart from every check and test suite.

The data comes from [a2f0/balebase-continuity](https://github.com/a2f0/balebase-continuity),
pinned by commit as `@a2f0/balebase-continuity` in `packages/api`: Harborline
Electric, its people, equipment, projects, forms with site photos, issues,
bank feed, contracts with their PDFs, and library documents. Its
`docs/balebase.md` is the contract. `packages/api/scripts/screenshotSeed.ts`
replays it through the API's own routes, each record sent by the person canon
names on the day canon gives, on a fixed clock. Teammates' accounts and the Pro
subscription are written directly, and the API's outside services are
in-process stand-ins (`scripts/screenshotServices.ts`): email lands in an
outbox the seed reads signing links from, images keep their bytes, and a fake
Plaid answers with the canon bank feed. Bump the pin to take a canon change;
`scripts/screenshotSeed.test.ts`, part of the API suite, replays the seed and
checks what it built, and a form issue new to canon needs its question
in `scripts/screenshotRecords.ts`.
Balebase has no profile pictures or equipment photos, so the canon's avatars
and equipment photos are not shown.

To browse the seeded workspace, run the API alone, then the web app on the
origin the API trusts, and sign in as `jordan@harborline.example.com` with
the placeholder password in the capture config:

```sh
bun run --cwd packages/api screenshots:api
VITE_API_URL=http://127.0.0.1:34010 bun run --cwd packages/app-web dev \
  --host 127.0.0.1 --port 34020 --strictPort
```

It writes `.screenshots/<layout>/<theme>/<screen>.png`, replacing only the PNGs
of the layouts it captures; `SCREENSHOT_OUTPUT_DIR` sends a local look
somewhere else:

- layouts `web` (1440×900 at 2×, 2880×1800 pixels), `ipad` (iPad Pro 11,
  1668×2388), and `mobile` (the iPhone 13 profile with its whole 390×844
  screen as the viewport, like an installed app, 1170×2532);
- themes `light` and `dark`, pinned through the stored theme preference;
- screens `projects`, `issues`, `forms`, `form`, `equipment`, `businesses`,
  `contracts`, `contract`, `finance`, `library`, `activity`, `organization`,
  and `groups`, named in `screenshots/screens.ts`; a gallery that shows them
  keeps these names.

`.screenshots` is ignored. In a clone the matrix workspace manages, it links
to that workspace's shared artifact store, so every clone reads the newest
capture instead of recapturing; the store records the capture's commit in
`.screenshots/capture.json`. No build or deploy captures them.

The website shows them at `/screenshots/` (one deep link per layout and
screen, `/screenshots/<layout>/<screen>/`) and in a phone row on the home
page, with `@a2f0/agent-tool`'s gallery elements. Its `dev` and `build` first
run `bun run --cwd packages/website screenshots`, which stages the capture
into the ignored `packages/website/public/screenshot-gallery/` with a
manifest, as the `screenshots` section of `agent-tool.json` lists them
(labels, alt text, and order). It refuses a capture that is running, failed,
or dirty, so check `status` before deploying the website. Without a capture
the pages build with an empty gallery. Add a new screen to that list as well
as to `screens.ts`.

## Keep changes readable

- Keep related behavior together. Extract a module when it has a clear job;
  avoid generic helpers and re-export layers for a single caller.
- Biome limits functions to 75 nonblank lines and cognitive complexity to 20
  (15 in `packages/app` TSX). Tests are exempt so fixtures can stay beside
  assertions.
- Source files in `packages/api/src` and `packages/app/src` have an 800
  nonblank-line limit with no per-file exceptions; split a new responsibility
  out instead of adding one. Blank lines are free: use them to separate ideas.
- Keep exports used and dependencies reachable; both Knip modes run in
  `check`. Explain necessary lint suppressions at the affected line.
- Biome's `noImportCycles` rejects import cycles, type-only imports included.
  Break one by moving the shared type or function to a lower module, never
  with a suppression. Packages depend in one direction: `validators`, `ui`,
  and `diagnostics` import no other workspace; `api-client` builds on
  `validators`; `client-sdk` on `api-client`; `app` on those; the shells
  (`app-web`, `app-capacitor`) on `app` and the leaf packages, with
  `app-capacitor` also on `client-sdk` for the host contract it fills in; and
  `api` and `website` on the leaf packages only.
- Beyond its recommended set, Biome turns on bug-catching rules from
  `biome.jsonc`, among them floating promises, non-exhaustive `switch`
  statements, focused or skipped tests, and assignments nothing reads.
- Test observable behavior and failure paths. Use the existing tests for
  mechanical moves; add coverage when behavior changes or a gap matters.
- Treat [audit activity](docs/audit-activity.md) as part of a mutation's
  behavior: identify its durable history, actor, transaction boundary, reader
  permissions, and retention. Use agent-tool's managed `audit-trails` skill
  for a requested coverage review and findings report.
- Before a store submission, use agent-tool's managed `app-store-readiness`
  skill with the [readiness lanes](docs/readiness.md), and record the
  candidate's findings in its PR.
- When changing page metadata, robots rules, sitemaps, or a tier's indexing,
  use agent-tool's managed `seo-optimization` skill and keep
  [search indexing](docs/operations.md#search-indexing) current.
- Write comments for constraints and surprising choices. Put setup in the
  README, product details in [product.md](docs/product.md), and operational
  procedures in [operations.md](docs/operations.md).

## Scope evaluations

The [Scope guide](docs/scope.md) sets up and runs the local agent-readiness
assessment, and the [assessment summary](docs/agent-readiness.md) records the
last measured result.

## Editor setup

VS Code recommends the repository's Biome, Astro, Markdownlint, and EditorConfig
extensions. Shared settings format JavaScript, TypeScript, JSON, and CSS with
Biome on save and organize imports. Generated output is excluded from search.
Editors use their own TypeScript version, so `bun run check:fast` decides
whether types are correct. Other editors can use `.editorconfig` and the same
`biome.jsonc`; `bun run format` applies source and Markdown fixes.

## Submit a pull request

Use a feature branch and a Conventional Commit subject, such as
`refactor(app): split finance views`. The Git hooks enforce the branch, commit,
and signature policy in `agent-tool.json` and `commitlint.config.mts`. Run
`bun run hooks:install` after cloning, after hook changes land, and after a
merge returns the checkout to `main`; `bun run hooks:check` reports drift.

The `pre-push` hook is agent-tool's push gate; `agent-tool push-gate hook`
generates it, so do not edit it. It checks the pushed commits' branch,
signatures, attribution, and binary files, and that the installed hooks,
skills, and permission rules are current. Then it runs the static checks that
`pushGate` in `agent-tool.json` lists: Biome, Markdownlint, file names, Knip,
ShellCheck, RuboCop, Terraform formatting, and type checks. Tests, builds,
installs, and checks that download providers run in CI only; when a job fails,
push a fix to the same branch. `bun run check` runs
`agent-tool push-gate check`, which rejects a gate step that runs tests,
builds, or installs. Keep each step quick enough that the gate stays within its
`budgetSeconds`, and find each push's step timings with
`agent-tool runs list`.

After a PR is squash-merged, move a branch stacked on it with
`git rebase --onto origin/main <old-base>`, where `<old-base>` is the commit
the stacked branch was built on.

For agent-assisted shipping, invoke the `ship-pr` skill, which applies the
title, required-check, and version policy in `agent-tool.json`. Pushes run the
normal hooks with your usual environment and credentials, so review script and
dependency changes before pushing them.

The skills in `.claude/skills` and `.agents/skills` are installed from the
pinned `@a2f0/agent-tool` package according to `skills.profiles` in
`agent-tool.json`; do not edit them. The pinned package also generates the
Claude Code and Codex permission rules in `.claude/settings.json` and
`.codex/rules/agent-tool.rules` from the `permissions` section of
`agent-tool.json`; do not edit those rules either. After changing the pin,
`skills`, or `permissions`, run `bun run agents:sync` and commit the lockfile,
skills, permission rules, `.agent-tool-skills.json`, and
`.agent-tool-permissions.json` together; `check` runs `bun run agents:check`,
so drifted skills or permission rules fail CI.

Use [the dependency upgrade workflow](docs/dependency-upgrades.md) when changing
tool or package versions; it says what belongs in that guide and what belongs
in the upgrade's PR.
