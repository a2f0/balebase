# Why jobs leave items unfinished

Every maintenance job reports each item it selected and did not finish, in
one shape: an **outcome**, a **reason** from one shared list, the record it
concerns, and context such as IDs, counts, and times. Root admins read the
report in a run's details under **Root Admin → Jobs**; it is the first place
to look when a job runs green but its work does not seem to happen, such as
accounts that stay after their deletion was requested.

This page explains how a run builds that report, what each outcome and
reason means, which job gives which reasons, and how to add them to a new
job. [Product behavior](product.md) has the summary, and
[operations](operations.md) covers running jobs.

## How a run reports items

![A job's task works its batch: each item it selects either finishes, counted in
the job's own output, or goes in the run's report with an outcome and a reason,
falling back to the general reason when the read that explains it fails. Skipped
items log as info, blocked as warn, and failed as error. The runner adds a count
per outcome and reason to the saved output and logs up to 200 items and a tally
before the run completes, and the run's details list them under Left
unfinished.](diagrams/job-item-reporting.svg)

- The task records items as it goes, so a run that fails partway still reports
  what it left before the failure. The runner logs the items before the
  completion write and saves their counts in it, for failed runs too.
- A read that explains an item, such as which records still reference an
  account, only explains it. When that read fails, the error goes to the
  error tracker and the item keeps its general reason, so a diagnostic never
  fails an item or stops the batch.
- The logs are written only while the run still holds its lease, so a run
  that recovery already marked interrupted adds nothing.
- A thrown error is reported by kind: a retained-record constraint, a Stripe,
  Checkr, or Plaid request with its HTTP status, or unexpected. Its message
  never reaches the report, the logs, or the admin page.

## Outcomes

| Outcome | Meaning | Log level | What to do |
| --- | --- | --- | --- |
| Skipped | Something else changed or held the item first. | info | Nothing; a later run sees it again on its own. |
| Blocked | A rule or retained data keeps the item. | warn | Change what keeps it, or wait for the data to go. |
| Failed | An error stopped the item. | error | Read the reason and context; repeated failures need a fix. |

The tally line after the items takes the level of its most severe item. A
dry run words each outcome as a prediction: **Would skip**, **Would block**,
and **Would fail**.

## Reasons by job

| Job | Item | Skipped | Blocked | Failed |
| --- | --- | --- | --- | --- |
| Purge deleted organizations | organization | `alreadyRemoved`, `restored`, `noLongerEligible`, `claimedElsewhere` | | thrown |
| Purge requested user accounts | account | `alreadyRemoved`, `deletionCanceled`, `noLongerEligible` | `protectedAccount`, `activeOrganizationMember`, `contractAttribution`, `retainedRecords` | thrown |
| Purge expired Free form history | form | `noLongerEligible` | | |
| Purge discarded global templates | global template | `noLongerEligible` | | |
| Purge trashed email | email | `noLongerEligible` | | |
| Purge deleted files | queued file | `claimedElsewhere` | | thrown |
| Purge abandoned form images | form image | `claimedElsewhere` | | thrown |
| Purge old billing receipts | | | | |
| Reconcile subscription seats | subscription | | | thrown |
| Maintain contracts | contract | `claimedElsewhere` | | thrown |
| Maintain contracts | contract signer | `claimedElsewhere`, `noLongerEligible` | | `deliveryFailed` |
| Refresh Checkr screenings | screening | `changedElsewhere`, `claimedElsewhere`, `awaitingProvider` | | thrown |
| Refresh Checkr screenings | screening email | `claimedElsewhere`, `noLongerEligible` | | `retriesExhausted`, thrown |

**Thrown** is the kind of the error that stopped the item:
`retainedRecords`, `providerError` with the provider and HTTP status, or
`unexpectedError`. **Purge old billing receipts** deletes its batch in one
statement and leaves no item unfinished. A subscription is identified by its
organization's ID; a failed contract resume gives its attempt number and the
attempt limit.

