# Audit activity

Activity is the shared history of consequential changes across Balebase. The
Forms feature is one producer alongside equipment, projects, issues,
organization membership (roles, invitations, joining, leaving and removal),
organization creation, renames, deletion and restoration, group access,
members' two-factor requirements, API keys (including revocations that a
change to their creator's access makes), transaction annotations and categories,
bank connections (connecting, sync requests and settings, login repairs,
disconnecting, deleting imported data, and Plaid's status changes, removals,
and carry-overs), expense categories, Pro checkout starts, Billing Portal
sessions, subscription cancellations made by deleting an organization,
Stripe's subscription and seat changes, library
files and folders, inbox email moves and links, businesses, contracts and
contract templates, the forms and checks requested of people (including
Checkr's report updates), and maintenance jobs that purge records. The
workspace page is `/activity`; individual records can expose the same events
in their own history. Contract signing also has a separate history (see
[Contracts](#contracts)). Coverage is incremental: an empty shared feed does
not prove no changes occurred.

## Recording a change

For a new mutation, decide which durable history records it. Access changes,
business record changes, deletions and restorations, and consequential provider
updates should be attributable. If a change needs no event, explain the reason
in its PR. Use the existing shared event model when its permissions and
retention fit the resource; document any separate history and its readers.

An event identifies:

- The owning organization, or an explicitly authorized global resource.
- A stable action, such as `equipment.assigned`.
- The root resource and its label at the time of the change.
- The subject that changed, which can differ from the root: an issue or image
  may belong to a form or a transaction.
- The actor and occurrence time. A person (`actor_type = 'user'`) is kept as
  an identity snapshot; API-key requests also retain the key name and REST/MCP
  channel. Work no person did names its source instead (see below).
- Allowlisted details sufficient to understand the change, including old and
  new values when useful. Keep secrets and sensitive document contents out.

Use a database trigger or `activityStatement` in the same transaction as the
mutation. Conditional writes must emit an event only when the intended change
succeeds; stale saves, denied requests, and no-ops must not claim a change.
Use `activityBatch` with the request's API key so trigger and explicit events
receive the same attribution. Audit failures must roll back the related change.
Never fabricate a human identity for work no person did. Events record an
explicit actor type (migration `0086_record_system_activity.sql`):

- `user`: a person; `actor_user_id` and the name and email snapshot are set.
  A CHECK constraint keeps every user event tied to a user.
- `system`: Balebase's own maintenance. `actor_source` is the maintenance job's
  ID (such as `purgeDiscardedFormTemplates`); readers show "Balebase maintenance".
  Migrations that create records for people record them this way too:
  `0108_hr_background_checks.sql` records each HR group it creates as
  `organization.group_created` with `actor_source = 'createHrGroups'`.
  The signing workflow (`contractSigning`) is the one other system source: it
  records what a signing link did, and readers show "Balebase signing".
- `provider`: a provider's change. `actor_source` is the provider (`stripe`,
  `plaid`, or `checkr`); readers show its name.

System and provider events have no user ID and an empty email, and never name
an API key. `causation_type` and `causation_id` say what caused them: the job
run (`job_run`), a provider's event ID (such as `stripe_event` or
`checkr_event`), or a contract's own event (`contract_event`). They are the
deduplication boundary for provider retries and redelivered runs: a unique
index allows one event per cause, action, root, and subject, and a redelivery
records nothing new. Record them with `systemActivityStatement` (one event,
like `activityStatement`) or `systemActivityRowsStatement` (one event per row
of a SELECT that snapshots the affected records) from
`shared/systemActivity.ts`, in the same batch as the change and under the same
guard, with
`maintenanceActor(jobId, runId)` or a provider actor. A purge must record its
events before the guarded `DELETE` so they can snapshot what it removes, and
keep each event's subject distinct per deletion so later batches of the same
run are not taken for redeliveries.

Maintenance jobs record their changes this way: the purges of accounts and
organizations (as platform purge history, below), each bank the organization
purge disconnects first (`finance.connection_disconnected`, which stays visible
only if the purge then fails), the Free-plan retention purge
(`organization.form_runs_purged` on the organization, with the number of forms
removed), the discarded global template purge (`project.template_disabled`
with `reason: template_purged` on each project that had the template), and the
trashed email purge (below). Checkr's report changes are provider events (see
[Contracts](#contracts)).

Stripe and Plaid record their changes as providers, in the same batch as the
write and only when it changes a stored value; a write that changes nothing,
or a failed provider request, records nothing:

- `billing.subscription_changed` (root `organization_billing`, subject the
  Stripe subscription) holds the stored status, price, seats,
  cancel-at-period-end, and period end before (null for a first subscription)
  and after. Its cause is the Stripe event (`stripe_event`, also in
  `details.stripeEventId`) or, for a Checkout confirmed on the person's return
  or by the pending Checkout reconciliation, the Checkout session
  (`stripe_checkout_session`); `details.checkoutSessionId` links it to the
  `billing.checkout_started` event that names who started it. Balebase
  canceling a subscription that a new Checkout replaced records it on the old
  subscription with `reason: replaced` and `replacedBySubscriptionId`.
  A cancellation recorded as a person's `billing.subscription_canceled`
  (deleting an organization, including when the webhook records it because
  the request's own write failed) records no Stripe event as well; one
  Stripe made without the person's marker, as in the Billing Portal while a
  deletion was being retried, is recorded as Stripe's (cause
  `stripe_cancellation`, the subscription).
  A redelivered Stripe event that now reads a newer state stores nothing,
  since its cause is already recorded; Stripe's own event for that change
  stores and records it.
- `billing.seats_changed` (same root and subject) holds the stored seat
  quantity before and after and its `source`: `membership`, caused by the
  Stripe request (`stripe_request`, its idempotency key), whose own membership
  event names the person; or `reconciliation`, caused by the hourly job run
  (a redelivered run that finds another quantity leaves it to the next run).
- `finance.connection_status_changed` (root and subject the bank connection,
  caused by the sync job run) records a status or error code change when a job
  fails for good (a login error, an error Plaid reports, or retries running
  out) or a later job finishes; Plaid's error message is left out.
- `finance.transactions_removed` (same root) counts and lists the shown
  transactions Plaid withdraws, and `finance.records_carried_over` (subject
  the disconnected connection) counts the accounts and transactions a new
  connection takes over from it. Each is caused by the attempt at the job's
  page (`plaid_sync_page`: the job run, its restarts, its page, and the
  attempt's lease); a replayed page finds its rows already moved or removed
  and records nothing.
- `finance.transaction_categorized` by **Balebase rules** (system source
  `categorizationRule`, root and subject the transaction) records a
  categorization rule giving a newly imported transaction its category. The
  details name the rule (`ruleId`, `rulePayeeName`, `ruleMatchType`), and the
  cause is the same `plaid_sync_page`. Only a transaction stored for the first
  time counts, in the batch that inserts it; a replayed page finds it stored
  and records nothing. The annotation it writes has no creator or editor,
  since no person acted. A person applying a rule to existing transactions is
  recorded as that person instead, each transaction's event still naming the rule
  (`ruleId`, `rulePayeeName`, `ruleMatchType`), so its history shows the rule
  either way. Migration `0095` named the rule on such events recorded before
  it. Events predating match types mean exact matches. Rule creation,
  application, and deletion retain `matchType`; edits retain both `matchType`
  and `previousMatchType` alongside the payee text and category.

Billing events are for owners and admins and bank connection events need
Finance capability, as for people's own events.
A Billing Portal change is Stripe's `billing.subscription_changed`; it can
only be related to the latest `billing.portal_opened` event, which names who
opened the portal, not who made the change: Stripe's portal sessions carry no
metadata, so the opener cannot ride along to the webhook. A bank login repair
(`finance.connection_repaired`) is the app's report that Plaid Link update
mode succeeded, since Plaid tells only the browser; it must consume a
single-use update session the reporter opened for that connection
(`finance_login_repair_sessions`).

A form answer's history is dated by when the answer was given, which for
an answer given on a device is the device's UTC clock (`forms.answer_meta`,
read by the form update trigger). When a device's answer collides with one
given elsewhere since it last synced, the merge keeps the later one and
records `form.answer_conflict_resolved` on the answer (subject
`form_answer`), in the same batch as the save: the prompt, the kept and
discarded answers each with its value, time, and person, and the reason
(`later`, or `completed` when the form was already completed). A merge
that a concurrent write leaves uncommitted records nothing, and the merge
that follows records each collision once. See
[Forms on this device](product.md#forms-on-this-device).

## Reading and retaining history

`GET /api/activity` reads the active organization's events newest first, with
cursor pagination. Its optional `resourceType` filter selects the root type
before pagination. The Activity page offers all resources, forms, form templates,
workspace issues, equipment, projects, the organization, people, invitations,
groups, API keys, transactions, bank connections, expense categories, billing,
library files, library folders, inbox email, businesses, contracts, contract
templates, and requested forms and checks. Form and transaction filters
include issues attached to those roots; workspace issues are standalone issues.
Transaction, bank connection, and expense category activity requires Finance
capability even when a caller supplies the filter directly, including emails
linked to a transaction. Group events, invitation events (they name invited
addresses), two-factor requirement changes, billing events, the organization's
deletion and restoration, and requested forms and credit checks
(`employee_requirement`) are visible only to organization owners and admins,
as group details, pending invitations, member security settings, billing
management, and employee records already are. Background check events (an
`employee_requirement` whose `details.kind` is `background_check`) are
visible only to members of a group with the Background checks capability,
whatever their role. Everyone in the organization
sees people joining, leaving, being removed or changing role, API keys being
created and revoked, and the organization's creation and renames. Root admins
read the organization's own history (creation, renames, deletion and
restoration, and the subscription cancellations a deletion made) on its admin
detail page, including while it is deleted. The
MCP `list_activity` tool accepts the same optional `resourceType`; keep that
filter when passing the next cursor.

Resource history routes authorize the resource before using `findActivity`.
A contract template's history (`GET /api/contracts/templates/:id/activity`,
MCP `list_contract_template_activity`) is on its page while it exists. A
requested form or check's history (`GET /api/employee-forms/:id/activity`,
MCP `list_employee_requirement_activity`) is on its request page and readable
only by those who handle that kind (owners and admins for forms and credit
checks, Background checks access for background checks), never by the person
it was requested from.
A project's history (`GET /api/projects/:id/activity`, MCP
`list_project_activity`) is on its page. A group's
(`GET /api/organization-groups/:id/activity`, MCP `list_group_activity`) is
readable only by owners and admins.
A bank connection's history (`GET /api/finance/connections/:id/activity`, MCP
`list_finance_connection_activity`) stays readable after it is disconnected.
Shared global template history only exposes published versions to organization
members. Root admins read a discarded global template's history and versions
through `/api/admin/form-templates/:id/activity` and `/versions` until the
purge deletes them. Template events name the version they saved: creation (with
the global template a copy came from and the published version it started from),
saved versions, publication, unpublication, discards, and restores.
Organizations therefore see a global template's publications but never its
unpublications, discards, or restores.
Adding a producer with restricted details also requires reviewing the shared
feed's reader permissions, labels, and navigation.

