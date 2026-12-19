import { expect, it } from "bun:test";
import type { AdminPlaidUsage } from "@balebase/validators/adminPlaidUsage";
import { testBindings } from "../testing/bindings";
import { toD1 } from "../testing/d1";
import { applyMigrations, createTestDatabase } from "../testing/database";
import { requester } from "../testing/http";
import { seedOrganization, seedUser } from "../testing/seed";
import { testApp } from "../testing/session";
import type { Bindings } from "../types";
import { adminPlaidUsage, recentMonths } from "./adminPlaidUsage";

type Database = ReturnType<typeof createTestDatabase>;

function connect(
  database: Database,
  id: string,
  organizationId: string,
  createdAt: string,
  status = "active",
) {
  database
    .query(`INSERT INTO plaid_items (id, organization_id, plaid_item_id,
        access_token_ciphertext, access_token_iv, status, created_by, created_at, updated_at)
      VALUES (?, ?, ?, 'c', 'iv', ?, 'user-1', ?, ?)`)
    .run(id, organizationId, `plaid-${id}`, status, createdAt, createdAt);
}

function disconnect(database: Database, id: string, at: string) {
  database
    .query(
      "UPDATE plaid_items SET status = 'disconnected', disconnected_at = ? WHERE id = ?",
    )
    .run(at, id);
}

function fixture(overrides: Partial<Bindings> = {}) {
  const database = createTestDatabase();
  seedUser(database, { id: "user-1" });
  for (const id of ["org-a", "org-b"]) seedOrganization(database, { id });
  const send = requester(
    testApp({ "/": adminPlaidUsage }, { role: "admin" }),
    testBindings({ DB: toD1(database), ...overrides }),
  );
  return {
    database,
    async read() {
      const { body, status } = await send<AdminPlaidUsage>("GET", "/");
      expect(status).toBe(200);
      return body;
    },
  };
}

it("bills each connection for every month it existed in", async () => {
  const f = fixture();
  const [current, previous, before] = recentMonths(new Date());
  if (!previous || !before) throw new Error("Missing months.");
  connect(f.database, "old", "org-a", before.start);
  // Removed as last month began, so last month is still billed in full.
  disconnect(f.database, "old", previous.start);
  connect(f.database, "kept", "org-a", previous.start);
  connect(f.database, "failing", "org-b", current.start, "error");
  // Removed this month: billed now, but not next month.
  connect(f.database, "left", "org-a", previous.start);
  disconnect(f.database, "left", current.start);

  const usage = await f.read();
  expect(usage.months).toHaveLength(12);
  expect(usage.months.slice(0, 4)).toEqual([
    { items: 3, month: current.month },
    { items: 3, month: previous.month },
    { items: 1, month: before.month },
    { items: 0, month: recentMonths(new Date())[3]?.month ?? "" },
  ]);
  expect(usage.totals).toEqual({
    deleted: 0,
    failing: 1,
    items: 3,
    live: 2,
    organizations: 2,
    unremoved: 0,
  });
  expect(usage.organizations).toEqual([
    {
      deletedAt: null,
      failing: 0,
      id: "org-a",
      items: 2,
      live: 1,
      name: "org-a",
      unremoved: 0,
    },
    {
      deletedAt: null,
      failing: 1,
      id: "org-b",
      items: 1,
      live: 1,
      name: "org-b",
      unremoved: 0,
    },
  ]);
});

it("keeps billing a connection deleted without removing it at Plaid", async () => {
  const f = fixture();
  connect(f.database, "leaked", "org-a", "2026-01-01T00:00:00.000Z");
  connect(f.database, "removed", "org-a", "2026-01-01T00:00:00.000Z");
  disconnect(f.database, "removed", "2026-02-01T00:00:00.000Z");
  f.database.exec("DELETE FROM organization WHERE id = 'org-a'");
  for (const id of ["busy-1", "busy-2"])
    connect(f.database, id, "org-b", "2026-01-01T00:00:00.000Z");

  const usage = await f.read();
  expect(usage.totals).toMatchObject({ items: 3, live: 3, unremoved: 1 });
  // First despite having fewer connections, so the limit cannot hide it.
  expect(usage.organizations).toMatchObject([
    { id: "org-a", items: 1, name: null, unremoved: 1 },
    { id: "org-b", items: 2, name: "org-b", unremoved: 0 },
  ]);
  expect(
    f.database
      .query(
        "SELECT connection_id, plaid_item_id FROM plaid_item_usage WHERE deleted_at IS NOT NULL",
      )
      .all(),
  ).toEqual([{ connection_id: "leaked", plaid_item_id: "plaid-leaked" }]);
});

