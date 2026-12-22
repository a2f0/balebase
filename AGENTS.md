# Repository guidance

Read [README.md](README.md) for setup, [CONTRIBUTING.md](CONTRIBUTING.md) for
layout, validation, and pull requests, and
[docs/operations.md](docs/operations.md) for deploys and maintenance.

Balebase is the product; Tearleads, LLC is the company that provides it.
Product copy uses `productName`. Copyright notices, the legal pages, and any
other mention of the legal party use `legalEntityName`. Both are in
`packages/ui/src/brand.ts`. There is no "Balebase, LLC".

Work on a branch from
`agent-tool branch create <type>/<topic> --base main --remote origin`,
preserve unrelated edits, and do not force-push. Ship with the installed
`ship-pr` skill. Commit, title, CI, and version policy live in
`agent-tool.json`; the Git hooks and `ship-pr` apply it. Merging does not
deploy; deploy only when asked.

Before pushing, run the tests that cover the code you changed. The `pre-push`
hook runs the static checks that `pushGate` in `agent-tool.json` declares, and
CI runs `bun run verify`, the authority; when a CI job fails, read it with
`agent-tool pr logs` and push a reviewed fix. `check`, `test`, and `verify` are
run groups that record each step, so run them directly and find their evidence
with `agent-tool runs list --head <commit>`.

Run single Bun test suites through
`bun run agent-tool bun test [--cwd <package>] --log [-- args...]`, for example
`bun run agent-tool bun test --cwd packages/api --log -- src/app.test.ts`; the
package directory loads its `bunfig.toml`. Run other finite, noisy commands,
such as installs, builds, linters, package scripts, and Git commands that run
hooks, through `bun run agent:run --label <name> -- <command> [args...]`, for
example `bun run agent:run --label api-tests -- bun run --cwd packages/api test`.
Each keeps complete output in a private log, preserves the exit status, and
prints a compact receipt, with a bounded excerpt of the log on failure; read
more with `bun run agent:logs <log-path>`, raising `--tail-lines` or
`--max-bytes` as needed. A zero exit does not rule out warnings,
so inspect them. Run reviews, version preparation, audits, infrastructure
previews, interactive tools, and servers directly. Never narrow a suite or
silence warnings to reduce output.

For bank sync or reconnect failures, follow
[finance troubleshooting](docs/finance-troubleshooting.md). Read the scoped
connection and jobs, then probe Plaid's live institution health before asking
for another login or changing code. Keep login health separate from transaction
refresh health; preserve the existing Item and never expose credentials.

Capture screenshots through the `take-screenshots` skill, not by running
`bun run screenshots` directly, and check its `status` before anything
publishes them; [CONTRIBUTING.md](CONTRIBUTING.md#screenshots) has the layout.

State machines: make implicit state machines explicit when you write or change
code: one closed state type (a discriminated union, enum, or sealed type)
carrying each state's data, typed events, and one pure transition function,
with effects run on entering a state and async work tagged so only the current
request can finish. Follow the `explicit-state-machines` skill for what to
convert, what to leave alone, and how to prove behavior did not change;
`agent-tool state-machines` lists leads. Reviews flag new implicit machines.
Here, app machines are a `status`-tagged union with `type`-tagged events and an
exhaustive reducer in a `<thing>State.ts` beside its hook, with a table-driven
test (`shared/cursorPagesState.ts`, `businesses/businessRowState.ts`). Server
status columns (job runs, Plaid items, contracts and recipients) change only
through conditional `UPDATE ... WHERE status = <from>` writes; keep new ones so.

The skills in `.claude/skills` and `.agents/skills`, and the permission rules
in `.claude/settings.json` and `.codex/rules/agent-tool.rules`, come from the
pinned `@a2f0/agent-tool`; do not edit them. Classify the executables agents run
through `agent-tool bun x` in `permissions.executables` in `agent-tool.json`
instead. After changing the pin or that section, run `bun run agents:sync` and
commit the lockfile, skills, permission rules, and their manifests together.

The managed `audit-trails`, `app-store-readiness`, and `seo-optimization`
skills keep Balebase's own detail in its docs, not in the installed copies. An
`audit-trails` run reads the
[coverage review map](docs/audit-activity.md#coverage-review-map) and the rest
of [audit activity](docs/audit-activity.md); `app-store-readiness` runs the
[readiness lanes](docs/readiness.md); `seo-optimization` checks the hosts and
tiers in [search indexing](docs/operations.md#search-indexing) and probes them
with `bun run agent-tool seo probe`.

## Disk space

Never stop, wait, or ask because the disk is low or full. Before each heavy
build or test suite, and whenever a command fails with `No space left on
device`, run `bun run agent-tool space --ensure 20 --apply` and continue. It
removes only regenerable caches and build output, so it needs no approval,
whatever a saved memory about deleting says; give subagents the same rule. When
it is not enough, follow the `space-cleanup` skill.