History follows the resource's documented retention. It is not an immutable
compliance ledger. Purging an organization removes its activity; purging an
form or template removes that root's history, though the Free-plan retention
purge leaves its count on the organization and the template purge leaves each
affected project's removal. Deleting a disconnected bank
connection's imported data removes that connection's and its transactions'
history, but keeps one `finance.connection_data_deleted` event naming who
deleted it and how many accounts, transactions, annotations, transaction issues
(and open ones), and email links went; the issues, with their history, and the
links are deleted with their transactions. Historical
imports must be marked as such and contain only facts actually retained. Do not
reconstruct unknown editors, previous values, or timestamps from current state.

## Organization membership

Organization owners and admins change the shared paid-features preference through
`PATCH /api/organization-settings/current`. An actual change records
`organization.paid_features_changed` with boolean `details.before` and
`details.after`, rooted on the organization. The guarded update and event share
one transaction and retain the requesting actor; setting the current value again
records nothing. Members read these events in the organization's Activity feed,
and organization purge removes them with its other history.

Better Auth's organization endpoints carry the request's actor into the write
they make (`auth/organizationActivity.ts`), so the triggers of migrations 0057,
0083 and 0085 record each change atomically with it: creating an organization
(`organization.created`, at sign-up or from `/organization/create`, naming the
creator as founding owner and `details.via`), role changes, invitations sent,
canceled (including the cancel a re-invite makes) or declined, a person
joining by invitation (actor: the person; details: the role and the inviter),
and organization renames, URL name and logo changes. Removing a member and
leaving run as one batch (`organizations/memberRemoval.ts`) that records the
membership's end with its role and the API keys it revokes
(`revokedApiKeys`), each group the person loses as a group update, and each
equipment item returned to unassigned, all attributed to the remover (or to
the person leaving), then revokes the person's unexpired keys and deletes the
membership. That batch re-checks that the remover still owns or administers
the organization and never removes the last owner. Deleting an
organization (by an owner or a root admin, `details.via`) and restoring it
record events in the same batch as the change; the restoration keeps who had
deleted it, which the organization row then clears. Deleting a Pro
organization first cancels its subscriptions in Stripe, and each cancellation
Stripe confirms records `billing.subscription_canceled` (the subscription, its
previous status and seats, `details.via`) with the persisted billing state,
attributed to the deleting owner or root admin. It stays when the deletion
then fails or changes nothing, since the paid plan has ended either way, and
is recorded once per subscription; a Stripe refusal records nothing. Who is
canceling is stored before Stripe is asked (`billing_cancellation_intents`,
migration `0087_record_cancellations_and_repairs.sql`), with a marker the
request sends as the cancellation's comment (`cancellation_details[comment]`).
Only a cancellation Stripe reports with that marker is credited, so one made
elsewhere, such as in the Billing Portal, never is. When the request cannot
persist the cancellation, the webhook that reports it records the event
instead, and a retry asks Stripe before replacing an unresolved intent: a
subscription already canceled is credited to the earlier request.
The deletion event lists the canceled subscription IDs. Root admins see these
cancellations on the organization's admin page with its lifecycle events.
Rejected requests and saves that change nothing record nothing. A membership
deleted with no request behind it, as when an account is purged, is not
recorded on the organization yet; equipment is still unassigned then.

