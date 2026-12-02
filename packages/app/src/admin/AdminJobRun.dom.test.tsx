import { expect, it } from "bun:test";
import type { JobRun } from "@balebase/validators/adminJobs";
import { installDom } from "../testing/dom";
import { AdminJobRun } from "./AdminJobRun";

const { mount, respond } = installDom({
  url: "http://localhost:5173/root/jobs",
});

const run: JobRun = {
  runId: "run-1",
  jobId: "purgeRequestedUsers",
  status: "succeeded",
  source: "scheduled",
  dryRun: false,
  requestedBy: null,
  requestedByName: null,
  requestedByEmail: null,
  organizationId: null,
  connectionId: null,
  attempts: 1,
  createdAt: "2026-12-02T16:17:04.000Z",
  startedAt: "2026-12-02T16:17:05.000Z",
  finishedAt: "2026-12-02T16:17:06.000Z",
  availableAt: "2026-12-02T16:17:04.000Z",
  durationMs: 1000,
  error: null,
  errorCode: null,
  output: {
    purged: 0,
    blocked: 2,
    "blocked.retainedRecords": 1,
    "blocked.activeOrganizationMember": 1,
  },
};

const records = [
  {
    table: "activity_events",
    column: "actor_user_id",
    count: 2,
    organizationId: "gone",
    organizationDeletedAt: "2026-11-03T12:36:55.594Z",
    organizationPurgeDueAt: "2026-12-03T12:36:55.594Z",
  },
];

function detail(dryRun: boolean) {
  return {
    run: { ...run, dryRun },
    nextBefore: null,
    logs: [
      {
        id: 1,
        occurredAt: run.finishedAt,
        level: "warn",
        message: "Blocked account former: retained records still reference it.",
        details: {
          kind: "item",
          outcome: "blocked",
          reason: "retainedRecords",
          subject: { id: "former", type: "user" },
          context: { records },
        },
      },
      {
        id: 2,
        occurredAt: run.finishedAt,
        level: "info",
        message: "Job completed.",
        details: { status: "succeeded" },
      },
    ],
  };
}

it("lists why a run left items unfinished and each item's own context", async () => {
  respond(async () => Response.json(detail(false)));
  const { container } = await mount(<AdminJobRun runId="run-1" />);
  const text = container.textContent ?? "";
  expect(text).toContain("Left unfinished");
  expect(
    [...container.querySelectorAll("li")].map((item) => item.textContent),
  ).toContain("1 blocked (retained records still reference it)");
  expect(text).toContain(
    "1 blocked (it is still a member of an active organization)",
  );
  expect(text).toContain(
    "Blocked account former: retained records still reference it.",
  );
  // An item shows only its context; other logs keep all their details.
  const shown = [...container.querySelectorAll("li pre")].map((pre) =>
    JSON.parse(pre.textContent ?? "null"),
  );
  expect(shown).toEqual([{ records }, { status: "succeeded" }]);
});

it("words a dry run's counts as predictions", async () => {
  respond(async () => Response.json(detail(true)));
  const { container } = await mount(<AdminJobRun runId="run-1" />);
  expect(container.textContent).toContain("Would leave unfinished");
  expect(container.textContent).toContain(
    "1 would block (retained records still reference it)",
  );
});
