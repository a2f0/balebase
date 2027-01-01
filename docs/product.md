# Product reference

[Local setup](../README.md) · [Deployment and maintenance](operations.md)

## Click tracking

The hosted marketing website and browser app use
[`@a2f0/ct-client`](https://github.com/a2f0/ct) to queue eligible clicks in
memory and flush them to `https://ct.a2f0.net/v1/clicks`. Tearleads, LLC operates
CT, which is hosted on Cloudflare. CT records the
`balebase` site, `website` or `web-app`, production or staging, a fixed page
label, element tag, event ID, and click time. Every browser-app click uses the
generic page `/`, without collecting routes or workflow names. The marketing
site uses fixed public page names and `/other` for unknown pages. The client
does not send page text, link destinations, form values, query strings, fragments,
record IDs, account identifiers, cookies, or visitor/session IDs. Inputs,
textareas, selects, editable content, and `data-ct-ignore` subtrees are excluded.

The CT service adds the delivery request's full IP address and approximate
country, continent, region, city, and timezone from Cloudflare. IPs can identify
or link activity; these records are not anonymous. The read-only dashboard at
<https://ct-admin.a2f0.net> and its data API require a signed-in CT administrator
account to view click records, IP addresses, and location fields. CT accounts
are provisioned through its CLI; public registration is disabled. Events older
than 90 days and unreferenced locations are deleted by a daily job; Cloudflare
recovery copies have their own window.

Do Not Track (`navigator.doNotTrack === "1"`) and Global Privacy Control
(`navigator.globalPrivacyControl === true`) prevent capture and delivery.
Balebase leaves CT's GPC override disabled. The CT browser extension's opt-out
is also honored. Changing an
opt-out clears queued clicks and attempts to cancel delivery; it does not
erase events already received. Storage restrictions fail closed. There are no
tracking cookies.

Initialization is explicit and limited to the four deployed HTTPS origins
listed in [operations](operations.md#click-tracking-deployments). Local and
development builds, server rendering, automated browsers, synthetic clicks,
and the native Capacitor shell do not collect clicks. Browser tests intercept
CT requests locally, including tests that deliberately emulate a normal
browser to check DNT, GPC, origin guards, and the absence of workspace routes.

## Moving between pages

Every section moves the same way. Opening a record from a list adds a browser
history entry, and Back (or Forward) returns to the list as it was left: its
filters, the rows it had loaded, and its scroll position. The list stays mounted
but hidden while the record shows, and refreshes when it returns. The link at
the top of a record, such as **Transactions** or **Issues**, goes back to that
same list when the record was opened from it; opened another way, as in a new
tab, it opens the list. A link in the sidebar always opens a page afresh. Filters
refine the page on screen, so they add no entry of their own: Back leaves the
list rather than undoing its filters one by one.

Records open afresh, on the tab and at the scroll position they were left at
once they have loaded. A page's tab is in its address (`?tab=activity`, left out
for the first tab), so Back from a form opened under a project's **Forms** tab
returns to that tab, and a reload or a link opens it. So are the Inbox's folder
(`?folder=archived`) and deleted forms (`?view=deleted`). Reloading keeps the
scroll position too. Hidden lists are dropped when the person's access changes,
when unsaved work on them is discarded, or when a newer link replaces the
history they belong to; the eight most recent are kept.

The parts are in `packages/app/src/routing`: `workspaceHistory.ts` moves between
history entries, `PageStack.tsx` keeps the lists, and `scrollMemory.ts` the
scroll positions. A section says which of its pages are lists in
`workspaceRoutes.tsx`, and a record's page uses `BackLink` and `useReturn`. A
page reads and changes its own address with `usePageQuery`, and keeps its tabs
there with `usePageTabs`.

## Authentication

The API uses Better Auth with D1-backed email/password accounts and cookie
sessions. New accounts receive the `user` role. The `admin` role can access
admin-plugin operations and the example `GET /api/admin` route. Passwords must
be 12–128 characters, reset links expire after one hour, and a successful reset
revokes the user's existing sessions.

The main endpoints under `https://api.balebase.com/api/auth` are:

- `POST /sign-up/email`
- `POST /sign-in/email`
- `POST /sign-out`
- `GET /get-session`
- `POST /request-password-reset`
- `POST /reset-password`
- `GET /admin/list-users` (admin only)
- `GET /organization/list`
- `POST /organization/update`

After creating the first account, bootstrap its admin role with:

```sh
bun run auth:set-role person@example.com admin
```

Pass `--local` as the third argument to update the local D1 database instead.
Later role changes use `auth:set-role` or, for revoking another root admin, the
Users page. The script records each change in `user_role_events` with the
previous and new role and the operator who ran it, in the same statement as the
change; setting the role a user already has changes and records nothing.
Operators are not Balebase accounts: the event keeps `AUTH_OPERATOR_NAME` and
`AUTH_OPERATOR_EMAIL`, defaulting to the operator's Git `user.name` and
`user.email`, and the script refuses to run without a name. Better Auth's
`/admin/set-role`, `/admin/update-user`, and `/admin/create-user` endpoints are
disabled because they change roles without the revocation route's self-guard
and history. Its admin endpoints that would set another person's password, ban
or unban them, revoke their sessions, remove them, or impersonate them
(`set-user-password`, `ban-user`, `unban-user`, `revoke-user-session`,
`revoke-user-sessions`, `remove-user`, `impersonate-user`,
`stop-impersonating`) are disabled for the same reason; account deletion goes
through the recorded deletion queue below. Public account registration
is enabled for now. The client includes sign-up, sign-in, sign-out, reset
request, and new-password screens. Object-storage endpoints require an
authenticated session, and each organization's upload library is isolated in
D1 with new R2 objects stored below an organization-specific prefix.
Registration sends a
one-hour verification link, but unverified users can sign in immediately. The
library displays a reminder with a resend action until the address is verified.
Root admins can list registered accounts at `/root/users` and inspect all
organizations at `/root/organizations`. Clicking an organization name opens
its admin detail page with the organization's people, employee requirements,
Checkr results, and links to
available Checkr reports, without changing the admin's active workspace.
The organization list and detail overview show each organization's Plaid Item
count: bank login connections, including those with sync errors, excluding
disconnected connections retained for transaction history.
Authenticated API requests record each account's last active date; an
impersonated session, which only earlier releases could start, does not. Root
admins see it on both pages, and organization owners and administrators see it
for members under Organization → People. Other members do not receive it.
The shared inbound mailbox is at `/inbox`. Each account receives a default
organization at signup; existing accounts are backfilled by the organization
migration. Organization owners and
administrators can rename their organization at `/organization`. The API
independently enforces the platform `admin` role for administrative data.

Account settings let each user choose the default organization for new sign-ins,
including signing in after a session expires. Saving that preference does not
switch an existing session: reopening or refreshing it keeps its active
organization. This behavior is shared by the web, iOS, and Android apps.
The **Finance** switch under **Account settings → General** makes the
sidebar's Finance open on uncategorized expenses
(`/finance/expenses/category/uncategorized`) instead of every transaction. It
is saved to the account (`PATCH /api/account-settings/finance-start`, returned
with the session), so it follows the person to every device. A second switch
in the same card, **Open Finance on transactions grouped by payee**, makes
Finance's transactions open in the **By payee** view instead of the list
(`PATCH /api/account-settings/finance-view`, also returned with the session);
the two combine, opening uncategorized expenses grouped by payee, and the
view can still be switched on the page. A list in the same card, **Open
Finance on transactions from**, picks the period Finance's filter starts on:
**Current year**, **Previous year**, or **All time** (the default), by the
device's local calendar (`PATCH /api/account-settings/finance-period`, also
returned with the session). It applies to the overview and Categories' counts
alike and combines with both switches; the period can still be changed on the
page, and **Clear filters** returns to all time. The last switch, **Categorize
a payee’s transactions without confirming**, is on by default: **By payee**'s
**Categorize N transactions** applies a category as soon as it is picked (one
stepped to with the keyboard in the closed list waits for **Categorize**). Off,
it always waits for its **Categorize** button
(`PATCH /api/account-settings/finance-categorize`, also returned with the
session). Like the default organization, these are personal choices and record
no activity.
The theme, the sidebar's width, Categories' **Hide categories with no
transactions** switch, and the grid or list layout of template lists (a list
unless the person picks the grid) are kept in the browser instead. They
belong to the device rather than an account, so switching accounts keeps
them and signing out of any account clears them, even with another account
still signed in; the next person starts from the defaults. Other open tabs
follow the theme at once and read the rest again when they reload or change
accounts. Offline work, saved bank transactions, and pending Plaid repair
reports follow their own sign-out rules.

Root admins use `/root/jobs` to run platform maintenance and inspect maintenance
and bank sync history. Every run uses the shared background queue and D1 run
record, with a stable ID, source, the requesting admin's name and email when it
was requested by hand, timestamps,
processing attempt count, status, structured output, and chronological logs.
Each bank page counts as a processing attempt, including retries. The page
refreshes automatically, filters by job and status, and loads older runs as you
scroll. Loaded runs and expanded details stay in place; a button also supports
manual loading and retries. Logs have their own pagination. It is restricted to
root admins, including the history endpoints
`GET /api/admin/jobs/runs` and `GET /api/admin/jobs/runs/:runId`.

Each job row has an actions menu (the menu button, or right-click): **Run
now**, **Dry run**, **Edit schedule**, **Pause schedule** or **Resume
schedule**, and **View history**; bank sync offers only **View history**. A
job's name, or **View history**, opens its own page (`/root/jobs/<job-id>`):
its schedule, when it next runs, and who last changed it, with **Dry run**,
**Run now**, and the schedule actions, and tabs for only that job's run
history, schedule changes, and manual requests.

Each maintenance **Run now** action requires confirmation and uses the same
retention rules and batch sizes as scheduled runs. **Dry run** queues a run
marked as a dry run: read-only queries count what the job would change now,
within its batch limits (such as `eligible` and `wouldPurge`), and it deletes
nothing, sends no email, and calls no provider. A dry run never joins an
active real run, or a real run an active dry run. History marks dry runs, and
their details say nothing was changed. `POST /api/admin/jobs/:jobId/runs`
accepts JSON `{"confirm":"<jobId>"}`, with `"dryRun": true` for a dry run, an
authenticated admin session, and the configured client `Origin` header. It
responds with 202 and the saved run; an active run of the same job and kind
is reused. The request is refused with 403, recording nothing,
when the caller's stored role is no longer `admin`. Each accepted request,
including one that joins an active run, adds a log line to the run naming the
requester and a row to `maintenance_requests` (job, run, whether it joined an
active run, whether it was a dry run, time, and the requester's ID, name, and
email) in the same transaction. That history is kept after job history expires
and after the requester's account is purged, so destructive runs stay
attributable. Root admins read it under **Manual requests** on the Jobs page
(`GET /api/admin/jobs/requests`). Closing the page does not stop execution.
Bank sync is listed here for inspection; it is requested from Finance for a
specific connection or through daily sync settings.