An API key acts as its creator, so a change that leaves the creator neither
owner nor admin ends the key for good: a role change revokes the creator's
unexpired keys in the same statement (listed in the role event's
`revokedApiKeys`), as removal and leaving do in their batch. Each revocation
records `api_key.revoked` with the person who made the change and
`details.reason` (`role_changed`, `member_removed`, `member_left`); the key's
`revoked_reason` keeps it for the API keys page. Regaining the role or
rejoining never restores a key; the person makes a new one. Removals recorded
before migration 0085 list the keys they stopped as `apiKeys`; those keys,
and any other key whose creator had already lost access, were revoked by that
migration with `revoked_reason = 'creator_access_ended'` and no revoker or
event, because no person made that change.

## Library, inbox, and businesses

Uploading, moving, and permanently deleting a library file records an event on
the file (`library_file`) naming its filename, content type, size, and folder,
never its contents or storage key. Creating, renaming, and deleting a folder
records one on the folder (`library_folder`); a deletion counts the files it
returns to the library root and the email links it removes, and records each
of them on its own record in the same batch: a `library.file_moved` per file
(`details.via = 'folder_deleted'`) and an `inbox.email_unlinked` per link.
Moving a file to the folder it is in, or renaming a folder to its current
name, records nothing.
A file's deletion commits with its event and queues its bytes for the
deleted-object cleanup, which retries if removing them fails.

