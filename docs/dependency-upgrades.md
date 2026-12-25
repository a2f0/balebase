# Dependency upgrades

Read the selected runtime from [`.mise.toml`](../.mise.toml), `packageManager`
in [`package.json`](../package.json), and CI. The `engines` field declares the
supported minimum; preserve it unless a migration needs a higher floor.
Bun owns `bun.lock`. `mise.lock` is committed; regenerate it with `mise lock`
whenever `.mise.toml` changes. CI's mise-action `version` must read the
lockfile format (format 4 needs mise 2026.11.1 or later), so move that pin
before the lock's format changes.
Preserve exact direct dependency pins and keep React, React DOM, their types,
and the UI peer versions aligned. Run package executables with `bunx --bun` so
their Node shebangs do not select another runtime. CI rejects direct Node, npm,
and npx invocations in repository commands.

Keep reusable procedures and active constraints here. Put each upgrade's dated
version inventory, migrations, audit/test/preview evidence, and skipped groups
in its PR. Update or remove guidance when constraints change; do not append run
journals. Attribute historical findings to their PR and recheck them before
claiming current upstream status or production safety.

Use the `update-dependencies` skill installed from the pinned
`@a2f0/agent-tool` package in the active harness. Regenerate, never hand-edit,
its managed permissions. The upstream catalog intentionally allows guarded
post-merge feature-branch cleanup and cancellation of superseded CI runs as
`share` operations; merge/publish remain `release` operations. Its renderer
compares allow/ask decisions, so equal-decision `read`/`share` variants can
appear under the `read` heading without changing the effective permission.
See the [catalog][permission-catalog] and [cleanup guards][cleanup-guards].

## Compatibility

- The `typescript` package exports no compiler API since version 7, so scripts
  here must not import it, and a tool that loads it must support version 7. The
  pinned Capacitor CLI does: it reads `capacitor.config.ts` through Bun's own
  import instead. `bun run mobile:sync` covers that after an upgrade of either.
- TypeScript includes no `@types` packages by default, so the workspace
  tsconfigs list Bun's types explicitly. See the
  [TypeScript 6 release notes][typescript].
- `tsc` checks the website's `.astro` files through
  `@astrojs/ts-content-mapper`, which it starts with `node`. `bunx --bun`
  supplies Bun under that name, so keep it in the website's `check` script.
  Without the `contentMappers` entry in its tsconfig, `tsc` skips those files
  and still succeeds; `src/check.test.ts` fails then.
- Bun's Node declarations resolve through the dependency graph: the Azure
  Storage tooling's [Apache Arrow][arrow] requires Node 25 types while
  `bun-types` accepts `*`. No direct Node type pin is declared; retain the
  manager's compatible selection and validate all workspace typechecks when
  the owner updates. This is not a Node runtime pin.
- SQLite migration snapshots must prepare fresh `SELECT *` statements after
  schema changes and assert the new columns' defaults alongside unchanged
  legacy fields. Older Bun statement metadata could hide those new columns.
- Keep Better Auth and `@better-auth/core` on the same version. The database
  still has the `account.issuer NOT NULL` column and issuer unique index from
  1.7.0, which releases from 1.7.3 never write, so `auth.ts` declares the
  column as an additional field with the value 1.7.2 stored for passwords.
  That default is right only while passwords are the only way to sign in, and
  `accountIssuer.test.ts` fails when a social or OAuth provider is added.
  Before adding one, remove the field and apply the [1.7 upgrade
  guide][better-auth]'s SQLite cleanup, which drops the index and then the
  column. Plan that release: the deploy script migrates first, a Worker that
  still writes the column cannot create accounts after it is dropped, and
  1.7.2 cannot sign anyone in without it.
- Stripe.js stays on 9.17.0, the newest Dahlia release, while the server pins
  Stripe API `2026-06-24.dahlia`. [Stripe.js 10][stripe-js] selects the Endive
  release. Revisit this pair only after testing a real sandbox Checkout Session
  through `initCheckoutElementsSdk`; the mocked checkout tests cannot prove
  compatibility between the frontend release and the server API.
- Follow the [Astro major upgrade guide][astro] when changing compiler,
  Markdown, whitespace, or API behavior; verify image handling against the
  [AVIF advisory][astro-advisory] and the selected release.
- Sentry CLI stays on 3.x. Version 4 is a new implementation from another
  repository, and only an upload with real credentials can prove its source map
  handling. Move to it when a staging release can be uploaded and checked.
- The Gemfile holds fastlane below 2.242. From that release its keychain
  actions call the `security` gem directly, so the lane test that stubs only
  `sh_control_output` would change the machine's default keychain. Make that
  test stub `Security::Command.run` and fail on any other call before updating.