Maintenance schedules are five-field cron expressions in UTC saved in D1
(`job_schedules`), so each tier follows its own. By default every maintenance
job runs hourly at 17 minutes past the hour except **Purge trashed email**,
which runs only on request. Root admins change a job's expression with **Edit
schedule** and stop or restart it with **Pause schedule** and **Resume
schedule**; a paused job runs only on request. `PUT
/api/admin/jobs/:jobId/schedule` takes `{"cron": "...", "enabled": true}`
with the client `Origin` header, refuses an expression that is not valid or
never runs with 400, and refuses with 403, changing nothing, a caller whose
stored role is no longer `admin` or an impersonated session. Each change is
recorded with the admin's name and email and the previous schedule in
`job_schedule_changes`, in the transaction that makes it, and kept after the
admin's account is purged; the job's page lists them under **Schedule
changes** (`GET /api/admin/jobs/:jobId/schedule/changes`). Saving the schedule
a job already has records nothing.
Runs start only through `POST /api/admin/jobs/:jobId/runs`, which answers 202
with the queued run; there is no endpoint that waits for a result.
`GET /api/admin/jobs` lists every job, bank sync included.

Root admins manage organization deletion from the actions menu in each row of
`/root/organizations`. Marking requires typing the organization name in a
confirmation modal; restoring also requires confirmation.

Root admins open a person's page at `/root/users/<user-id>` by clicking their
row at `/root/users`, or their name, or **View details** in the row menu. Its
**Organizations** tab lists the organizations the person belongs to that are
not marked for deletion, default first, with their role, the member count, and
when they joined; each links to the organization's page
(`GET /api/admin/users/:userId/organizations`). Its **History** tab shows the
platform history described below.

Root admins can mark users for deletion or cancel a pending request from the
row actions menu at `/root/users`. Marking requires typing the user's email.
The list shows pending requests, their dates, and who initiated them. Admin and
system accounts, including the acting admin, cannot be marked from this page.
The action uses the same
30-day queue and retention rules as self-service requests below; it does not
ban the user or delete their organizations.

Apply migration `0071_record_user_deletion_activity.sql` before deploying the
admin user actions. New requests retain the initiating user's ID, name, and
email; older requests show no recorded actor. Requests and cancellations,
including self-service actions, record actor snapshots and the request date in
`user_deletion_events` in the same database transaction. Duplicate requests
preserve the original date and actor and do not create another event. Pending
attribution is visible only to root admins, who also read the full history
under **History** on the person's page, from **View details** in the row menu
at `/root/users` (`/root/users/<user-id>`,
`GET /api/admin/users/:userId/history`). History remains after cancellation
and is removed when the target account is purged; the purge then leaves a
`user.purged` record in **Root Admin → Jobs → Purge history** naming the
requester (a root admin by name and email, the account
holder by ID only) and the request date, but not the purged account's name or
email (migration `0086_record_system_activity.sql`).

Root admins can revoke another account's root admin role from the **Users** row
menu after a confirmation. The API refuses to revoke the caller's own role,
and a revocation takes effect only while the caller still holds the role, so two
admins cannot revoke each other. Each revocation records the actor, target,
time, and previous and new roles in `user_role_events` in the same transaction;
like deletion history, root admins read it under **History** on the person's
page, and it is removed when the target account is purged. Apply migration `0077_record_user_role_activity.sql`
before deploying. `auth:set-role` changes record `role_set` events with an
operator actor (migration `0082_record_account_history.sql`).

**Account settings → Security** lists the person's latest 50 security and
profile changes: turning two-factor authentication on or off, regenerating
backup codes, changing or resetting their password, and changing their name
(with the old and new name) or picture
(`GET /api/account-settings/security-events`). Moving to another authenticator
app means turning two-factor off and setting it up again, so it lists both;
"Authenticator app replaced" appears only in older history. Database triggers record
each change in `user_security_events` in the statement that makes it, so a
failed verification, a wrong password, or a change that cannot be recorded
changes nothing. Every remaining path to these changes is the person's own
session or password reset link, so the event names no separate actor. Changes
made before migration `0082_record_account_history.sql` (and, for the
authenticator, backup codes, name and picture, before
`0085_record_access_lifecycle.sql`) were not recorded. Using a backup code to
sign in changes nothing that is listed. Only
the person reads the list in the app; root admins read it in D1. It is removed
when the account is purged. Signing out other sessions is not recorded: Better
Auth deletes those session rows the same way it signs a session out.

Users can request or cancel account deletion under **Account settings → General**.
Apply migration `0048_create_user_deletion_requests.sql` before deploying this
feature. The `purgeRequestedUsers` job processes up to 25 requests per run after
30 days, both hourly and on demand. Accounts remain active during the waiting
period. Admin and system accounts, members of active organizations, and users
referenced by retained form, financial, or contract records are kept, and
each run reports every account it kept with why. Contract
creators, senders, and event actors remain linked to their history. Blocked requests
rotate through the batch so they do not starve later requests. Organizations and
their retained records must be managed separately; this does not erase all data
an organization holds about a person. Users can cancel until their account is
actually purged. Cancellation and eligibility are rechecked at deletion time.

The **Purge deleted organizations** job permanently removes up to 25 organizations
per run once they have been deleted for at least 30 days. Root admins can run it
from **Root Admin → Jobs**, where its saved output shows purged, skipped, and
failed counts, including partial progress on failed runs. Failures are isolated
per organization and previous attempts rotate behind untouched organizations. It
also runs on its schedule, hourly by default. Restoring an organization before
the purge protects it; after the purge it cannot be restored. Organization records
for each organization are removed together and their files are queued for
**Purge deleted files**, which waits at least 15 minutes for uploads to finish
and retries storage failures. File cleanup removes 25 objects per run, so a large
backlog can take days to drain; root admins can start additional cleanup runs.
User accounts are retained and follow the separate account-deletion policy. The
organization's banks are disconnected at Plaid before its records go; if Plaid
refuses, the organization fails and a later run tries again. Restoring it
between those runs does not bring back banks already disconnected, which must
be connected again. Each
purge records `organization.purged` in **Root Admin → Jobs → Purge history**
with who deleted the organization and how (owner or root admin), but not its
name; the organization's own activity is removed with it.