Moving an email to Archive or Trash, and restoring it, records an event on the
email (`inbound_email`), labelled with its subject and naming only its sender
and the folder it left, never its body or attachments; restoring no longer
erases who trashed it. Linking an email to a folder, equipment, or a
transaction, and unlinking it, records an event on that record with the email as
the subject, so a transaction's links need Finance access wherever they are
read. Deleting a folder records an `inbox.email_unlinked` for each link it
removes (`details.via = 'target_deleted'`), attributed to the person deleting
it, so the email's history shows when and by whom the link ended; equipment
deleted before it became restorable did the same. Deleting and restoring
equipment record `equipment.deleted` and `equipment.restored`, each with a
snapshot of the item that keeps who held it (`assignedTo`, `assigneeName`,
`assigneeEmail`). Its email links stay, hidden while it is deleted, so neither
records link events; earlier deletions also kept their `emailLinkCount`. The
**Purge trashed email** job (`purgeTrashedEmails`, run on request from **Root
Admin → Jobs**; it replaced the `emails:purge` operator script) permanently
deletes email that has been in Trash for 30 days. In the same transaction it
records `inbox.email_purged` on the email, by the job, counting its
attachments and folder and equipment links but naming no transaction, and
`inbox.email_unlinked` (`details.via = 'email_purged'`) on each record the
email was still linked to: a legacy trashed email's links, and its hidden
links to deleted equipment. Its raw message and attachments are removed by
the deleted-file cleanup after that commits. When Plaid removes a
transaction, its links are hidden with it, and kept, without an event. Inbound
mail is a provider action with no user actor: the stored message and its raw
`.eml` are its record.