- The Gemfile pins `rexml` to 3.4.4: from 3.4.5, CFPropertyList 3.0.8 crashes
  when it writes a plist. Update gems by name, never with a bare
  `bundle update`.
- The Gemfile pins `psych` to `~> 5.5, >= 5.5.4` so Bundler loads a patched
  release instead of Ruby 4.0.10's built-in 5.3.1 (`rdoc` 8 no longer brings
  `psych` into the lockfile). Remove the pin once the pinned Ruby ships with
  built-in `psych` 5.5.4 or later.
- [Commitlint 21][commitlint] runs on Bun here; this repository does not
  parse its diagnostics.
- [Lint-staged 17][lint-staged] runs on Bun here and requires Git 2.32.0.
  Configuration is in package.json, so the optional YAML dependency is not
  needed to load the staged-file rules.
- [Knip][knip] treats a plugin's config file, such as `astro.config.ts`, as
  development code in production mode, so a package used only there belongs in
  `devDependencies`. It also reports exports used only in their declaring
  file. Keep those declarations private, preserve both full and production
  analysis, and include CSS in project patterns for the font import compiler.
- The web shell's `packages/app-web/browser/chromium.ts` repeats the
  features Playwright disables (its `chromiumSwitches`), because Chrome reads
  only the last `--disable-features`. Its `chromium.test.ts` fails when a
  Playwright upgrade changes that list; copy the new one.

## Native builds

Treat Capacitor, its Android libraries, the Android Gradle plugin, and Gradle as
one compatibility group. AndroidX Core 1.20 requires compile SDK 37 and AGP 9.1
or later. The app targets SDK 37 (Android 17); its minimum Android version is a
separate policy. Review the [Android 17 behavior changes][android-17] when the
shell or its plugins change: the app declares no
[local network permission][android-local-network], so it reaches only internet
hosts, and [certificate transparency][android-ct] is on by default for its TLS.
Instrumentation tests on API 37 need Espresso 3.7.0 or later, which supports the
[lock-free `MessageQueue`][android-messagequeue].
Xcode compiles Capacitor and most plugins from `node_modules`. Only packages
the plugins download are pinned in the project's `Package.resolved`, and Xcode
keeps pins nothing uses: after a plugin change, sync, delete that file, run
`xcodebuild -resolvePackageDependencies` in `packages/app-capacitor/ios/App`,
and commit the result.
`SystemBars` must keep `insetsHandling: "css"` while `systemBars.ts` reads the
`--safe-area-inset-*` variables.
R8 changes only release builds, so also run one on a device or emulator.
Run mobile sync, an Android debug build and unsigned release bundle, and an
unsigned iOS simulator build before shipping native dependency changes.
Use the [validation-only Gradle init script][unsigned-gradle] to set release
`signingConfig = null`, and verify the resulting AAB has no signing entries.
Changing signing in `projectsEvaluated` is too late: AGP may already have
captured the debug-signing fallback. The init script instead uses
`androidComponents.finalizeDsl`. From the repository root:

```sh
env -u ANDROID_KEYSTORE_STORE_PASS -u ANDROID_KEYSTORE_KEY_PASS \
  packages/app-capacitor/android/gradlew -p packages/app-capacitor/android \
  -I "$PWD/packages/app-capacitor/android/unsigned-validation.init.gradle" \
  --no-daemon --max-workers=2 assembleDebug bundleRelease
```

Inspect `packages/app-capacitor/android/app/build/outputs/bundle/release/`:
the AAB must contain no `META-INF/*.SF`, `*.RSA`, `*.DSA` or `*.EC` entries.
Do not use release credentials or upload this validation artifact.

Mobile sync restores the bootstrap wrapper JAR from the exact Capacitor CLI
template. The checksum-pinned Gradle distribution in `gradle-wrapper.properties`
is the runtime that executes builds; verify `gradlew --version` after sync.
Keep a density-only default splash image in the agent-tool native target so
Android release lint can resolve it independently of orientation qualifiers.

## Security fixes and remaining constraints

`bun run test:markdownlint` runs the actual Markdownlint CLI with TOML, JSON,
and the repository JSONC configuration, and checks its RE2JS dependency's
lookbehind matching. Run it when upgrading Markdownlint.

Capacitor CLI's Xcode owner now uses `crypto.randomUUID()` instead of the
vulnerable UUID package, so the exact-parent UUID override is retired.
`packages/app-capacitor/tests/xcodeProject.test.ts` resolves the actual CLI's
Xcode dependency and checks project ID generation and parse/add/write/reparse
behavior. Keep this regression and the native SDK build gates when changing
the owner; a successful JavaScript install alone does not validate iOS projects.
See the [Xcode 4 migration][xcode].

