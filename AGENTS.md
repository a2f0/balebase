# Repository guidance

See [README.md](README.md) (setup), [CONTRIBUTING.md](CONTRIBUTING.md) (layout,
validation, PRs), and [docs/operations.md](docs/operations.md) (deploys,
maintenance).

In `packages/ui/src/brand.ts`, Balebase is `productName` (product copy) and
Tearleads, LLC is `legalEntityName` (copyright/legal text); there is no
"Balebase, LLC".

Branch via
`agent-tool branch create <type>/<topic> --base main --remote origin`; preserve
unrelated edits and never force-push. Ship with `ship-pr` per `agent-tool.json`
(commit, title, CI, version policy). Merging never deploys; deploy only on
request.

Test changed code before pushing. `pre-push` runs static `pushGate` checks; CI
runs `bun run verify` (authority; read failures via `agent-tool pr logs`). Run
`check`, `test`, and `verify` directly; inspect receipts via
`agent-tool runs list --head <commit>`.

## Output capture

Run single Bun suites with
`bun run agent-tool bun test [--cwd <package>] --log [-- args...]` (loads
`bunfig.toml`) and other noisy finite commands with
`bun run agent:run --label <name> -- <command> [args...]`. Inspect
`bun run agent:logs <log-path>` (exit 0 does not rule out warnings). Run
reviews, version prep, audits, previews, interactive tools, and servers
directly; never narrow suites or silence warnings.

## Disk space

Never stop or ask on low disk/ENOSPC: before heavy builds/tests or on
`No space left on device`, run `bun run agent-tool space --ensure 20 --apply`
(tell subagents too); use `space-cleanup` if still short.

## Local invariants

- **Finance / Plaid**: follow
  [finance troubleshooting](docs/finance-troubleshooting.md). Read scoped
  connection and jobs and probe Plaid live institution health before asking to
  re-login or changing code; keep login and transaction refresh health
  separate, preserve the existing Item, and never expose credentials.
- **Screenshots**: use `capture-artifacts`, not `bun run screenshots` directly;
  check `status` before publishing
  ([CONTRIBUTING.md](CONTRIBUTING.md#screenshots)).
- **State and status transitions**: app machines use a `status`-tagged union,
  `type`-tagged events (tag requests so only the current one finishes), and an
  exhaustive reducer in `<thing>State.ts` beside the hook with a table-driven
  test (`shared/cursorPagesState.ts`, `businesses/businessRowState.ts`). Server
  status columns (job runs, Plaid items, contracts and recipients) change only
  via conditional `UPDATE ... WHERE status = <from>` writes.
- **Managed harness files**: never edit `.claude/skills`, `.agents/skills`,
  `.claude/settings.json`, or `.codex/rules/agent-tool.rules`; classify
  `agent-tool bun x` executables in `agent-tool.json`
  `permissions.executables`. After changing the pin, `skills.profiles`, or
  `permissions`, run `bun run agents:sync` and commit lockfile, skills, rules,
  and manifests.
- **Skill docs**: `audit-trails` ->
  [coverage review map](docs/audit-activity.md#coverage-review-map) and
  [audit activity](docs/audit-activity.md); `app-store-readiness` ->
  [readiness lanes](docs/readiness.md); `seo-optimization` ->
  [search indexing](docs/operations.md#search-indexing) +
  `bun run agent-tool seo probe`.