Creating, editing, deleting, and restoring a business records an event on the
business (`business`). Edits list each changed field with its old and new
value; a save that changes nothing, a duplicate EIN or DUNS number, and a save
racing another change record nothing. Deletions and restorations
(`business.deleted`, `business.restored`) snapshot the business, and a
repeated one records nothing. Every member can read the feed, so events show
only the last four digits of an EIN or DUNS number.

Folders, files, emails, and businesses show their own history. A folder's
history also lists the file events that name it: uploads into it, moves into
or out of it, and deletions of files in it. A file's history
(`GET /api/objects/:id/activity`, MCP `list_library_file_activity`) stays
readable after the file is deleted, as its events are in the shared feed. An
email's history also lists its links, recorded on the linked records.

## Group access

Groups grant capabilities such as Finance. Their creation, deletion, renames,
and each save's granted and revoked members and capabilities are recorded
against the group's stored state in the same batch as the write; a save that
changes nothing records nothing, and deletion keeps the group's history until
the organization is purged. Better Auth's team endpoints that would change
groups (`create-team`, `update-team`, `remove-team`, `add-team-member`,
`remove-team-member`) are disabled, and invitations cannot carry a group
(older ones lose theirs on acceptance), so `/api/organization-groups` is the
only writer apart from member removal, which records each group the person
loses. Group and two-factor requirement writes re-check in the transaction
that the actor is still an owner or admin.

## Contracts

Each contract keeps its own events (`contract_events`): creation, sending,
signing-link emails and reminders, views, signatures and declines with the
signer's IP and user agent, voids, completion, and failed deliveries. The
contract page and the certificate of completion read them, and they go with the
contract when it is deleted. An event a person made through an API key also
keeps the key's name and REST/MCP channel, which both readers show. A manual
reminder names its sender, and so does its failed delivery; scheduled
reminders (and manual ones recorded before senders were), completion, and
other delivery records have no actor. Sends, voids, completions, and a
signer's first view record their event in the same transaction as the change.
An email cannot share a transaction, so its `notified` or `reminded` event
follows the send; a failed insert is retried once and logged, and never
recorded as a failed delivery.