Keep Wrangler and the API's Miniflare pin aligned with the exact Miniflare
version supported by the stable Wrangler release. Verify the Workerd upload
test and complete real production and staging resource previews before changing
this group. Prefer the owner's fixed Sharp and Undici releases over overrides.

[PR #95](https://github.com/a2f0/stealth/pull/95) recorded the following constraints
and exposure analysis. They explain the retained choices, not a fresh audit or
a claim about today's available upstream fixes:

- Braces 3.0.3, owned by Markdownlint's Micromatch dependency, was reported by
  [GHSA-vfj7-8cjw-p6xm][braces-advisory]; that advisory has been withdrawn.
  Withdrawal is not an upstream patch or a general security clearance.
- KaTeX 0.16.47 remained inside Micromark's math extension's supported range;
  the advisory required 0.18.2, outside that range.
- HTTP Cache Semantics 4.3.0 satisfied Astro's range. Its [shared cache
  advisory][cache-advisory] has since been withdrawn, not fixed by a
  maintainer-confirmed release. The original exposure analysis remains in PR #95.

Recheck advisories, owner ranges, and exposure when upgrading. Remove a constraint
when a supported owner upgrade or a tested, narrowly scoped compatibility patch
resolves it, with a fresh audit and relevant integration checks. Put the resulting
audit and any remaining exposure in that upgrade's PR.

## Infrastructure and deployment

Run complete refreshed saved Terraform plans against the real production and
staging states, with their own variables and resource identities, before
changing Terraform core, providers, or modules. Reject every deletion,
replacement, recreation, incomplete plan, or unknown action. The historical
email-rule retirement described in terraform/README.md includes destruction;
it must not be executed as part of a dependency upgrade.

Wrangler's `deploy --dry-run` bundles code. Independently verify the deployed
account, Worker, domains/routes, D1 and R2 IDs, bindings, and migration effects.
When remote identity or data effects cannot be established, retain Wrangler
and its coupled deployment changes. Do not run an apply or deployment to
establish compatibility. The branch CI only checks, tests, and builds.

## Validation and shipping

Install dependencies and hooks as described in README.md. Run the complete
`check`, `test`, client browser tests, and `build` commands. The Workerd upload
integration requires local sockets; provider validation and TFLint require
the installed provider/plugin runtime. An unavailable platform or service is
a validation gap, even when unrelated checks pass.

Ship with the `ship-pr` skill and the title `chore: update dependencies`, and
preserve every gate when resuming a held upgrade. Keep the upgrade PR's ledger
of selected and constrained dependencies, audits, checks, warnings, previews,
review, merge, and deployment results there; promote only ongoing procedures
or active constraints into this guide.

[arrow]: https://registry.npmjs.org/apache-arrow/21.2.0
[xcode]: https://github.com/apache/cordova-node-xcode/blob/4.0.0/RELEASENOTES.md
[stripe-js]: https://github.com/stripe/stripe-js/releases/tag/v10.0.0
[better-auth]: https://www.better-auth.com/docs/guides/1-7-upgrade-guide
[permission-catalog]: https://github.com/a2f0/agent-tool/blob/b1b9d0419233082bb5f4946566c2e84605ae42f3/src/permissions/catalog.ts
[cleanup-guards]: https://github.com/a2f0/agent-tool/blob/b1b9d0419233082bb5f4946566c2e84605ae42f3/src/workflows/repository.ts
[unsigned-gradle]: ../packages/app-capacitor/android/unsigned-validation.init.gradle
[android-17]: https://developer.android.com/about/versions/17/behavior-changes-17
[android-local-network]: https://developer.android.com/privacy-and-security/local-network-permission
[android-ct]: https://developer.android.com/privacy-and-security/security-config#CertificateTransparencySummary
[android-messagequeue]: https://developer.android.com/about/versions/17/changes/messagequeue
[typescript]: https://www.typescriptlang.org/docs/handbook/release-notes/typescript-6-0.html
[astro]: https://docs.astro.build/en/guides/upgrade-to/v7/
[astro-advisory]: https://github.com/withastro/astro/security/advisories/GHSA-26w7-cxv4-gfx2
[commitlint]: https://github.com/conventional-changelog/commitlint/releases/tag/v21.0.0
[lint-staged]: https://github.com/lint-staged/lint-staged/releases/tag/v17.0.0
[knip]: https://github.com/webpro-nl/knip/releases/tag/knip%406.40.0

[braces-advisory]: https://github.com/advisories/GHSA-vfj7-8cjw-p6xm

[cache-advisory]: https://github.com/advisories/GHSA-ch52-4w7c-c8xp
