import { expect, it, spyOn } from "bun:test";
import { StripeApiError } from "../billing/stripe";
import { CheckrRequestError } from "../employeeForms/checkr";
import { PlaidApiError } from "../finance/plaid";
import { fixture } from "../testing/maintenanceFixture";
import {
  explainItem,
  itemLogStatement,
  JobItemReport,
  reportUnremoved,
} from "./jobItems";
import { claimJob } from "./jobRuns";
import { runMaintenanceJob } from "./maintenance";

/** A claimed run of a maintenance job, ready for `runMaintenanceJob`. */
async function claimedRun() {
  const f = fixture();
  f.insertActor();
  const queued = await f.requestRun("purgeStripeWebhookReceipts");
  const job = await claimJob(f.bindings.DB, queued.id);
  if (!job) throw new Error("The run was not claimed.");
  const logs = () =>
    f.database
      .query<
        { details_json: string; level: string; message: string },
        [string]
      >(
        "SELECT level, message, details_json FROM job_logs WHERE run_id = ? ORDER BY id",
      )
      .all(job.id);
  const saved = () =>
    f.database
      .query<{ output_json: string | null; status: string }, [string]>(
        "SELECT status, output_json FROM job_runs WHERE id = ?",
      )
      .get(job.id);
  return { f, job, logs, saved };
}

it("keeps only the kind of a thrown error, never its message", () => {
  const report = new JobItemReport();
  const subject = { id: "item", type: "user" } as const;
  report.threw(subject, new Error("FOREIGN KEY constraint failed: secret"));
  report.threw(subject, new StripeApiError("card 4242 declined", 402));
  report.threw(subject, new CheckrRequestError("ssn rejected", 422, "ssn"));
  report.threw(
    subject,
    new PlaidApiError("secret token refused", "INVALID_ACCESS_TOKEN", 400),
  );
  report.threw(subject, new Error("token=secret"), { attempt: 2 });
  expect(report.items.map(({ context, reason }) => [reason, context])).toEqual([
    ["retainedRecords", undefined],
    ["providerError", { provider: "stripe", status: 402 }],
    ["providerError", { provider: "checkr", status: 422 }],
    ["providerError", { provider: "plaid", status: 400 }],
    ["unexpectedError", { attempt: 2 }],
  ]);
  expect(JSON.stringify(report.items)).not.toContain("secret");
  expect(report.counts()).toEqual({
    "failed.providerError": 3,
    "failed.retainedRecords": 1,
    "failed.unexpectedError": 1,
  });
});

it("falls back when the read that explains an item fails", async () => {
  const error = spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(await explainItem(async () => "restored", "unknown")).toBe(
      "restored",
    );
    expect(
      await explainItem(async () => {
        throw new Error("D1 is unavailable.");
      }, "unknown"),
    ).toBe("unknown");
  } finally {
    error.mockRestore();
  }
});

it("reports each selected row a batch did not remove", () => {
  const report = new JobItemReport();
  reportUnremoved(
    report,
    "inbound_email",
    [{ id: "kept" }, { id: "gone" }],
    [{ id: "gone" }],
  );
  expect(report.items).toEqual([
    {
      outcome: "skipped",
      reason: "noLongerEligible",
      subject: { id: "kept", type: "inbound_email" },
    },
  ]);
});

it("saves item counts and logs items before a failed run completes", async () => {
  const { f, job, logs, saved } = await claimedRun();
  const error = spyOn(console, "error").mockImplementation(() => {});
  try {
    await runMaintenanceJob(f.bindings.DB, job, async ({ report }) => {
      report.skipped({ id: "a", type: "deleted_file" }, "claimedElsewhere");
      report.threw({ id: "b", type: "deleted_file" }, new Error("boom"));
      throw new Error("boom");
    });
  } finally {
    error.mockRestore();
  }
  expect(saved()).toEqual({
    output_json: JSON.stringify({
      "skipped.claimedElsewhere": 1,
      "failed.unexpectedError": 1,
    }),
    status: "failed",
  });
  expect(logs().slice(-4)).toEqual([
    {
      details_json: JSON.stringify({
        kind: "item",
        outcome: "skipped",
        reason: "claimedElsewhere",
        subject: { id: "a", type: "deleted_file" },
      }),
      level: "info",
      message:
        "Skipped queued file a: another run, request, or upload was still handling it.",
    },
    expect.objectContaining({
      level: "error",
      message: "Failed queued file b: an unexpected error stopped it.",
    }),
    expect.objectContaining({
      level: "error",
      message:
        "2 item(s) were left unfinished: 1 skipped (another run, request, or upload was still handling it); 1 failed (an unexpected error stopped it).",
    }),
    expect.objectContaining({
      message: "Job failed; some work may have completed.",
    }),
  ]);
});

it("logs at most 200 items one by one and counts the rest in the tally", async () => {
  const { f, job, logs } = await claimedRun();
  const report = new JobItemReport();
  for (let index = 0; index < 205; index += 1)
    report.blocked({ id: `user-${index}`, type: "user" }, "retainedRecords");
  await itemLogStatement(f.bindings.DB, job, report)?.run();
  const items = logs().filter(({ details_json }) =>
    details_json.includes('"kind":"item"'),
  );
  expect(items).toHaveLength(200);
  expect(items.at(-1)?.message).toBe(
    "Blocked account user-199: retained records still reference it.",
  );
  expect(JSON.parse(logs().at(-1)?.details_json ?? "{}")).toEqual({
    counts: [{ count: 205, outcome: "blocked", reason: "retainedRecords" }],
    kind: "itemSummary",
    omitted: 5,
  });
});

it("logs nothing for a run that lost its lease, and words a dry run's items as predictions", async () => {
  const { f, job, logs } = await claimedRun();
  const report = new JobItemReport();
  report.blocked({ id: "admin", type: "user" }, "protectedAccount");
  const before = logs().length;
  await itemLogStatement(
    f.bindings.DB,
    { ...job, lease_until: "2000-01-01T00:00:00.000Z" },
    report,
  )?.run();
  expect(logs()).toHaveLength(before);
  await itemLogStatement(f.bindings.DB, { ...job, dry_run: 1 }, report)?.run();
  expect(
    logs()
      .slice(-2)
      .map(({ message }) => message),
  ).toEqual([
    "Would block account admin: admin and system accounts are never purged.",
    "1 item(s) would be left unfinished: 1 would block (admin and system accounts are never purged).",
  ]);
  expect(itemLogStatement(f.bindings.DB, job, new JobItemReport())).toBeNull();
});