The reasons, as a run's details word them:

| Reason | Sentence |
| --- | --- |
| `noLongerEligible` | it no longer qualified when the run reached it |
| `restored` | it was restored first |
| `alreadyRemoved` | something else removed it first |
| `deletionCanceled` | its deletion request was canceled |
| `claimedElsewhere` | another run, request, or upload was still handling it |
| `changedElsewhere` | another refresh or edit changed it first |
| `awaitingProvider` | a provider report may still arrive |
| `protectedAccount` | admin and system accounts are never purged |
| `activeOrganizationMember` | it is still a member of an active organization |
| `contractAttribution` | contracts keep it as their creator, sender, or event actor |
| `retainedRecords` | retained records still reference it |
| `deliveryFailed` | the email could not be sent |
| `retriesExhausted` | its retries ran out, so it was abandoned |
| `providerError` | the provider request failed |
| `unexpectedError` | an unexpected error stopped it |

## Why an account was not purged

The account purge is where blocked items matter most, because an account
can wait on someone else's data for weeks. The purge decides in one atomic
delete; when it keeps an account, the run checks these rules in order and
reports the first that applies:

![The purge checks whether the account exists, whether its request is still
there, whether it was requested 30 or more days ago, whether it is an admin or
system account, whether it is in an active organization, and whether contracts
name it, then deletes it. The first check that keeps it decides the report:
skipped as alreadyRemoved, deletionCanceled, or noLongerEligible, or blocked as
protectedAccount, activeOrganizationMember, contractAttribution, or, when a
retained row refuses the delete,
retainedRecords.](diagrams/account-purge-checks.svg)

A `retainedRecords` item lists each table and column that still references
the account, with a count per organization. When that organization was
deleted, the item also gives when it was deleted and when the organization
purge removes its rows, 30 days later; the next account purge after that
removes the account unless other rows still reference it. The dry run
predicts these blocks from the same list of columns, which a test checks
against the migrated schema; a column that only a cascade reaches is found
by trying, so a real run can block more accounts than its dry run predicted.

## Reading a run

- **Saved output** adds keys of the form `<outcome>.<reason>`, such as
  `"blocked.retainedRecords": 2`, next to the job's own counters. The run's
  details list them under **Left unfinished** (**Would leave unfinished**
  for a dry run).
- **Item logs** carry `{"kind": "item", "outcome", "reason", "subject": {"id",
  "type"}, "context"}` in their details; the run's details show only the
  context. A run logs at most 200 items one by one.
- **The tally** follows the items, with details `{"kind": "itemSummary",
  "counts": [...], "omitted": n}`. It counts every item, including those past
  the 200 logged.

To read the items of a run from D1 directly, select its item logs:

```sql
SELECT level, message, details_json
FROM job_logs
WHERE run_id = ? AND json_extract(details_json, '$.kind') = 'item'
ORDER BY id;
```

## Adding a job or a reason

- A task receives its run, `{ id, report }` (`MaintenanceRun` in
  `packages/api/src/jobs/jobItems.ts`). Record items with
  `report.skipped`, `report.blocked`, or `report.failed(subject, reason,
  context)`, or `report.threw(subject, cause, context)` for a caught error,
  which keeps only its kind.
- A batch statement that removes rows with `RETURNING` reports the rows it
  selected and did not remove with `reportUnremoved`.
- Run a read that only explains an item through `explainItem(read,
  fallback)`, never inside the item's own error handling.
- Reasons and record types live in `packages/validators/src/jobItems.ts`,
  each with the wording a run's details show. Add a new one there, and to the
  tables on this page.
- Context holds IDs, counts, and times only: never an error message, an
  email address, a token, or a provider payload.
- A dry run reports what it can predict without trying, into the report it
  receives the same way.
- Tests assert `report.items` for each outcome the job can give; see
  `packages/api/src/jobs/jobItems.test.ts` and the job's own tests.