**Root Admin → Plaid usage** (`/root/plaid-usage`) shows how many bank
connections Plaid bills this month, by organization and over the last 12
months, with an estimated cost once
[a rate is set](operations.md#plaid-usage-and-cost). Plaid bills every
connection that exists at any point in a UTC calendar month, in full, including
those with sync errors. The page warns about connections deleted here without
being removed at Plaid, which it keeps billing. The counts come from Balebase's
own records (`plaid_item_usage`). Deleting a connection's data or purging its
organization leaves only the months the connection was billed for, with nothing
that names it or its organization; a connection Plaid was never asked to remove
also keeps its IDs, so that it can be. The counts leave out connections deleted
before migration `0110_record_plaid_item_usage.sql`, and they still include one
whose owner revoked access at Plaid or the bank.

Root Admin → Jobs shows each job's run schedule. Production maintenance is
queued hourly at 17 minutes past the hour (UTC); staging maintenance is manual
only. Bank sync checks every five minutes for enabled connections due for their
daily UTC run. Schedules describe queueing times; queue availability and preceding
jobs can delay execution.

Completed, failed, and cancelled job runs and their logs are retained for 30 days
from completion; queued and running jobs are retained until resolved. The
five-minute scheduler purges expired history in batches. Bank-run history also
follows connection and organization deletion. Job history is operational history,
not an immutable audit ledger; domain activity and deletion history retain their
own policies. Requester snapshots and run creation are committed together, and
lifecycle logs are written by database triggers in the same transaction as
state changes.

Saved output uses named counters and flags: purge counts, blocked user counts,
subscriptions checked, contract reminders, screening/notification counts, and
bank import counts. Logs retain lifecycle changes, attempts, retries, page
checkpoints, cancellations, and outcomes. Provider payloads, tokens, bank cursors,
and raw exception messages are excluded from admin responses and saved logs.

Every maintenance job reports each item it selected and did not finish, the
same way. An item is **skipped** when something else changed or held it first
and a later run sees it again on its own, **blocked** when a rule or retained
data keeps it until someone changes that, and **failed** when an error stopped
it. Each comes with a reason from one shared list (`packages/validators/src/jobItems.ts`):
for example, an account blocked because it is still a member of an active
organization, or because retained records still reference it. Saved output
adds one count per outcome and reason, such as `"blocked.retainedRecords": 2`,
which the run's details list under **Left unfinished**. Each item is also
logged, before the run's completion, failed runs included: one line naming
the outcome, the record, and the reason, with its context, such as the
organizations an account belongs to, or the retained rows by table and
organization with when a deleted organization's purge removes them. A run
logs at most 200 items one by one and a tally of all of them after; item
lines are info when skipped, warn when blocked, and error when failed, and the
tally takes its most severe item's level. A thrown error is reported by kind
only (a retained-record constraint, a Stripe or Checkr request with its HTTP
status, or unexpected), never by its message. Reading why an item was left
unfinished never fails it or stops the batch: when that read fails, the item
keeps its general reason without context. A dry run reports the items it can
predict without trying, worded as predictions. **Purge old billing receipts**
deletes in one statement and leaves no item unfinished. [Unfinished job
items](job-items.md) lists the reasons each job gives, with diagrams.
Maintenance failures can have partial effects; interrupted maintenance is marked
failed after its lease expires and requires review before a fresh manual run.
Bank sync retains its existing checkpoint and automatic retry policy.

Cloudflare Workers Logs additionally records invocation diagnostics under
`event = background_job`, `jobId`, and `runId`, or `job_dispatch_failed` and
`job_delivery_failed` for queue delivery problems. Both API configurations enable
Workers Logs with full head sampling. [Workers Logs][workers-logs] retention is
separate from the application's 30-day job history.
[Cloudflare Audit Logs][cloudflare-audit-logs] records Cloudflare account
and configuration actions and is separate from this application's user actions.

[workers-logs]: https://developers.cloudflare.com/workers/observability/logs/workers-logs/
[cloudflare-audit-logs]: https://developers.cloudflare.com/fundamentals/account/account-security/audit-logs/

Organization owners and organization admins can manage groups and group
members at `/organization`. Groups use Better Auth teams underneath and can
grant application capabilities: Finance and Background checks. Every
organization starts with two groups containing its initial owner, Finance
(Finance access) and HR (Background checks access), and with no other group:
Better Auth's default team is turned off. Finance navigation and every
`/api/finance` request require membership in a group with the Finance
capability and enabled paid features for the organization. The Background
checks page and every background check request need membership in a group
with the Background checks capability; owners and admins outside such a group
don't see background checks. Group membership doesn't follow roles: someone
demoted from owner or admin keeps the HR group, and its background checks,
until removed from it, and a new owner or admin joins only when added.

**Organization → Access** lists groups as compact rows; each opens a group page
(`/organization/access/groups/<id>`) with **Members**, **Access** (name and a
checkbox for each capability), and **History** tabs. Built-in groups cannot be
deleted: the starting Finance and HR groups can be renamed and their members and
access changed, and the **Admins** group lists every owner and admin, follows
member roles, is read-only, and shows role changes as its history. A save of a
group (`PATCH /api/organization-groups/<id>`) changes only the capabilities its
`managedCapabilities` names and keeps the group's others. Without that field, an
API key's save, including the MCP `update_group` tool, decides every capability,
so an integration that sends `capabilities: ["finance"]` removes Background
checks; a signed-in app's save decides Finance alone, as apps built before
Background checks know no other. Apply migration `0089_mark_built_in_groups.sql`
before deploying; it marks each organization's starting Finance group as built
in. Apply migration `0108_hr_background_checks.sql` before deploying the API; it
gives each existing organization a built-in HR group of its owners and admins
with Background checks access (named **HR (built-in)** where a group named HR
exists), so no one who handled background checks loses them.

**Organization → General → Paid features** has one **Enable paid features**
switch for owners and admins. It applies to everyone in that organization,
across devices, separately from personal account preferences. Background checks
and Finance are listed in the shared `paidFeatures` constant in
`packages/validators/src/rules.ts`. Apply migration
`0101_organization_paid_features.sql` before deploying the API. It defaults the
setting to enabled, preserving existing access. Members can read it; only an
organization's owner or admin can change it through
`PATCH /api/organization-settings/current`. The matching
`GET` returns the saved setting.

Turning it off hides Finance and blocks its API access, including finance-linked
data in other features. It prevents new Checkr background-check requests and
submissions and stops new bank sync work. Existing records, bank connections,
group memberships, and subscriptions are retained; disabling features does not
cancel billing or refund charges. Provider callbacks can still finish reports
already ordered. Ordinary employee documents and manually tracked credit checks
remain available. Re-enabling restores access subject to the usual permissions.
The API can still create requirement records for manual tracking: assigning a
requirement does not order a paid report. The app hides new background-check
assignments while paid features are disabled; Checkr ordering is blocked for
every client.
Changes record the actor and previous and new setting in organization Activity.

Authentication needs a strong `BETTER_AUTH_SECRET` in the ignored
`.secrets/prod/app.env`. Production password reset additionally requires
Cloudflare Email Sending to be enabled for `auth.balebase.com`, with
`security@auth.balebase.com` permitted as a sender. Sending DNS records and
DMARC policy are isolated under `auth.balebase.com`, leaving the apex free for
other mail. The deployment script uploads the auth secret to the Worker but
never places it in Wrangler configuration or Terraform state.

## API keys and MCP

Organization owners and admins create API keys under **Organization → API
keys** (`/organization/api-keys`). Each key has a name, an access level (read
everything, or read and write everything), and an expiration of 30 days, 90
days, one year, or never. The `tlk_` token is shown once at creation; D1 keeps
only its SHA-256 hash and an identifying prefix. An organization can have 50
active keys. Creating and revoking keys appear in the Activity feed, and each
key records when it was last used, to the minute.

The API keys page has **Claude Code**, **Codex**, and **Generic** tabs with
copy buttons for connection setup. New keys fill in the secret until you click
**Done**. On later visits, the same tabs use `YOUR_API_KEY`; replace it with
your saved active key. A key's displayed prefix cannot authenticate a client.
Claude Code offers a terminal command, Codex offers a `~/.codex/config.toml`
entry, and Generic offers the Streamable HTTP URL and authorization header.
The syntax follows the [Claude Code MCP guide](https://code.claude.com/docs/en/mcp)
and [Codex MCP guide](https://developers.openai.com/codex/mcp).

Activity recorded through a key still names its creator, and also names the
key and whether an MCP tool or a direct REST call made the change, for example
"Sam via Claude Desktop (MCP)". Give each agent or integration its own key to
tell them apart. Activity API responses carry this as `actor.apiKey`
(`{ id, name, channel }`, with `channel` either `mcp` or `rest`), or `null` for
changes made in the app.

A key acts as the person who created it, inside its own organization only. It
never carries the platform `admin` role, cannot be created while impersonating,
and follows the same seat, Finance group, and two-factor rules as its creator's
session. A key counts as two-factor verified only when the session that created
it was; if the organization later requires two-factor authentication, create a
new key after signing in with it. A key stops working when it is revoked or
expires, when its creator is no longer an owner or admin there, or when the
organization is deleted. Changing the creator's role below admin, removing
them, or their leaving revokes their unexpired keys, recorded as
`api_key.revoked` naming who made the change and why, and the API keys page
shows the reason; regaining the role or rejoining does not bring a key back.
Send it as `Authorization: Bearer <key>`. Keys reach
the workspace routes: activity, forms, businesses, contracts, employee forms,
equipment, finance, inbox, library folders and files, groups, `/api/me`, the
people list, and (read-only) projects. Read keys may only use `GET`. Account
settings, billing, organization settings, API key management, root
administration, and Better Auth endpoints stay session-only, so a leaked key
cannot create more keys or change sign-in security.

The MCP server is at `https://api.balebase.com/mcp` and uses Streamable HTTP
with the official TypeScript SDK. It serves the stateless `2026-07-28`
revision and, through the SDK's stateless fallback, clients that still open
with `initialize`. It keeps no sessions and has no standalone event stream.
It accepts only API keys and rejects browser origins other than the client.
Each tool calls one REST route with the caller's key, so the route's own
validation and permissions apply; read keys are offered only the read tools.
Tools do not upload or download files, connect or remove Plaid institutions,
write or edit Markdown contracts outside templates, set up inbox domains and
addresses, change projects, or submit a person's screening form; use the app for
those. A test (`mcpCoverage.test.ts`) requires every route a key can call to have
a tool or a stated reason not to. Connect Claude Code with:

```sh
claude mcp add --transport http balebase https://api.balebase.com/mcp \
  --header "Authorization: Bearer <key>"
```

Other clients need Streamable HTTP and a custom header. There is no OAuth
authorization server yet, so clients that only support OAuth cannot connect.
Apply migrations `0060_create_organization_api_keys.sql` and
`0061_attribute_activity_to_api_keys.sql` before deploying.

## Inbound mailboxes

In **Inbox → Manage inbox addresses**, an organization owner or administrator
adds a domain, publishes the TXT record shown, and chooses **Verify domain**.
Verification proves control of that exact domain. Each connected address
creates a named inbox and receives its own forwarding address. Configure your
mail provider to deliver the selected recipient to that address. Organization
members choose a mailbox in **Inbox** to read its messages, attachments,
archive, and trash. Existing uploads continue to arrive in **Default inbox**.

Disconnecting an address stops delivery through both its public and forwarding
addresses and retains its inbox history. Release a domain after disconnecting
its addresses. Only a platform administrator managing the organization can
connect or disconnect a Balebase-owned address.

## Library folders and inbox links

Library documents can be organized into flat, organization-scoped folders,
each opened at `/library/<folder-id>`. A document lives in at most one folder;
deleting a folder returns its documents to the library root. A folder's
Activity also lists the files uploaded into, moved into or out of, and deleted
from it. Each file's history opens from its card at `/library/files/<file-id>`
and stays readable after the file is deleted.

Inbox messages can be linked to library folders, equipment, and imported
finance transactions. Links live in one polymorphic table,
`inbound_email_links`, whose `target_type` is `library_folder`, `equipment`,
or `finance_transaction`. A polymorphic reference cannot carry a foreign key,
so database triggers remove links when their target row is removed, and
purging an email cascades to its links. Email has three statuses: Inbox,
Trash, and Archived. The message toolbar archives email or moves it to Trash;
archived email leaves the Inbox but keeps its attachments and links, remains
available from linked records, and can be moved back to Inbox. Linked email
cannot be moved to Trash, including email with Finance links hidden from the
current user. Email in Trash is eligible for removal by the on-request **Purge
trashed email** maintenance job after 30 days and can be restored until it is
purged. Legacy email already in Trash keeps its links but is hidden from
linked records until restored. Links to transactions that Plaid has since
removed are hidden. Links to deleted equipment are hidden too, and do not keep
an email out of Trash. Creating, removing, or seeing transaction links
requires the Finance capability. A folder lists its linked emails, and a
transaction shows its linked emails in the Finance transaction list.

PDF and image attachments preview in the inbox. PDFs are rendered in the
browser with [PDF.js](https://mozilla.github.io/pdf.js/), which loads on the
first preview; the client build copies its image decoders, colour profiles,
character maps, and standard fonts to `/pdfjs/`. Only raster image formats are
previewed, so SVG attachments download instead.

## Equipment

The organization-scoped Equipment page at `/equipment` tracks computers, cell
phones, and monitors with their make, model, serial number, and purchase date.
Each item can be assigned to one organization member at a time, and removing a
member from the organization returns their equipment to unassigned, recorded
in each item's history with the person who removed them (or who left). Every
member can view equipment; organization owners and admins add, edit, assign,
delete, and restore it. Receipts and other inbox emails link to equipment the
same way they link to folders, and any member can link or unlink them.
Deleting an item hides it: it keeps its assignee, email links, and history,
and it is listed under **Deleted equipment** on the Equipment page, where
owners and admins restore it as it was (`GET /api/equipment/deleted`,
`POST /api/equipment/:id/restore`). While it is deleted its email links are
hidden, so they neither list on their emails nor keep them out of Trash, and
it takes no new links. Deleting and restoring record a snapshot of the item,
including who held it, in its history. Migration
`0097_soft_delete_equipment.sql` adds the soft delete. The API owns the
list of equipment types, so adding one needs no migration; an item keeps its
type if that type is later retired.

## Businesses

The organization-scoped Businesses page at `/businesses` keeps the
organization's legal entities: name, EIN, DUNS number, incorporation date, and
address. Every member can view businesses; organization owners and admins add,
edit, delete, and restore them. EIN and DUNS numbers are unique in the
organization. Deleting a business hides it: it keeps its history and its
identifiers, and it is listed under **Deleted businesses** on the Businesses
page, where owners and admins restore it as it was
(`GET /api/businesses/deleted`, `POST /api/businesses/:id/restore`). Because
a deleted business keeps its EIN and DUNS number, adding or editing a business
to use one is refused with a pointer to restoring the deleted one, so a
restore never collides. Migration `0098_soft_delete_businesses.sql` adds the
soft delete.

## Projects

The organization-scoped Projects page at `/projects` groups members around the
form templates they use. Each project has a name, an optional description,
members, and the templates turned on for it: published global templates and
the organization's own published templates. A template stays turned on as it
gets new versions, so members always receive its current version. Every member
can view projects; organization owners and admins create, edit, delete, and
restore them, add and remove members, and turn templates on and off. Deleting a
project hides it: its forms keep belonging to it, it takes no new forms, its
members and templates stay, and it is listed under **Deleted projects** on the
Projects page, where owners and admins restore it (`GET /api/projects/deleted`,
`POST /api/projects/:id/restore`). A person who leaves or is removed
from the organization drops out of its projects' members without the projects
being changed, and appears in them again on rejoining. Editing a project's name
or description requires `expectedRevision` from its latest response; an edit
made from an older revision returns 409. Drafts and unpublished templates are
not offered, and turned-on templates that are later unpublished or discarded
stay turned on but are no longer listed, counted, or downloaded; publishing an
unpublished template again restores it. Each project page has four tabs:
**Members**, **Forms** (start forms from the templates turned on; see
[Forms on this device](#forms-on-this-device)), **Project setup** (owners and
admins turn published templates on and off), and **Activity**. For owners and
admins, each project on the Projects page has a menu (its menu button, or
right-click) with **Edit** and **Delete**, each deleted project one with
**Restore**, and each member on **Members** one with **Remove from project**.
Creating, editing, deleting, and restoring a project, membership changes, and
template changes are
recorded in Activity, which keeps a deleted project's history. Migration
`0078_create_projects.sql` adds the project tables, and
`0091_require_audit_projects.sql` the soft delete, with a trigger that refuses
deleting a project row except through its organization's purge.

## Contracts and e-signature

The organization-scoped Contracts page at `/contracts` accepts uploaded PDFs
and written contracts. Any member uploads a PDF (up to 10 MB), adds signers,
and places signature, initials, date signed, full name, and text fields on
its pages. Uploaded-PDF drafts save automatically as they are edited. Sending
checks that every signer has a name, a valid email, and a signature field.
Signers sign in any order or one after another; a sequential signer is emailed
only once everyone
before them has signed. A contract can carry a due date, after which it is
flagged overdue but stays signable, and a reminder interval. The hourly cron
re-emails signers who have not signed once the interval has passed since their
last email, and **Send reminder** emails them immediately, at most once an
hour. A sent contract can be voided, which invalidates its signing links;
drafts, completed, declined, and voided contracts can be deleted. Creating,
sending, voiding, and deleting a contract, and creating, versioning, publishing,
unpublishing, and deleting a template, appear in Activity, which keeps a deleted
contract's status, document hashes, and signer, signed, and decline details;
a template's page lists its own history, and a contract's own history
names the API key and channel behind changes made through a key. Migration
`0084_attribute_contract_events.sql` adds that key attribution.

### Written contracts

**New written contract** opens a visual editor with a **Markdown** source
mode. Both modes preserve signer-field IDs and formatting: paragraphs,
headings, bold, italic, hard line breaks, and flat numbered or bulleted lists.
Links, images, tables, nested lists, code, and raw HTML are refused rather than
silently discarded. The editor never executes document content.

Signer role keys, such as `client`, connect fields to names and email
addresses. `:value[client.name]` and `:value[client.email]` resolve from that
role; other keys resolve from the editor's **Merge values**. Merge values are
literal text, not more Markdown, and are resolved before sending. Renaming
or removing a role requires updating its document references.

```markdown
# Service agreement

Services for :value[client.name] at :value[project.site].

Initial here: :initials{#scope-initials role="client"}

::signature{#client-signature role="client"}

Name: :name{#client-name role="client"}

Signed on: :signed-date{#client-date role="client"}

Title: :text{#client-title role="client" label="Title" required="false"}
```

Fields need unique IDs and an assigned role. Only text fields can be optional.
**Save and preview** saves the source, role assignments, and values together
with a generated PDF and its field positions. Written drafts save manually,
can be reopened from Contracts, and warn before leaving with unsaved changes.
Invalid source remains in the editor for correction and cannot be saved.

The preview displays the exact saved PDF. Authors confirm they reviewed its
pages and signer assignments before sending; any edit invalidates that review.
Concurrent saves and sends require the expected revision. Sent documents keep
their source and PDF frozen, and completion stamps that PDF rather than
rendering Markdown again. Draft revisions appear in the contract's history.

The first format is version 1, limited to 50,000 source characters, 200 fields,
100 pages, and 100 explicit merge values of up to 2,000 characters each.
Generated documents use US Letter pages and standard Helvetica fonts;
unsupported authoring characters are rejected instead of replaced.
PDF uploads remain available alongside written contracts.

The API creates written drafts with `POST /api/contracts/authored` and updates
them with `PUT /api/contracts/:id/authored`, including `expectedRevision`.
Sending a written draft requires `expectedRevision` in the send route's query.
Migration `0102_contract_authoring.sql` stores authored snapshots and queues
replaced draft PDFs for the existing file cleanup.

### Contract templates

Contract templates at `/contracts/templates` support uploaded PDFs and written
Markdown documents without assigning actual people. Fields belong to named
signer roles such as Employee or Company. **New written template** uses the
same visual and Markdown editor as written contracts, with reusable merge-value
defaults. Its saved sample PDF uses role labels and bracketed placeholders for
missing values; those placeholders are not stored as defaults.

**Save as template** also copies a written contract's current text, role keys,
merge values, message, and reminder settings into a new draft template. It
does not copy recipient identities or the due date. Text and explicit values
can still contain sensitive information; review them before sharing the
template. Unsaved contract edits are included without saving or navigating
away from the original contract.

New templates start as **drafts**. Owners and admins can **Publish** or
**Unpublish** the latest version. To promote older content, first save it as a
new version. **Save version** and publication changes append immutable
versions; ordinary saves retain the latest publication status, so editing a
published template produces another published version. You can select an
older version, use it, or edit it to create the next version. Concurrent saves
must match the current version.

**Use this version** requires both the selected version and the template's
latest version to be published. Map each role to a person's name and email,
and override written-template merge defaults for this contract only. The
server generates a fresh PDF and signer fields from the selected Markdown,
actual recipients, and values. Review the saved draft before sending.
Unpublishing blocks new contracts from all versions, but does not change
existing contracts.

Each draft owns its PDF, recipients, fields, authored snapshot where present,
and source-version provenance. Changing or deleting a template does not change
existing contracts. Deleting a template or purging its organization queues all
of its version PDFs for cleanup. Migration `0050_create_contract_templates.sql`
adds versioned templates and provenance; `0103_contract_template_authoring.sql`
adds written snapshots and publication status, retaining existing PDF templates
as published. Written templates are created through
`POST /api/contracts/templates/authored`; the existing version and
create-contract routes also support written templates.

Signers need no account. Each receives a link to `/sign/<token>` from
`security@auth.balebase.com`, with the sender's address as reply-to. The token
is an HMAC-SHA256, keyed by `BETTER_AUTH_SECRET`, of the recipient ID and a
random nonce; only the nonce and a hash of the token are stored, so reminders
can resend the same link. A link must still derive from the current secret, so
rotating `BETTER_AUTH_SECRET` invalidates every outstanding signing link; the
next reminder carries a fresh one. A signer adopts a typed or drawn signature,
agrees to use electronic records, and finishes, or declines with a reason,
which ends the contract for everyone.

When the last signer finishes, the API stamps each signature and value into
the PDF with [pdf-lib](https://pdf-lib.js.org/), honouring page rotation, and
appends a certificate of completion listing the original document's SHA-256,
each signer's time, IP address, and browser, and the audit trail. If stamping
or routing fails after a signature is recorded, the hourly cron finishes the
contract. The signed copy is emailed to every signer and the sender (attached
when it is 8 MB or smaller) and can be downloaded from the contract or the
signing link. Original and signed PDFs live in R2; deleting a contract or
organization queues them in `deleted_object_cleanup` for the scheduled purge.

## Audit activity

The workspace **Activity** page (`/activity`) brings together changes to form
templates, forms, issues, equipment, organization roles, API keys, transaction
annotations and categories, contracts, and the forms and checks requested of
people. Filter by resource to follow a particular area;
form and transaction filters include their attached issues, while **Workspace
issues** shows standalone issues. Transactions are available only to people
with Finance access, requested forms and credit checks only to organization
owners and admins, and background checks only to members of a group with
Background checks access. Events show the actor, time, resource, and recorded change
details. API-key actions also identify the key and REST/MCP channel.

The shared `activity_events` model records events atomically with successful
changes, using database triggers or transactional statements. Workspace and
record histories use cursor pagination; global form histories respect publication
permissions. Contract signing has a separate history. Shared coverage is still
being expanded, so absence from Activity does not mean no changes occurred.

Activity follows its resource's retention and is not an immutable ledger.
Historical events are labeled **From existing records**; unknown past edits
cannot be reconstructed. See [audit activity](audit-activity.md) for the model,
producer and reader requirements, and the coverage review skill.

## Forms and templates

Authenticated users curate the organization's form templates at `/forms` and
review the organization's forms there; forms are not started from `/forms`.
Every form belongs to a project: `forms.project_id` is a required foreign key
to `projects`, and a form starts from a project's **Forms** tab (see
[Forms on this device](#forms-on-this-device)), or through
`POST /api/forms/templates/:id/runs` with a `projectId` the template is turned
on for, which is how API keys and the MCP `start_form` tool start one.
Form lists and pages name each form's project, marking a deleted one.
Each template on `/forms` has a menu (its menu button, or right-click) with
**Assign projects** and **Customize** (**Edit** for the organization's own
templates). Each template's page on `/forms` has a **Projects** tab listing the
organization's projects with whether the template is on for each; owners and
admins turn a published template on or off per project there, as each
project's **Project setup** does (`GET /api/projects/templates/:templateId`).
Migration `0091_require_audit_projects.sql` makes the column required and
removes the forms that had no project, with their issues and history. Forms
record pass/fail/N/A or text responses and raise issues with priorities and
optional organization-member assignees. Form issues can include a description,
be reassigned, and have up to ten JPEG, PNG, GIF, or WebP images attached.
Image metadata is organization-scoped in D1 and the private image bytes are
stored under organization and issue prefixes in R2. The Cloudflare Images
binding validates image structure, type, and dimensions and normalizes uploads
to a single non-animated frame before anything is written to storage.
Each form snapshots its template so later template edits do not rewrite
history. Each template list shows how many forms were started from each
template, from any of its versions, not counting discarded forms: the active
organization's templates on the Forms page, and every organization's in
**Global templates**.
Organization templates start as drafts. Organization owners and admins publish
and unpublish them from the template's editor; publication saves a new version
like any other save, and later saves keep the template's status. Only published
templates can be turned on for [projects](#projects); drafts and unpublished
templates stay usable within the organization.
Root admins manage global templates in **Global templates**. New templates are
private drafts until published. Published templates can be unpublished and
published again; unpublishing hides them from organizations and prevents new
forms and copies, while preserving versions and existing forms. Drafts and
unpublished templates can be discarded; published templates must be
unpublished first. Discarded templates leave the admin list for its
**Discarded templates** section, which shows who discarded each one and when it
will be deleted. Restoring a discarded template saves a new version with the
status it had before, a draft or an unpublished template; a restore never
publishes it. The **Purge discarded global templates** job
(`purgeDiscardedFormTemplates`) permanently deletes up to 100 templates
discarded at least 30 days ago per run, with their versions and history, as
part of hourly production maintenance or from **Root Admin → Jobs**. Forms
started from a purged template keep their own copy of it, and projects it was
turned on for lose it; each such project's activity shows the removal by
Balebase maintenance. The deletion rechecks eligibility, so a restore committed
first keeps the template. Discards and restores appear in the template's
Activity as their own events. Until the purge, **History** on a discarded
template shows its Activity, so root admins can see who made and published it
before restoring it, and its versions stay readable through
`/api/admin/form-templates/:id/versions`.
Apply migration `0079_restore_discarded_audit_forms.sql`, which names those
events, before deploying. Its job run keeps the number of templates purged.
Publishing and unpublishing a template, organization or global, appear in its
Activity as their own events; a save that keeps the status is an ordinary saved
version. Organizations see a global template's publications but not its
unpublications, which name unpublished versions.
Publication changes save a new version, including the editor's current changes,
and reject stale versions just like other template saves. Organizations can only
read published versions and their activity; draft and unpublished history stays
private to root admins.
Apply migration `0058_publish_legacy_global_audits.sql` before deploying these
controls. Earlier global versions were shared regardless of their stored draft
status; the migration marks them published to preserve their existing availability.
The workspace **Activity** page and each form and template's Activity section
show who created templates, started forms, changed answers, completed or
reopened forms, raised or reassigned issues, resolved or reopened issues, and
attached or removed images. Answer history includes the previous and new
values; each question also shows its last saved editor. Unsaved answers are
labeled, and concurrent edits require reloading before overwriting another
person's saved work.

Record pages put each part of the record on its own tab, with **Activity**
last: a project's **Members**, **Forms**, and **Activity**; a library
folder's **Files**, **Emails**, and **Activity**; a form's **Questions**,
**Issues**, and **Activity**. Equipment, businesses, issues, contract and form
templates, finance connections, accounts, and transactions, inbox messages,
requests, members, and root admin organizations and jobs follow the same
pattern. Switching tabs keeps unsaved edits on the others.

`/api/forms/templates/:id/activity` and `/api/forms/runs/:id/activity`
provide resource histories. Shared global template activity is visible through
its template history.
Saving a form requires `expectedRevision` from its latest detail response;
stale revisions return 409, and missing or invalid revisions return 400.
Migration `0049_create_activity_events.sql` imports known creators and template
versions as historical records. Earlier answer edits and completion actors
were not stored and cannot be reconstructed.

Customizing a global template creates a new organization-scoped template
instead of changing the shared template or its version history. The copy
records the global template and the published version the editor started from
(`sourceVersion`, which may be older than the current one), and its Activity
names them; a client that names no version records only the template, named as
currently published. A draft or unpublished source version returns 404, and a
global template changed since it was read returns 409. Apply migration
`0080_record_form_publication_and_copies.sql`, which adds that source and the
publication events, before deploying. Platform administrators
use a separate management action when they intentionally publish a new global
version.

Migration `0107_rename_audits_to_forms.sql` renamed the feature from audits to
forms: its tables, the stored type, action, and job names in activity history
and job runs, and the template library's actor. Each one carries its rows over
rather than recreating them, so nothing stored before it is lost.

The global NFPA 70E readiness template is a shared starting point based on
broad electrical-safety themes. It is not an official checklist,
certification, or substitute for the current standard, an employer's required
risk assessment, or qualified professional judgment. Consult the
[NFPA 70E publication](https://link.nfpa.org/all-publications/70E/2024) and
[OSHA electrical safety requirements](https://www.osha.gov/laws-regs/regulations/standardnumber/1910/1910.333)
when adapting it to a workplace.

The global U.S. residential construction baseline adds a jurisdiction-portable
starting point for detached one- and two-family dwellings and townhouses. Its
253 controls retain source, applicability, trade, phase, hazard, evidence, and
risk metadata before being compiled into the current template format. It is a
baseline rather than a code-compliance certification; see the
[residential template library](residential-template-library.md) for its source,
licensing, validation, and jurisdiction-overlay rules.

## Forms on this device

Project forms are device-first. The device keeps the signed-in member's
projects, the published templates turned on for them, and the organization's people
(for issue assignees), and forms start on the device whether or not it is
online. There is no separate offline page: the Projects page shows a status
line for this device's work, and each project's **Forms** tab lists its
templates with **Start form** and, under **On this device**, the forms started
here for that project: drafts, in progress (progress waiting to sync, synced,
or changed since the last sync), completed and waiting to sync, not synced
(with the reason), or synced (opening the server form).

The device syncs its projects after each sign-in, when the app regains focus or
the device reconnects, and every minute while online. `GET /api/offline/sync`
returns the whole set with a cursor, or `changed: false` when the device's
cursor is current. The cursor is a pair of counters, one for the organization
and one for global templates, in `offline_sync_revisions` (migration
`0090_device_first_projects.sql`); triggers advance them in the same transaction
as any change to a project, its members or templates, a template's versions, the
organization's membership, or a member's name. Counters rather than timestamps
mean clock skew or two writes in one millisecond cannot hide a change, and a
removal (a template unbound or unpublished, the person leaving the project or the
organization) changes the cursor without leaving a row to read. The set and
its counters are read in one batch, so the cursor names the state the set came
from. The device stores the set and its cursor in one IndexedDB transaction,
and only over the cursor it read from, so a newer sync from another tab wins.
Signing out or switching accounts during a sync stops it before it unlocks the
device or stores anything. The web shell must finish downloading before the
device is ready; native apps already bundle it.

Connectivity comes from the OS on native apps (`@capacitor/network`, counting
any active transport as online, because Android reports unvalidated networks as
disconnected) and from the browser elsewhere. A request that fails while the
device is online means the API is unreachable, and sync keeps retrying.

A form started on the device keeps the template version it started from, so a
template unpublished, edited, discarded, or turned off for the project after
download does not strand it: the API accepts a form against any template
version that was published until the template is purged. Answers save to the
device as they are entered, each with the UTC time it was given, and drafts
survive reopening the app. A draft stays on the device until its progress is saved,
an issue is raised on it, or it is completed.

**Save progress** shares a draft: it puts the form on the server as an
in-progress form the organization can see. From then on its answers sync
both ways while the device is online. Answers given on the device go out on
the next sync, together, and the device reads the server's copy on every
sync of its projects and with each confirmed write, so answers given online
or on another device show here. Answering continues on the device
throughout, offline or not, and **Open synced form** opens the server's
copy. **Complete form** validates required answers, seals the form, and
syncs its completion, putting it on the server first if it is not there
yet; a form completed elsewhere is sealed on the device once nothing from
it is still on its way, and an answer the device was still saving when it was
sealed is sent anyway, so the server records it as discarded rather than the
device dropping it. The device keeps reading completed forms too, so one
reopened online opens on the device again once no completion from the device
is still on its way. Raise issues from a form's items, at any point:
saving an issue shares a draft with the server, so the issue syncs onto it
without waiting for completion. Each issue supports up to ten JPEG, PNG, GIF,
or WebP photos of at most 10 MB, the same limits as online. A non-empty photo
whose type the device cannot tell is kept, and the API checks its format when
it syncs. Saving an issue stores its details, photos, and queued operations
together.

Answers merge last writer wins, per item, by the time each was given: the
device's UTC clock for answers given on a device, the server's for answers
saved online (`forms.answer_meta`, migration
`0099_record_answer_times.sql`). Each stored answer also keeps the version of
the write that set it: the operation ID for a device's write, a fresh ID for
each online save. Each answer a device sends names the version of the server
answer shown when it was given, captured at that moment, so two answers given
in the same millisecond still tell apart. When the server's answer is still
that one, the device's answer replaces it as an ordinary change. When someone
else answered the item in between, the two collide: the later answer stays
(the server's on a tie), and a `form.answer_conflict_resolved` event records
both answers with who gave each and when. Agreeing answers never collide, but
the answer keeps the later time, so the outcome does not depend on the order
answers arrive in. A cleared answer keeps its time, version, and who cleared
it, so it collides the same way and an older answer cannot bring it back
unnoticed. A completed form keeps its answers, so each differing answer a
device sends after completion is recorded as discarded. The device shows the
kept answer and notes under the item that the server did not keep its own;
answering the item again clears the note. Answer history is dated by the
time each answer was given. Since device clocks are trusted, a device whose
clock runs ahead wins collisions it should lose.

Each sync of a form is an operation in `POST /api/offline/operations`:
`formStart` creates the form in progress with its answers so far, and
`formSave` merges the answers given since the device's last write,
completing the form when it carries the device-reported start and
completion times and every required item is still answered after the merge.
When a required answer was cleared elsewhere, the answers save, the form
stays in progress, and the device opens it again for that answer; it does
the same when the newest copy it holds shows the form reopened. Both
operations answer with the server's copy, which
`GET /api/offline/forms/:formId` also serves. A merge commits with its
history and receipt only over the revision it read; a write landing in
between makes it merge again over the newer copy, and after three tries the
device retries later. A discarded form refuses saves; the device keeps its
answers and shows the reason. A write whose receipt outlived its form
replays without a copy; the device keeps that write unsynced, with its
answers, and says the form is no longer on the server.

Queued work is sent while the app is open and online: right away, on focus, on
reconnecting, and on a 30-second timer. It creates the form first, recorded
against its project (`forms.project_id`; a project deleted since still takes
it, and one outside the organization is refused), then its saves in order,
and its issues, then each issue's photos. **Retry sync** on the status line
restarts held-back work; temporary failures back off to five minutes. Repeated
requests carry the same IDs; the server commits a receipt with each mutation,
including image activation, so a lost response does not duplicate records or
activity. The server stamps its own times on forms, so form lists and their
cursors stay in server order; form history separately records the
device-reported start and completion times.

Device data belongs to the original account, organization, and API
environment. Sign-out or account and organization switching locks the local view
without deleting pending work; signing back in to that account and organization
unlocks it. When the session cannot be confirmed (opening the app without a
connection), or Projects cannot load from the API, Projects shows the device's
copy: the project list, each project's templates and device forms, and open
forms; other pages need a connection. A page already open when coverage drops
stays as it is, so nothing typed into it is lost. Session expiry
keeps the local editor open, including unsaved issue details and selected
photos. The API rechecks authentication, organization access, and assignees
before accepting writes; an expired session or rejected operation keeps local
data and stops its dependents.

Forms started for a project the device no longer lists (deleted, or one the
person left) stay under **Other forms on this device** on the Projects page,
where they can still be finished and synced.

Device-first projects are a deliberate clean break, made while the product is
pre-release: each new version of the device store starts empty, the earlier
offline template download is gone, and the API accepts only forms that name
their project. There are no compatibility paths for older clients.

Existing server forms, template editing, transaction issues, and edits to
queued issues require connectivity. Open a synced record to make further
changes.
Sync does not run while the app is closed. Local copies use the browser or
WebView's IndexedDB storage, including photo bytes, and remain on the device
after sync. Browser storage can be evicted; persistent storage is requested
where available. Clearing site data or uninstalling the app removes local
copies, including unsynced work.

## Issues and transaction activity

The sidebar's **Issues** page (`/issues`) brings form issues, transaction issues,
and standalone workspace issues into one list. Filter by status or source and
search titles. Issues have a title, description, priority, assignee, open/resolved
status, and their own activity history. Updates require `expectedRevision` and
reject stale saves. **Raise issue** on a transaction attaches its source; the
issue links back to that exact transaction regardless of the overview's filters.
Transaction detail pages show related issues and annotation activity, plus a
**Source data** list of the stored Plaid fields: the raw description, category
codes, payment channel, institution and account, and Plaid transaction IDs.

The shared `issues` table uses `target_type` and `target_id`,
with an optional form item ID. Existing form issue IDs, images, and activity
are preserved; form image management remains in the source form. Unavailable
sources hide their issues from the list and make details read only. Purging a
source removes its issues, and form image cleanup still queues stored files.
The `/api/issues` routes and matching MCP tools support listing, creating,
editing, assigning, resolving, reopening, and reading issue history.

Annotation changes appear in workspace Activity and transaction history with
before/after notes, labels, and review status. Expense category changes are
separate events that name who set, changed, or cleared the category, with the
category names as they were then. Deleting a category records the removal on
each of its transactions, attributed to the person who deleted it. Unchanged
saves create no events, and edits or categories from before migrations
`0063_record_finance_annotations.sql` and
`0064_record_finance_categorization.sql` cannot be reconstructed. Finance
capability checks apply to transaction issues and annotation activity,
including the shared feeds and API-key access.

## Finance and Plaid

The organization-scoped Finance page at `/finance` uses
[Plaid Link](https://plaid.com/docs/link/) to connect financial institutions
and [Transactions Sync](https://plaid.com/docs/api/products/transactions/) to
import up to 24 months of account and transaction history. **Sync now** queues a
server-side job. Once accepted, it continues when the user navigates away or
closes the app. Returning to Finance shows its saved status; open pages refresh
while it runs. Repeated clicks share the current job.

**Daily sync** is an opt-in setting on each connection and its account pages.
It applies to every account linked through that connection and starts disabled.
The scheduler queues one run per UTC calendar day, starting within five minutes
of enabling it or the start of a new day (subject to queue availability). It
imports updates already available from Plaid; it does not force the bank to
refresh or call Plaid's separately billed Transactions Refresh endpoint.
Disabling daily sync affects future runs; an accepted run finishes. Transient
failures retry automatically, and exhausted retries or bank login errors appear
on the connection. Manual sync can start a fresh attempt after failure.

Sync jobs retain their source, requesting user, timestamps, outcome, and counts.
Daily runs identify their source without inventing a human actor. The shared
Activity feed records connecting a bank, manual sync requests, daily-sync
setting changes with before/after values, login repairs through **Update
login**, disconnects, and deleting a connection's imported data, with user and
API-key attribution in the same transaction as the mutation. Each connection's
page shows its own history (`GET /api/finance/connections/:id/activity`, MCP
`list_finance_connection_activity`), including after it is disconnected.
**Bank connections** activity requires Finance access. This activity remains
until the connection's data or organization is purged; deleting the data keeps
one event recording who deleted it and the number of accounts, transactions,
annotations, issues (and how many were open), and email links removed; the
issues and links go with their transactions. Apply migration
`0081_record_finance_data_deletion.sql` before deploying the Worker that
records it. Plaid's changes are recorded too, by Plaid: a status change, such
as a login error, retries running out, or a recovery
(`finance.connection_status_changed`, with the error code but not Plaid's
message), transactions Plaid withdraws (`finance.transactions_removed`), and
the accounts and transactions a new connection takes over from a disconnected
one (`finance.records_carried_over`). A failure that leaves the connection in
the same state records nothing new. Completed sync runs and
operational logs are retained for 30 days; operators can inspect them in the
Jobs page or D1. Finance-authorized members can read the latest job on the
connection page.

Each institution's sync, disconnect, and delete actions live at
`/finance/connections`; the overview only warns when a connection stops syncing.
Selecting an institution opens `/finance/connections/<id>`, which shows its
status, Plaid's last error code and message, who connected it and when, the last
sync and disconnect times, the imported transaction count and date range, and
its accounts. Its source data lists the Plaid institution, Item, and account IDs
with copy buttons for Plaid support, as a transaction's source data does for its
Plaid transaction IDs. Selecting an account there opens
`/finance/accounts/<id>`, addressed by the account's Balebase ID, with its
balances, its connection's status, its imported history, its ten newest
transactions (each opening the transaction's page), and its Plaid account and
Item IDs. Users can add organization-scoped notes, labels, and a reviewed flag
to imported transactions. Each transaction row's menu (its menu button, a
right-click, or the menu key) offers **Annotate** (or **Edit note**), **Raise
issue**, and **Show only** with its name, such as **Show only “Shell”**, which
opens every transaction shown under that name (the merchant's name, else the
bank's description) as [the payee's page](#finance-addresses). Selecting an
account tile adds it to the selection, and selecting it again removes it, so
several accounts can be shown together. No selection shows all accounts. The
transaction toolbar combines account selection with the current calendar year,
previous calendar year, or all time, and an uncategorized-expense filter. That
filter follows the Reports rules: posted outflows without an expense category,
excluding transfers and loan or card payments, and it has the bookmarkable path
`/finance/expenses/category/uncategorized`. Filters search all imported history.
Scrolling near the end shows the next 250 matches, keeping earlier rows and
annotation forms visible. **Load more transactions** also shows them by hand;
each list shows as many as it last did.

**Search transactions** matches a literal substring of the payee or original
bank description, ignoring case. It combines with the other filters in both
views, including when the matching transaction is beyond the visible rows. Both
views offer **Payee: A to Z** and **Payee: Z to A** ordering; the transaction
list defaults to **Newest first**. Search and sorting run locally over the whole
cached result before paging. Changing either clears bulk selection. **Clear
filters** also clears search, but keeps the view and its sort.

**Money in** and **Money out**, above the list at the right, total every
transaction the selected filters match, including rows not yet shown. They
stay the same when switching between transactions and payees. Incoming and
outgoing amounts are shown separately as positive amounts, grouped by currency
(unknown currencies are labelled, never combined with a known currency).
Pending transactions and transfers count when they match the filters; these
are transaction totals, not the posted-spending totals in Reports. Empty
results show zero without a currency; totals stay hidden until transactions
have loaded.

**By payee**, beside **Transactions** in the toolbar, groups every transaction
the filters match (not only the rows shown) by the same name **Show only** uses.
Each payee shows its count, latest date, pending count, and total (or "Several
currencies"), most transactions first by default, so the uncategorized filter
and **By payee** together count each payee's uncategorized expenses. Selecting
anywhere on a payee's row opens the payee's page, which lists its transactions
under the same search and filters; **All transactions**, or Back, returns to the
payees as they were left. Once the organization has a category, a payee's menu
(its menu button or a right-click) opens a form in the row, without leaving the
view: **Categorize N transactions** gives every transaction the filters match
under that name one category (or **Uncategorized**) as soon as it is picked, as
the bulk toolbar does, unless the person's account settings ask to confirm it;
and **Create rule** adds the payee's categorization rule, optionally filling its
existing uncategorized transactions.

**By payee** also offers **Total: low to high** and **Total: high to low**.
These order the displayed net totals: spending is negative and refunds are
positive. Totals use every matching transaction, not just the visible rows.
Mixed-currency payees have no numeric total and stay last in either direction;
other totals are compared numerically without currency conversion.

### Finance addresses

The address says what Finance lists, so Back, a reload, and a bookmark all show
the same list. The path names the page and its category; the query narrows it,
leaving out anything at its default:

| Parameter              | Says                                                |
| ---------------------- | --------------------------------------------------- |
| `account` (repeatable) | the accounts listed; every account without it       |
| `year`                 | a year, or `all`; the Account choice without it     |
| `view`                 | `list` or `payees`; the Account choice without it   |
| `payee`                | one payee, whose transactions are then a page       |
| `q`, `sort`            | the search text and order                           |
| `period`, `from`, `to` | Reports' dates; the last two for `custom` only      |

Filters replace the address in place, and opening a payee adds an entry. The
tabs carry the year and accounts from one page to the next, and a category in
Reports opens for the same period. `financeAddress.ts` reads and writes these.

Back from a transaction, account, or connection page returns to Finance as it
was left ([Moving between pages](#moving-between-pages)): the same view, search,
sorts, filters, rows shown, and scroll position. A hidden Finance is dropped once
the saved transactions are cleared (access ended or a sign-out, in any tab), so
Back then opens it afresh.

The overview keeps every one of the organization's transactions on the device
(IndexedDB, per person and organization) and catches up on each visit, after a
bank sync finishes, and after categorizing. It downloads only what changed since
its last visit, from `GET /api/finance/transactions/changes`, so filters and
paging run on the device. Later visits show the saved copy at once while it
catches up. The first visit downloads everything and shows how many transactions
it has saved so far. When Balebase stops responding while someone is signed in,
the overview shows the saved copy with when it was last updated; edits still
need the server. Opening the app without a connection does not reach it: sign-in
and access checks come first. Signing out removes the person's saved
transactions, and losing Finance access to an organization, or leaving it,
removes that organization's, ending any download still running in another tab.
Other Finance pages catch a saved copy up too, so deleting a bank's data from
Connections removes its transactions from the device.

The change feed has one cursor per organization: a counter that every change
to what a transaction shows advances in the same database write (Plaid's
added, modified, and removed transactions; notes, labels, review state, and
expense categories; account renames; linked emails being linked, archived, or
deleted; and data deletion). It is never a timestamp, so a slow write cannot
commit behind a device's cursor. Interrupted work needs no special handling.
A Plaid sync that fails partway, resumes from its saved Plaid cursor, or
restarts after a mutation during pagination writes its rows again, and each
write takes a new revision that devices read again. A device that loses its
connection mid-download keeps every page it saved, each with its cursor, and
continues from the last one.

Each organization keeps its own list of expense categories at
`/finance/categories` (with a one-click common set), and each transaction can
have at most one category, chosen inline in the transaction list. Once the
organization has categories, a toolbar above the list categorizes several
transactions at once: check rows (Shift-click checks a range), or the toolbar's
checkbox for every shown row, then pick a category or **Uncategorized**. The
toolbar's checkbox clears a partial selection, and changing filters starts a
new one. Each changed transaction records its own category event; rows already
in the category are left alone.

Category changes show at once and save in the background, so the list stays
usable: one request at a time, in the order chosen, sending only a row's latest
choice and the rows waiting for one category together (up to 250). Finance
reads its data again once they have all saved. Leaving Finance does not
interrupt them. While any are unsaved, closing the tab warns; signing out,
adding or switching account, and switching, joining, or leaving an organization
wait up to five seconds and then ask. A failed request puts back only its own
rows, and a message on Finance's pages, kept until someone returns to them,
names the rows with **Retry**. Report totals, and adding or applying a rule,
wait for every change to save, and a transaction's page for its own.

Each category has a slug derived from its name and unique within the
organization; renaming a category changes its slug, and `uncategorized` is
reserved. Selecting a category's row, or **Show transactions** in its menu (the
row's menu button or a right-click, which also offers **Rename** and
**Delete**), opens `/finance/expenses/category/<slug>`, the overview filtered
to that category's transactions in the chosen period. Categories has the
overview's period choice (**All time**, **Current year**, **Previous year**, by
transaction date), shared with the overview, and each row counts the category's
transactions in that period and sums their amounts as rows show them (spending
negative, refunds offsetting it, pending included), one amount per currency.
**Hide categories with no transactions** leaves out categories with none in the
period and says how many it hides; the choice is kept on the device. Deleting a
category leaves all of its transactions uncategorized, whatever the period.
Creating, renaming (with the old and new name and slug), deleting (with how
many transactions it leaves uncategorized), and adding the common set (naming
the categories added) appear in Activity under **Expense categories**, which
requires Finance access. `/finance/reports` totals expenses by category over a
period: posted outflows count as spending, refunds assigned to a category
reduce it, and unassigned transfers and loan or card payments are reported
separately so money moved between the organization's own accounts is not
double-counted. Totals are grouped by currency. Earlier free-text category
overrides were converted into categories by migration `0034`.

Selecting a category in Reports opens `/finance/reports/category/<slug>` (or
`/finance/reports/category/uncategorized`), which lists the transactions its
total counts in the chosen period: posted ones only, with refunds, in every
currency. The period choice stays above the list and carries over in both
directions; the address keeps it, and without one both start on **This month**.
The list has the overview's search, sorting, **By payee** view, row menus, and
category controls, without its account, year, and category filters. It reads the
transactions saved on the device, so a first visit downloads them as the
overview's does. **All categories** returns to the totals, which are worked out
again so changed categories count.

The API lists the same transactions: `GET /api/finance` (MCP
`get_finance_overview`) takes the report's inclusive `from` and `to` dates and
`posted=true`, which leaves out pending transactions, with `category=<slug>` or
`uncategorized=true`. These combine with its other filters.

Categorization rules, on Finance's **Rules** tab at `/finance/rules`,
give matching transactions an expense category. A rule names payee text, a
**Match type** (**Exact match**, **Starts with**, or **Contains**), and a
category. It compares the name transactions show (the merchant's name, else
the bank's description). All three modes are case-sensitive and literal:
spaces matter, and `%` and `_` are not wildcards. Existing rules and new
forms default to **Exact match**. Each organization keeps at most one rule
for the same payee text, regardless of match type. A transaction row's menu
offers **Create rule** once the organization has a category, opening the
Rules tab with its name filled in; the by-payee form also offers the match
type. Rules fill only
transactions without a category and never change one someone chose. When a
Plaid sync imports a new transaction, matching rules are ranked by **Exact
match**, then **Starts with**, then **Contains**. Within a mode, longer
patterns win, then the oldest rule, then its ID. Only the winning rule gives
the transaction its category, recorded as Balebase's (**Balebase rules**)
with the rule and match type named. Creating a rule can also fill existing
uncategorized transactions matching that rule, and **Categorize** in its menu
does so later regardless of other rules' precedence; those are
recorded as the person's, each transaction with its own category event. A
rule's menu (its menu button or a right-click) also offers **Edit**, which
changes its payee text, match type, or category in place
(`PATCH /api/finance/categorization-rules/:id`). Editing categorizes nothing:
transactions it already filled keep their category, and the row then counts
the newly matching uncategorized transactions for **Categorize**. Creating,
editing (with the previous text, match type, and category), applying (with how
many it filled), and deleting rules appear under **Expense categories** in
Activity. Creating or editing a rule through the API requires `matchType`.
Deleting a category deletes its rules, each recorded; transactions a rule
categorized keep their category when the rule goes. An organization keeps up
to 500 rules. Each rule names the person who created it (migration `0095`
took earlier rules' creators from their creation events), shown on its row.
A transaction's own Activity shows a rule's categorization, whether an import
or a person applying the rule made it, with its payee text and match type.

When a connection stops syncing with an error, such as Plaid's
`ITEM_LOGIN_REQUIRED` after a bank password or MFA change, **Update login** on
the Connections tab opens Plaid Link in update mode for that same Item. No
products are requested and no public token is exchanged: the stored access
token and sync cursor are kept, and the sync that follows resumes where the
last successful one stopped, so imported records, categories, and annotations
are untouched. When Link reports success, the app reports the repair, which
records `finance.connection_repaired` on the connection with who reported it
and its status and error code when Link opened, then starts the sync. Plaid
tells only the browser, so this is the app's report: it must name, by its link
token, an update session the same person opened for that connection in the last
four hours, and each session is accepted once (`finance_login_repair_sessions`
keeps the token's hash and that state). A report the API cannot take yet stays
in the browser and is retried on later visits until its session would expire.
An abandoned Link session records nothing. Prefer it
over disconnecting and reconnecting, which creates a new Item and relies on
matching to carry history over.

Before retrying, anyone with finance access can check for a wider outage under
**Bank status** on the connection's page (`/finance/connections/<id>`). It
checks by itself when the connection is in error and otherwise on **Check for
outages**. The API (`GET /api/finance/connections/:id/institution-health`, MCP
tool `get_finance_institution_health`) asks Plaid's read-only
`/institutions/get_by_id` for the stored institution ID with the application's
credentials; no access token is decrypted. Logins (including **Update login**
repairs) and transaction updates are shown separately as Plaid reports them,
missing fields as unknown, and one answer per institution is reused for five
minutes in each Worker isolate. During a login outage the page advises waiting
rather than retrying; when logins are healthy it points to **Update login**.

Disconnecting is available after an accepted sync finishes. It disables daily sync,
calls Plaid's `/item/remove`, erases the stored
access token, and retains the imported history and annotations. A later Link
connection reconciles unambiguous matching accounts and transactions onto the
same internal records so annotations survive changed Plaid IDs. Deleting the
local history is a separate, permanent action that is only available after the
institution has been disconnected.

Plaid access tokens are encrypted with AES-GCM before being stored in D1. Add
these values to the ignored `.secrets/prod/app.env` before a production
deployment:

```sh
export PLAID_CLIENT_ID=your-client-id
export PLAID_SECRET=your-production-secret
export PLAID_TOKEN_ENCRYPTION_KEY=your-base64-32-byte-key
```

Generate the encryption key once with `openssl rand -base64 32`, store the
result, and do not replace it casually: existing connections require the same
key to decrypt their Plaid access tokens. The deployment script uploads all
three values as encrypted Worker secrets.

The production Worker uses Plaid Production; staging and local development use
Plaid Sandbox. Local development keeps the production tier's encryption key but
takes the Sandbox `PLAID_CLIENT_ID` and `PLAID_SECRET` from
`.secrets/staging/app.env`. Sandbox and Production access tokens are not
interchangeable, so disconnect connections before changing a Worker's
`PLAID_ENV`. Production Link requires a Data Transparency Messaging use case in
the Plaid Dashboard, and `https://app.balebase.com/finance` must be an allowed
redirect URI for OAuth institutions.

## Employee forms and screening

Organization managers assign forms and credit checks while inviting a member or
later from Organization → People; managers who also have Background checks
access assign background checks there too. Anyone in a group with Background
checks access, such as HR, assigns them from **Records → Background checks**.
Each requirement has a due date. People complete their own requests in My
documents (`/me`), a page for the signed-in person in the active organization.
It sorts their requests into To do, With the organization, and Done, flags
overdue ones, and is where they upload forms, start their background check, and
download what they sent. Organization → People is for managers: a member's own
People page links to My documents instead of listing their requests. Members
upload PDF, JPEG, or PNG forms (up to 10 MB) to private R2 storage; managers
review and complete them. Only the member and organization managers can download
a submitted form. Background check results are visible only to those with
Background checks access, and credit check results only to owners and admins;
neither shows in the person's own My documents. Deleted or replaced form files
are queued for R2 cleanup.

A manager's list labels each Checkr background check by stage: Not requested,
Waiting for details (requested, waiting on the person), Submitting to Checkr,
Report in progress, Report canceled, or Complete. Forms and checks tracked by
hand keep their plain status.

**Records → Background checks** (`/background-checks`) is the background check
page, shown in the sidebar only to members of a group with Background checks
access. It lists every background check with the person, due date, and stage,
and **Request a check** adds one for a member (or, for owners and admins, a
pending invitee) with a due date, then opens it. Only owners and admins see
pending invitations or request a check of an invitee; once it exists, everyone
with Background checks access handles it, including its Checkr request, and sees
the invited address. Each check's page (`/background-checks/<request>`) is the
request page described below, with the Checkr request, refresh, result, and
history. Without that access the path explains that Background checks group
membership is required.

Each request's title opens its own page. In
My documents (`/me/requests/<request>`) it shows the person what was asked,
its status, due date, and work location, what happens next, and their
controls (start the background check, upload, download). The handler's page
(`/organization/requests/<request>` for forms and credit checks,
`/background-checks/<request>` for background checks) adds who it's for, the
Checkr stage,
report status and result, a next step for the current stage, the same
controls as the People list, and the request's own history. When Checkr
isn't configured, both pages say so: the manager runs the check outside
Balebase and sets its status by hand, and the person sees that there is
nothing for them to do.

Background checks use Checkr's self-hosted flow. A member with Background
checks access requests a check
with the person's US work state and optional city, and Balebase emails the
person a link to their screening form in My documents
(`/me/screening/<request>`); the link switches to that organization if another
one is active, and links from emails sent before My documents still open the
form. Only the person,
signed in themselves, can open or submit the form: not an API key, and not an
admin impersonating them. The form
shows A Summary of Your Rights Under the Fair Credit Reporting Act, the
standalone background check disclosure, any notices for the work state and the
state where the person lives, and the authorization. The person enters their
legal name, date of birth, Social Security number, ZIP code, and, when the
package includes a driving record search, their driver's license, then types
their name to sign. Balebase then creates the Checkr candidate with those
details, uploads the signed authorization PDF as the candidate's consent
document, and orders the report. It sends the Social Security number, birth
date, and license number only to Checkr and never stores them; an unfinished
attempt keeps only an HMAC fingerprint of its details, under the Worker's
secret, to recognize corrections on retry. Balebase keeps each signed
authorization (the disclosures shown, the signature, time, IP address, and
device) as a private PDF in R2 that the person and managers can download. A
submission carries a fingerprint of the exact disclosures its form showed,
including the organization name, and the request it answered; the API rejects
it if either has since changed, and orders nothing once the person leaves the
organization.
The disclosure wording in
`packages/api/src/employeeForms/screeningDisclosures.ts` is a draft that
counsel and Checkr must review before production use; Checkr also reviews
the flow before credentialing a production account. Checkr does not support
credit screenings in this flow, so managers track credit checks manually.

Checkr webhooks update a screening when its report changes. An hourly Worker
task refreshes up to 24 screenings that are unfinished or whose webhook refresh
failed, least recently checked first, in case a webhook was missed. Managers can
also use **Refresh check** to retrieve the current report status at any time. A
completed report is marked complete in the app; a `consider` result still needs
the manager's review in Checkr. A canceled report lets the manager request the
check again. Each submission carries Checkr idempotency keys, so if its response
is lost the person submits again: the retry replays the same requests, or adopts
the report the candidate already has, linked to the authorization that ordered
it, instead of ordering a second one. Corrected details start a new candidate,
after a ten-minute wait if a lost report request might still reach Checkr. When
Checkr rejects the details, the form shows Checkr's reason and the person
corrects them and submits a new attempt. The deployment migration stops if a
hosted Checkr invitation could still produce a report; finish or cancel it in
Checkr first.

Screening request and completion emails carry Balebase branding, the requesting
organization's name, and a link to My documents. A screening link opens the
form while details are needed and its status after submission, with the signed
authorization available to download. Completed reports say the organization
will review the report; completion does not imply a hiring decision. Suspended,
disputed, and canceled reports explain the next step without showing the
manager's assessment to the person.

Newly completed reports queue one completion email per request and report.
Delivery checks that the original person still belongs to the active
organization and the same report remains complete, with no newer webhook
waiting to be reconciled. Concurrent deliveries claim the email before sending;
failed sends retry with delays starting at five minutes and doubling up to one
day, through the Checkr maintenance job, which runs on its schedule (hourly
by default) or when an admin runs it.
Retries stop after ten attempts or seven days. Maintenance reports delivery
failures and abandoned messages separately from report refreshes; a mail
failure does not mark otherwise successful report maintenance as failed.
A lost email-provider response can still produce a duplicate on retry. Existing
completed reports are not emailed on deployment. Checkr continues to deliver
its own report copies, requests for information, and other notices; the
Balebase email does not replace those workflows. See
[Checkr communications setup](operations.md#checkr-communications).

Set these optional values in `.secrets/prod/app.env` for production deployment
or `.secrets/staging/app.env` for staging and local development:

```sh
CHECKR_API_KEY=your-checkr-secret-key
CHECKR_BACKGROUND_PACKAGE=your-background-package-slug
```

The local and staging Workers use Checkr staging; the production Worker uses
Checkr production. Checkr must credential the account and provision a staging
account. Obtain the background package slug from the matching Checkr account.
The deployment scripts upload both values as Worker secrets when present.
Without a configured package and key, managers can still track a check
manually.

Register the API's webhook URL with each Checkr account, either under
**Developer Settings** in the Checkr Dashboard or with `POST /v1/webhooks`:

| Checkr account | Webhook URL |
| --- | --- |
| Staging | `https://api-staging.balebase.com/api/checkr/webhook` |
| Production | `https://api.balebase.com/api/checkr/webhook` |

Checkr signs each delivery with the account's API key, so the Worker's
`CHECKR_API_KEY` must belong to the account that sends the webhook. The endpoint
rejects unsigned or mis-signed requests and acknowledges valid ones before
refreshing the matching screening. Checkr staging completes reports only for
the mocked candidates in the data document Checkr provides with the staging
account; any other candidate's report stays `pending` indefinitely. While the
Worker uses Checkr staging, the screening form shows those candidates, with
the result each produces, in a **Test candidates** panel like Stripe's test
cards: **Fill** enters a candidate's details exactly and varies only the phone
number. The candidates are in
`packages/api/src/employeeForms/checkrTestCandidates.ts`, and production
never returns them.

## Billing and plans

Every organization starts on the cardless Free plan with one usable member
seat, up to five organization form templates, and 30 days of form history.
An hourly Worker task removes older Free-plan forms and their associated
issue images, and records on the organization's activity how many forms it
removed (`organization.form_runs_purged`, by Balebase maintenance). Balebase
Pro costs $10 per active organization member each month
and includes unlimited form templates and form history. Membership hooks update
the licensed Stripe subscription quantity, and an hourly reconciliation repairs
any quantity drift.

Owners and organization admins can upgrade or manage billing at
`/organization/billing`. Subscription management uses Stripe's hosted Billing
Portal. Starting Pro checkout records a `billing.checkout_started` event naming
the owner or admin, the seat quantity, and the price, visible under **Billing**
in Activity to owners and admins only; the Checkout session and subscription
metadata also carry `started_by_user_id`. Opening the Billing Portal records
`billing.portal_opened` with the opener and the portal session ID (never its
URL); Stripe's portal sessions take no metadata, so changes made there arrive
as Stripe's own changes and are not tied to the opener. Deleting a Pro
organization cancels its subscription first and records
`billing.subscription_canceled` naming the owner or root admin, the
subscription, its previous status, and its seats, even when the deletion then
fails; the deletion event lists the subscriptions it canceled. Apply
migration `0087_record_cancellations_and_repairs.sql` before deploying the
Worker that records it. Every other change Stripe reports to the stored
subscription (status, plan, seats, cancellation at period end, period end,
and a replacement Checkout's cancellation of the previous subscription),
including those made in the Billing Portal, records
`billing.subscription_changed` by Stripe with the values before and after,
and every stored seat quantity change records `billing.seats_changed` with
what asked for it (a membership change or the hourly reconciliation), in the
same transaction. Both are under **Billing**, for owners and admins only.
Checkout uses Stripe's hosted page unless `STRIPE_PUBLISHABLE_KEY` holds a
publishable key from the same Stripe account and mode as the secret key; then
the billing page embeds Stripe's Payment Element, styled with the app's theme
tokens. Add the following values to the ignored `.secrets/prod/app.env` before
local billing work or a production
API deployment:

```sh
export STRIPE_SECRET_KEY=your-live-or-test-secret-key
export STRIPE_WEBHOOK_SECRET=your-endpoint-signing-secret
export STRIPE_PRO_LEGACY_PRICE_IDS=comma-separated-previous-pro-price-ids
export STRIPE_PRO_PRICE_ID=your-matching-live-or-test-price-id
export STRIPE_PORTAL_CONFIGURATION_ID=your-matching-portal-configuration-id
export STRIPE_PUBLISHABLE_KEY=your-matching-publishable-key
```

The current price ID is required for local billing; legacy price IDs, the
Portal configuration, and the publishable key are optional. Add a previous Pro
price ID to the legacy list before rotating the current price so existing
subscriptions keep their entitlements. Local development overrides the
production IDs in Wrangler with these values, so test-mode keys must be paired
with test-mode IDs. The public Stripe webhook URL is
`https://api.balebase.com/api/billing/webhook`. The non-secret Pro price,
optional Billing Portal configuration ID, and optional publishable key belong in
`packages/api/wrangler.jsonc`; the API deployment script uploads the two secret
values as encrypted Worker secrets and requires a live-mode API key for
production.