The shared activity records `contract.created`, `contract.sent` (with the
signer count, signing order, and due date that went out), `contract.voided`,
and `contract.deleted`, which snapshots the status, document hashes, signer
and signed counts, when it was declined, and template so a deleted agreement
still leaves a trace until the organization is purged. Signer emails, IPs,
signatures, and decline reasons stay out of it. A signer's decline and a
contract's completion come through signing links, not a member, so the signing
workflow records them as system events (`actor_source = 'contractSigning'`),
each caused by and in the same transaction as the contract's own `declined`
or `completed` event, which names the signer: `contract.declined` (the
recipient's ID and the signer and signed counts) and `contract.completed` (the
signer count and the original and signed documents' hashes). Both outlive the
contract until the organization is purged. Draft autosaves are not recorded;
`contract.sent` captures the configuration that was sent.

Creating a PDF or written contract template records `contract_template.created`
(name, page count, and document hash), and each ordinary saved version records
`contract_template.version_saved` (version, the version it was edited from,
the previous name, role and field counts, signing order, and document hash).
Publication changes record `contract_template.published` or
`contract_template.unpublished` with the new immutable version. These writes
share the version save's guard, so a stale or unauthorized publication change
records nothing. Field values, merge defaults, Markdown source, messages, and
the PDF stay out. Deleting a template records `contract_template.deleted` with
its current version and version count; these events outlive the template until
the organization is purged.

Requested forms and checks record assignment, due date and status changes (old
and new values; a status set by hand is always that of someone who handles the
request: an owner or admin for a form or credit check, anyone with Background
checks access for a background check), deletion (with the number of signed
screening authorizations removed with it), each document upload (revision, and
whether the person or a manager uploaded it), and background-check requests
(work location, and the report a re-request supersedes). Writes re-check in the
transaction that the actor still handles the kind: still an owner or admin for
forms and credit checks, still in a group with Background checks access for
background checks. Details never hold filenames, screening results, or consent
contents. The person's signed authorizations keep their own record
(`employee_screening_consents`).

Background checks also record, in the same transaction as the change:

- `employee_requirement.screening_submitted`, by the person, when their
  submission orders the report (or, retrying after a lost response, finds the
  one it ordered: `adopted`), naming the authorization (`consentId`) and the
  report's status. A refused, rejected, or changed submission records nothing.
- `employee_requirement.screening_report_adopted`, by Checkr, when its webhook
  or the hourly refresh adopts the report of a submission its person did not
  finish.
- `employee_requirement.screening_updated` whenever a refresh changes the
  screening's status, report status, or result: by the person who pressed
  **Refresh check** (with any API key), or by Checkr for its webhook
  (`checkr_event`, the webhook event's ID) and the hourly refresh (`job_run`).
  Details hold the old and new status and report status, `via`
  (`manual`, `webhook`, or `scheduled`), `resultChanged`, and `hasResult`, but
  never the result itself. A refresh that finds nothing new, a stale one, and
  one by someone who has since lost access to the check record nothing. Because
  provider events are deduplicated per cause, a redelivered webhook that finds
  a newer change leaves it for the next refresh rather than applying it
  without its event.

## Platform and account history

Some histories are not organization activity:

- `user_role_events` records platform role changes: revocations from the Users
  page with the acting admin, and `auth:set-role` changes with the operator who
  ran the script (`actor_kind = 'operator'`, no user ID).
- `user_deletion_events` records account deletion requests and cancellations.
  Root admins read both, merged and newest first with each actor's snapshot and
  kind, under **History** on the person's page, from **View details** on the
  Users page (`GET /api/admin/users/:userId/history`).
- `maintenance_requests` records every manual maintenance request, including
  one that joins an active run and each dry run (`dry_run`), with the
  requester's snapshot. It outlives the 30-day job history and the requester's
  account. Each request also logs a line on its run, and the run keeps the
  first requester's name and email. Root admins read it under **Manual
  requests** on the Jobs page and on each job's page
  (`GET /api/admin/jobs/requests`).
- `job_schedule_changes` records every change to a maintenance job's schedule
  (its cron expression or whether it is paused): the previous and new values
  and the admin's snapshot, written in the transaction that saves the
  schedule, which itself keeps who last changed it. A save that changes
  nothing records nothing. It outlives the admin's account. Root admins read
  it under **Schedule changes** on the job's page
  (`GET /api/admin/jobs/:jobId/schedule/changes`).
- Platform purge history: when the purge jobs delete an account or an
  organization, they record `user.purged` or `organization.purged` as activity
  with no organization, by the job, in the transaction that deletes it. It
  keeps the opaque ID, when the deletion was requested, and who asked: a root
  admin or owner by name and email, the account holder by ID only, or nobody
  for older requests that recorded no requester. It never keeps the purged
  account's name or email or the organization's name, and survives job history
  and the requester's own purge. Root admins read it under **Root Admin → Jobs
  → Purge history** (`GET /api/admin/jobs/purges`); impersonated sessions and
  everyone else cannot.
- `user_security_events` records a person's own sign-in security and profile
  changes by trigger: two-factor on and off, a changed authenticator secret,
  regenerating backup codes (the write for
  `/two-factor/generate-backup-codes` carries a mark, so using a backup code
  records nothing), password changes and resets, and name (old and new value)
  and picture changes (the picture's address is not kept). Better Auth refuses
  to enroll again while two-factor is on, so changing authenticators records
  two-factor off, then on; the secret's trigger covers older history and any
  other write. The person reads it under Account settings → Security; root
  admins read it in D1.

The role, deletion, maintenance request, and schedule change readers are for
root admins only, never organization feeds; impersonated sessions are refused.

Better Auth's admin endpoints that would change another person's account or
act as them (`set-user-password`, `ban-user`, `unban-user`,
`revoke-user-session(s)`, `remove-user`, `impersonate-user`,
`stop-impersonating`) are disabled, as are its role endpoints; offer such an
action only as a guarded, recorded `/api/admin/users` route.

## Reviewing coverage

For implementation changes, test successful event creation, actor attribution,
relevant before/after values, no-op or failure behavior, and authorized reads.
Use rollback and retry tests when those paths affect correctness. Existing
examples live in `packages/api/src`: `forms/formActivity.test.ts`,
`equipment/equipment.test.ts`, `projects/projects.test.ts`, `auth/apiKeys.test.ts`,
`auth/organizationRoleActivity.test.ts`,
`organizations/membershipActivity.test.ts`,
`organizations/accessLifecycle.test.ts`,
`organizations/accessActivity.test.ts`, `issues/issues.test.ts`,
`finance/financeActivity.test.ts`, `billing/billingActivity.test.ts`,
`library/libraryActivity.test.ts`, `library/recordHistory.test.ts`,
`inbox/inboxActivity.test.ts`,
`businesses/businessActivity.test.ts`, `jobs/maintenanceRequests.test.ts`,
`jobs/jobSchedules.test.ts`, `jobs/maintenanceDryRuns.test.ts`,
`admin/setUserRole.test.ts`, `admin/platformHistory.test.ts`,
`admin/discardedFormTemplates.test.ts`, `users/securityEvents.test.ts`,
`contracts/contractActivity.test.ts`,
`employeeForms/requirementActivity.test.ts`,
`employeeForms/screeningActivity.test.ts` (Checkr and the person),
`jobs/systemActivity.test.ts` (system actors and purges),
`billing/billingProviderActivity.test.ts` (Stripe), and
`finance/financeProviderActivity.test.ts` (Plaid).

For a requested coverage review, use agent-tool's managed `audit-trails`
skill, which the pinned `@a2f0/agent-tool` installs in `.claude/skills` and
`.agents/skills`. It reviews mutations, triggers, separate histories, readers,
and retention, then produces a ranked report or requested GitHub issue,
starting from the Balebase map in [Coverage review map](#coverage-review-map).
Invoke `$audit-trails` in Codex or `/audit-trails` in Claude Code, with an
optional focus such as access changes or finance. Saved reports record their
revision and remaining scope so later runs can resume without claiming stale
findings are current.

## Coverage review map

An `audit-trails` run reads this map along with the
[README](../README.md), [CONTRIBUTING.md](../CONTRIBUTING.md),
[product behavior](product.md), [operations](operations.md), and the rest of
this guide. The Forms feature is one source of events; audit trails
span the whole application. The map is a starting point, not a coverage claim.

### Shared activity

- `packages/api/src/shared/activity.ts`: `findActivity`, `activityStatement`,
  `activityBatch`, and `requestActor`. API-key context must share the database
  batch with the mutation, including mutations recorded by triggers.
- `packages/api/src/shared/systemActivity.ts`: system and provider actors
  (`maintenanceActor`, `providerActor`, `contractSigningActor`) and
  `systemActivityStatement`/`systemActivityRowsStatement`.
- `packages/api/src/activity/activity.ts`: the organization feed route
  (`GET /api/activity`), which shows finance events only with the finance
  capability.
- `packages/api/migrations`: start with `0049_create_activity_events.sql`,
  then read later migrations that add, replace, or delete event triggers.
  Inspect the final schema in a scratch database when trigger coverage is
  uncertain; do not assume the original migration is the current model.
- `packages/validators/src/activity.ts` and
  `packages/api-client/src/activity.ts`: typed request/response contracts.
- `packages/app/src/activity/Activity.tsx`, `ActivityFeed.tsx`,
  `ActivityDetails.tsx`, `activityPaths.ts`, and `activitySource.ts`: workspace
  and record history readers and presentation.
- `packages/api/src/organizations/organizationGroups.ts`: capability
  checks. Finance activity has stricter visibility than ordinary
  organization activity.

Events snapshot the actor and resource label. Roots and subjects differ:
issues may belong to a form, a transaction, or the workspace. Verify
both shared and record views. Global template history also has publication rules.

### Candidate slices

API paths are relative to `packages/api/src`, which has a folder per feature.

| Slice | Entry points and evidence |
| --- | --- |
| Access and organization lifecycle | `auth/auth.ts`, `auth/organizationActivity.ts`, `organizations/memberRemoval.ts`, `organizations/organizationMembers.ts`, `organizations/organizationGroups.ts`, `organizations/organizationSettings.ts`, `organizations/organizationDeletion.ts`, `organizations/organizationPurge.ts`, `auth/apiKeys.ts` |
| Forms, issues, equipment | `forms/forms.ts`, `forms/formTemplateRoutes.ts`, `forms/formTemplates.ts`, `forms/formRunDiscard.ts`, `forms/formIssueImages.ts`, `forms/formIssueImageRemoval.ts`, `issues/issues.ts`, `equipment/equipment.ts` |
| Finance and billing | `finance/finance*.ts`, `finance/plaid*.ts`, `billing/billing*.ts` (checkout, subscriptions, seats, webhook, retention, deletion), scheduled jobs in `jobs/` |
| Contracts and employee records | `contracts/contracts.ts`, `contracts/contractDraft.ts`, `contracts/contractWorkflow.ts`, `contracts/contractTemplates.ts`, `contracts/contractRecords.ts`, `employeeForms/employeeForms.ts`, `employeeForms/screening*.ts`, Checkr handlers in `employeeForms/checkr*.ts` |
| Library, inbox, business records | file and folder routes in `library/`, `inbox/email.ts`, `businesses/businesses.ts`, attachment handlers |
| Administrative and maintenance work | admin routes in `admin/`, auth role hooks, the scheduled worker and maintenance jobs in `jobs/` (including `inbox/trashedEmailPurge.ts`), system actors in `shared/systemActivity.ts` |

Resolve actual filenames with `rg --files`. Inspect route mounts and contract
definitions to discover new workflows. Check separate histories such as
`contract_events` and provider webhook receipts before classifying a missing
shared event.

### Verification

Build local probes with the shared API test harness in
`packages/api/src/testing`: `createTestDatabase` applies every migration with
foreign keys on, and `toD1` runs each batch as one transaction, as D1 does.
A database created `before` a migration, as migration tests use, lacks the
final schema and cannot establish current trigger coverage.
Run noisy finite commands through `bun run agent:run --label <label> --
<command>` and inspect the saved evidence. Never invoke remote purge or deploy
scripts for an audit. Repository-wide `check` and `test` are required when
shipping implementation changes, not for a source-only report.

An event follows documented retention; the shared activity store is not an
immutable compliance ledger. Distinguish normal purge from loss of history
while a resource is still retained. Events must not disclose private global
drafts, cross-organization information, or restricted finance data.
