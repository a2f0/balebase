import type { JobOutput } from "@balebase/validators/adminJobs";
import {
  describeJobItem,
  describeJobItemSummary,
  type JobItemDetails,
  type JobItemOutcome,
  type JobItemReason,
  type JobItemSummaryDetails,
  jobItemCountKey,
} from "@balebase/validators/jobItems";
import { StripeApiError } from "../billing/stripe";
import { CheckrRequestError } from "../employeeForms/checkr";
import { PlaidApiError } from "../finance/plaid";
import { captureApiError } from "../shared/diagnostics";
import type { JobRow } from "./jobRuns";

type JobItemSubject = JobItemDetails["subject"];
type JobItemContext = NonNullable<JobItemDetails["context"]>;

/** Items logged one by one per run; the tally and output count every item. */
const maxItemLogs = 200;

/**
 * The items a maintenance run selected and did not finish, each with why.
 * The run's task records them as it goes; the runner adds their counts to the
 * saved output and logs each one, including when the task fails.
 */
export class JobItemReport {
  readonly #items: Omit<JobItemDetails, "kind">[] = [];

  get items(): readonly Omit<JobItemDetails, "kind">[] {
    return this.#items;
  }

  skipped(
    subject: JobItemSubject,
    reason: JobItemReason,
    context?: JobItemContext,
  ) {
    this.#add("skipped", subject, reason, context);
  }

  blocked(
    subject: JobItemSubject,
    reason: JobItemReason,
    context?: JobItemContext,
  ) {
    this.#add("blocked", subject, reason, context);
  }

  failed(
    subject: JobItemSubject,
    reason: JobItemReason,
    context?: JobItemContext,
  ) {
    this.#add("failed", subject, reason, context);
  }

  /** An error stopped the item; only its kind is kept, never its message. */
  threw(subject: JobItemSubject, cause: unknown, context?: JobItemContext) {
    const failure = failureReason(cause);
    this.failed(subject, failure.reason, { ...failure.context, ...context });
  }

  /** Counts by outcome and reason, as saved output keys. */
  counts(): JobOutput {
    const counts: JobOutput = {};
    for (const { outcome, reason } of this.#items) {
      const key = jobItemCountKey(outcome, reason);
      counts[key] = Number(counts[key] ?? 0) + 1;
    }
    return counts;
  }

  #add(
    outcome: JobItemOutcome,
    subject: JobItemSubject,
    reason: JobItemReason,
    context: JobItemContext | undefined,
  ) {
    this.#items.push({
      outcome,
      reason,
      subject,
      ...(context && Object.keys(context).length ? { context } : {}),
    });
  }
}

/** A maintenance run as its task sees it. */
export interface MaintenanceRun {
  /** The run's ID, the cause its system events record. */
  id: string;
  report: JobItemReport;
}

/**
 * Reports each selected row a batch statement did not remove: its recheck
 * found the row no longer eligible, such as one restored in between.
 */
export function reportUnremoved(
  report: JobItemReport,
  type: JobItemSubject["type"],
  selected: readonly { id: string }[],
  removed: readonly { id: string }[],
) {
  const removedIds = new Set(removed.map(({ id }) => id));
  for (const { id } of selected)
    if (!removedIds.has(id)) report.skipped({ id, type }, "noLongerEligible");
}

/**
 * Runs a read that says why an item was left unfinished. The read explains
 * the item; it is not part of the item's work, so when it fails the error is
 * reported and `fallback` stands: it never fails the item or stops the batch.
 */
export async function explainItem<T>(read: () => Promise<T>, fallback: T) {
  try {
    return await read();
  } catch (cause) {
    console.error({ event: "job_item_explanation_failed" }, cause);
    await captureApiError(cause, "job-error");
    return fallback;
  }
}

export function isForeignKeyFailure(cause: unknown) {
  return (
    cause instanceof Error &&
    cause.message.includes("FOREIGN KEY constraint failed")
  );
}

function failureReason(cause: unknown): {
  context?: JobItemContext;
  reason: JobItemReason;
} {
  if (isForeignKeyFailure(cause)) return { reason: "retainedRecords" };
  if (cause instanceof StripeApiError)
    return {
      context: { provider: "stripe", status: cause.status },
      reason: "providerError",
    };
  if (cause instanceof CheckrRequestError)
    return {
      context: { provider: "checkr", status: cause.status },
      reason: "providerError",
    };
  if (cause instanceof PlaidApiError)
    return {
      context: { provider: "plaid", status: cause.status },
      reason: "providerError",
    };
  return { reason: "unexpectedError" };
}

/**
 * Logs a run's items in order, then their tally, as long as the run still
 * holds its lease; null when it has none. Item logs are `info` when skipped,
 * `warn` when blocked, and `error` when failed; the tally takes the level of
 * its most severe item.
 */
export function itemLogStatement(
  database: D1Database,
  job: Pick<JobRow, "dry_run" | "id" | "lease_until">,
  report: JobItemReport,
) {
  if (!report.items.length) return null;
  const dryRun = Boolean(job.dry_run);
  const logged = report.items.slice(0, maxItemLogs);
  const summary = tally(report, report.items.length - logged.length);
  const entries = [
    ...logged.map((item) => ({
      details: { kind: "item", ...item } satisfies JobItemDetails,
      level: itemLevels[item.outcome],
      message: describeJobItem(item, dryRun),
    })),
    {
      details: summary,
      level: itemLevels[severest(report)],
      message: describeJobItemSummary(summary, dryRun),
    },
  ];
  return database
    .prepare(`INSERT INTO job_logs (run_id, occurred_at, level, message, details_json)
    SELECT run.id, ?, json_extract(entry.value, '$.level'),
      json_extract(entry.value, '$.message'), json_extract(entry.value, '$.details')
    FROM json_each(?) AS entry
    JOIN job_runs AS run ON run.id = ? AND run.status = 'running' AND run.lease_until = ?
    ORDER BY entry.key`)
    .bind(
      new Date().toISOString(),
      JSON.stringify(entries),
      job.id,
      job.lease_until,
    );
}

const itemLevels = {
  skipped: "info",
  blocked: "warn",
  failed: "error",
} as const satisfies Record<JobItemOutcome, string>;

function severest(report: JobItemReport): JobItemOutcome {
  const outcomes = new Set(report.items.map(({ outcome }) => outcome));
  if (outcomes.has("failed")) return "failed";
  return outcomes.has("blocked") ? "blocked" : "skipped";
}

function tally(report: JobItemReport, omitted: number): JobItemSummaryDetails {
  const counts = new Map<string, JobItemSummaryDetails["counts"][number]>();
  for (const { outcome, reason } of report.items) {
    const key = jobItemCountKey(outcome, reason);
    const entry = counts.get(key) ?? { count: 0, outcome, reason };
    entry.count += 1;
    counts.set(key, entry);
  }
  return { counts: [...counts.values()], kind: "itemSummary", omitted };
}
