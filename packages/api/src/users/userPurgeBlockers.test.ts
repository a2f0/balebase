import { expect, it, spyOn } from "bun:test";
import { maintenanceDryRuns } from "../jobs/maintenance";
import { createTestDatabase } from "../testing/database";
import { testRun } from "../testing/jobRun";
import { fixture, now } from "../testing/maintenanceFixture";
import { purgeRequestedUsers } from "./userDeletion";
import { userRetainingColumns } from "./userPurgeBlockers";

const key = ({ column, table }: { column: string; table: string }) =>
  `${table}.${column}`;

it("lists every column that keeps a user with a restrictive foreign key", () => {
  const database = createTestDatabase();
  try {
    const restrictive = database
      .query<{ column: string; table: string }, []>(
        `SELECT m.name AS "table", p."from" AS "column"
         FROM sqlite_master AS m JOIN pragma_foreign_key_list(m.name) AS p
         WHERE m.type = 'table' AND p."table" = 'user'
           AND p.on_delete NOT IN ('CASCADE', 'SET NULL', 'SET DEFAULT')`,
      )
      .all();
    expect(userRetainingColumns.map(key).sort()).toEqual(
      restrictive.map(key).sort(),
    );
  } finally {
    database.close();
  }
});

/** An account requested long ago whose deleted organization keeps its activity. */
function formerOwner() {
  const f = fixture();
  f.insertActor();
  f.insertUser("former", "2026-08-01");
  f.database.exec(`
    INSERT INTO organization (id, name, slug, createdAt, deletedAt)
    VALUES ('gone', 'Gone', 'gone', '2026-01-01', '2026-09-20T00:00:00.000Z');
    INSERT INTO member (id, organizationId, userId, role, createdAt)
    VALUES ('membership', 'gone', 'former', 'owner', '2026-01-01');`);
  const event = f.database.query(`INSERT INTO activity_events
    (organization_id, root_type, root_id, root_label, subject_type, subject_id,
     action, actor_user_id, actor_name, actor_email, occurred_at, details)
    VALUES ('gone', 'organization', 'gone', 'Gone', 'organization', 'gone',
     ?, 'former', 'Former', 'former@example.com', '2026-09-20', '{}')`);
  event.run("organization.updated");
  event.run("organization.deletion_requested");
  return f;
}

const retained = {
  context: {
    records: [
      {
        table: "activity_events",
        column: "actor_user_id",
        count: 2,
        organizationId: "gone",
        organizationDeletedAt: "2026-09-20T00:00:00.000Z",
        organizationPurgeDueAt: "2026-10-20T00:00:00.000Z",
      },
    ],
  },
  outcome: "blocked",
  reason: "retainedRecords",
  subject: { id: "former", type: "user" },
} as const;

it("logs which retained records keep an account and when their organization's purge removes them", async () => {
  const f = formerOwner();
  const run = await f.requestRun("purgeRequestedUsers");
  await f.deliver(run.id);
  const detail = (await (await f.request(`/jobs/runs/${run.id}`)).json()) as {
    logs: { details: unknown; level: string; message: string }[];
    run: { output: unknown; status: string };
  };
  expect(detail.run).toMatchObject({
    output: { blocked: 1, "blocked.retainedRecords": 1, purged: 0 },
    status: "succeeded",
  });
  expect(detail.logs.slice(-3)).toMatchObject([
    {
      details: { kind: "item", ...retained },
      level: "warn",
      message: "Blocked account former: retained records still reference it.",
    },
    {
      details: {
        counts: [{ count: 1, outcome: "blocked", reason: "retainedRecords" }],
        kind: "itemSummary",
        omitted: 0,
      },
      level: "warn",
      message:
        "1 item(s) were left unfinished: 1 blocked (retained records still reference it).",
    },
    { message: "Job completed." },
  ]);
});

it("still blocks an account and purges the next when reading why fails", async () => {
  const f = formerOwner();
  f.insertUser("free", "2026-08-01");
  f.hooks.before(
    "json_group_array",
    () => {
      throw new Error("D1 is unavailable.");
    },
    { method: "first" },
  );
  const run = testRun();
  const error = spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(await purgeRequestedUsers(f.bindings, run, now)).toEqual({
      blocked: 1,
      purged: 1,
    });
  } finally {
    error.mockRestore();
  }
  expect(run.report.items).toEqual([
    {
      outcome: "blocked",
      reason: "retainedRecords",
      subject: { id: "former", type: "user" },
    },
  ]);
});

it("predicts the same retained records in a dry run", async () => {
  const f = formerOwner();
  const run = testRun("dry");
  expect(await maintenanceDryRuns(f.bindings).purgeRequestedUsers(run)).toEqual(
    { eligible: 1, wouldBlock: 1, wouldPurge: 0 },
  );
  expect(run.report.items).toEqual([retained]);
});