it("keeps only the billed months of a deleted connection", async () => {
  const f = fixture();
  const [current, previous] = recentMonths(new Date());
  if (!previous) throw new Error("Missing months.");
  const within = (start: string) => `${start.slice(0, 7)}-01T09:30:15.250Z`;
  connect(f.database, "deleted", "org-a", within(previous.start));
  disconnect(f.database, "deleted", within(current.start));
  f.database.exec("DELETE FROM plaid_items WHERE id = 'deleted'");

  const row = f.database
    .query<Record<string, string | null>, []>("SELECT * FROM plaid_item_usage")
    .get();
  expect(row).toEqual({
    connected_at: previous.start,
    connection_id: expect.stringMatching(/^[0-9a-f]{32}$/),
    deleted_at: null,
    organization_id: null,
    plaid_item_id: null,
    removed_at: current.start,
  });
  const usage = await f.read();
  expect(usage.months.slice(0, 3).map(({ items }) => items)).toEqual([1, 1, 0]);
  expect(usage.organizations).toEqual([]);
  expect(usage.totals).toEqual({
    deleted: 1,
    failing: 0,
    items: 1,
    live: 0,
    organizations: 0,
    unremoved: 0,
  });
});

it("reads the configured rate, and none when it is not a price", async () => {
  expect(await fixture().read()).toMatchObject({
    environment: "sandbox",
    monthlyRate: null,
    organizations: [],
    totals: { items: 0, organizations: 0 },
  });
  for (const [value, monthlyRate] of [
    ["0.30", 0.3],
    ["0", 0],
    ["", null],
    ["-1", null],
    ["free", null],
  ] as const) {
    const f = fixture({
      PLAID_ENV: "production",
      PLAID_TRANSACTIONS_MONTHLY_USD: value,
    });
    expect(await f.read()).toMatchObject({
      environment: "production",
      monthlyRate,
    });
  }
});

it("counts months across a year's end in UTC", () => {
  const months = recentMonths(new Date("2027-01-31T23:30:00-05:00"));
  expect(months[0]).toEqual({
    end: "2027-03-01T00:00:00.000Z",
    month: "2027-02",
    start: "2027-02-01T00:00:00.000Z",
  });
  expect(months[2]?.month).toBe("2026-12");
  expect(months.at(-1)?.month).toBe("2026-03");
});

/** Removable once production has applied 0110 (CONTRIBUTING.md, Database). */
it("records the connections that existed before usage was kept", () => {
  const database = createTestDatabase({ before: "0110" });
  seedUser(database, { id: "user-1" });
  seedOrganization(database, { id: "org-a" });
  connect(database, "live", "org-a", "2026-10-17T00:00:00.000Z");
  connect(database, "left", "org-a", "2026-10-17T00:00:00.000Z");
  disconnect(database, "left", "2026-11-01T00:00:00.000Z");
  applyMigrations(database, { from: "0110" });
  expect(
    database
      .query("SELECT * FROM plaid_item_usage ORDER BY connection_id")
      .all(),
  ).toEqual([
    {
      connected_at: "2026-10-17T00:00:00.000Z",
      connection_id: "left",
      deleted_at: null,
      organization_id: "org-a",
      plaid_item_id: null,
      removed_at: "2026-11-01T00:00:00.000Z",
    },
    {
      connected_at: "2026-10-17T00:00:00.000Z",
      connection_id: "live",
      deleted_at: null,
      organization_id: "org-a",
      plaid_item_id: "plaid-live",
      removed_at: null,
    },
  ]);
});
