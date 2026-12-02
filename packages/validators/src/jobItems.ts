// What a maintenance run selected and did not finish, and why. Plain values
// and functions, so the app can read a run's item logs without pulling in zod.

/**
 * How a run left an item it selected. `skipped`: something else changed or
 * held it first, and a later run sees it again on its own. `blocked`: a rule
 * or retained data keeps it until someone changes that. `failed`: an error
 * stopped it.
 */
const jobItemOutcomes = {
  skipped: { done: "Skipped", dryRun: "Would skip" },
  blocked: { done: "Blocked", dryRun: "Would block" },
  failed: { done: "Failed", dryRun: "Would fail" },
} as const;
export type JobItemOutcome = keyof typeof jobItemOutcomes;

/** Every reason a run gives, as the end of a sentence about the item. */
const jobItemReasons = {
  noLongerEligible: "it no longer qualified when the run reached it",
  restored: "it was restored first",
  alreadyRemoved: "something else removed it first",
  deletionCanceled: "its deletion request was canceled",
  claimedElsewhere: "another run, request, or upload was still handling it",
  changedElsewhere: "another refresh or edit changed it first",
  awaitingProvider: "a provider report may still arrive",
  protectedAccount: "admin and system accounts are never purged",
  activeOrganizationMember: "it is still a member of an active organization",
  contractAttribution:
    "contracts keep it as their creator, sender, or event actor",
  retainedRecords: "retained records still reference it",
  deliveryFailed: "the email could not be sent",
  retriesExhausted: "its retries ran out, so it was abandoned",
  providerError: "the provider request failed",
  unexpectedError: "an unexpected error stopped it",
} as const;
export type JobItemReason = keyof typeof jobItemReasons;

/** What kind of record an item is. */
const jobItemSubjects = {
  contract: "contract",
  contract_recipient: "contract signer",
  deleted_file: "queued file",
  employee_requirement: "screening",
  form: "form",
  form_issue_image: "form image",
  form_template: "global template",
  inbound_email: "email",
  organization: "organization",
  screening_notification: "screening email",
  subscription: "subscription",
  user: "account",
} as const;
type JobItemSubjectType = keyof typeof jobItemSubjects;

/** One item's log details. `context` holds only IDs, counts, and times. */
export interface JobItemDetails {
  kind: "item";
  outcome: JobItemOutcome;
  reason: JobItemReason;
  subject: { id: string; type: JobItemSubjectType };
  context?: Record<string, unknown>;
}

/** The tally logged after a run's items, with those not logged one by one. */
export interface JobItemSummaryDetails {
  kind: "itemSummary";
  counts: { count: number; outcome: JobItemOutcome; reason: JobItemReason }[];
  omitted: number;
}

/** The saved output key that counts an outcome's items for one reason. */
export function jobItemCountKey(
  outcome: JobItemOutcome,
  reason: JobItemReason,
) {
  return `${outcome}.${reason}`;
}

/** The sentence a run logs for one item. */
export function describeJobItem(
  item: Pick<JobItemDetails, "outcome" | "reason" | "subject">,
  dryRun: boolean,
) {
  const verb = jobItemOutcomes[item.outcome][dryRun ? "dryRun" : "done"];
  return `${verb} ${jobItemSubjects[item.subject.type]} ${item.subject.id}: ${jobItemReasons[item.reason]}.`;
}

type JobItemCount = JobItemSummaryDetails["counts"][number];

/** One count, such as "2 blocked (retained records still reference it)". */
export function describeJobItemCount(
  { count, outcome, reason }: JobItemCount,
  dryRun: boolean,
) {
  const verb = jobItemOutcomes[outcome][dryRun ? "dryRun" : "done"];
  return `${count} ${verb.toLowerCase()} (${jobItemReasons[reason]})`;
}

/** The sentence a run logs for its tally. */
export function describeJobItemSummary(
  summary: Pick<JobItemSummaryDetails, "counts">,
  dryRun: boolean,
) {
  const total = summary.counts.reduce((sum, { count }) => sum + count, 0);
  const parts = summary.counts.map((entry) =>
    describeJobItemCount(entry, dryRun),
  );
  return `${total} item(s) ${dryRun ? "would be" : "were"} left unfinished: ${parts.join("; ")}.`;
}

/** The counts by outcome and reason that a run's saved output holds. */
export function jobItemCounts(
  output: Record<string, unknown> | null,
): JobItemCount[] {
  return Object.entries(output ?? {}).flatMap(([key, count]) => {
    const [outcome, reason, ...rest] = key.split(".");
    return rest.length === 0 &&
      isKey(jobItemOutcomes, outcome) &&
      isKey(jobItemReasons, reason) &&
      typeof count === "number"
      ? [{ count, outcome, reason }]
      : [];
  });
}

/** A log's details when they describe one item, else null. */
export function jobItemDetails(
  details: Record<string, unknown>,
): JobItemDetails | null {
  const { context, kind, outcome, reason, subject } = details;
  if (
    kind !== "item" ||
    !isKey(jobItemOutcomes, outcome) ||
    !isKey(jobItemReasons, reason) ||
    !isObject(subject) ||
    (context !== undefined && !isObject(context))
  )
    return null;
  const { id, type } = subject;
  if (typeof id !== "string" || !isKey(jobItemSubjects, type)) return null;
  return {
    kind,
    outcome,
    reason,
    subject: { id, type },
    ...(context === undefined ? {} : { context }),
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isKey<T extends object>(record: T, value: unknown): value is keyof T {
  return typeof value === "string" && Object.hasOwn(record, value);
}
