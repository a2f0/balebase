import { expect, it, spyOn } from "bun:test";
import { PlaidApiError, type PlaidRequest } from "../finance/plaid";
import { encryptToken } from "../finance/plaidCrypto";
import { testRun } from "../testing/jobRun";
import { fixture, now } from "../testing/maintenanceFixture";
import { purgeDeletedOrganizations } from "./organizationPurge";

const key = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)));

/** A deleted organization, due for its purge, with banks still at Plaid. */
async function bankFixture(banks: string[]) {
  const f = fixture();
  f.insertActor();
  f.database.exec(`INSERT INTO organization (id, name, slug, createdAt, deletedAt)
    VALUES ('gone', 'Gone', 'gone', '2026-01-01', '2026-08-01')`);
  for (const id of banks) {
    const token = await encryptToken(`access-${id}`, key, `gone:${id}`);
    f.database
      .query(`INSERT INTO plaid_items (id, organization_id, plaid_item_id,
          access_token_ciphertext, access_token_iv, created_by, created_at, updated_at)
        VALUES (?, 'gone', ?, ?, ?, 'actor', '2026-01-01', '2026-01-01')`)
      .run(id, `plaid-${id}`, token.ciphertext, token.iv);
  }
  const removed: unknown[] = [];
  const answers: (Error | undefined)[] = [];
  const requestPlaid: PlaidRequest = async <T>(
    _env: unknown,
    path: string,
    body: { access_token?: unknown },
  ) => {
    expect(path).toBe("/item/remove");
    removed.push(body.access_token);
    const answer = answers.shift();
    if (answer) throw answer;
    return {} as T;
  };
  const env = { ...f.bindings, PLAID_TOKEN_ENCRYPTION_KEY: key };
  const run = testRun();
  return {
    ...f,
    answers,
    items: () =>
      f.database.query("SELECT id, status FROM plaid_items ORDER BY id").all(),
    organizations: () => f.database.query("SELECT id FROM organization").all(),
    purge: () => purgeDeletedOrganizations(env, run, now, requestPlaid),
    removed,
    run,
    usage: () =>
      f.database
        .query(`SELECT organization_id AS organizationId,
            plaid_item_id AS plaidItemId, removed_at IS NOT NULL AS removed
          FROM plaid_item_usage`)
        .all(),
  };
}

it("removes each bank at Plaid before the purge deletes its token", async () => {
  const f = await bankFixture(["bank-1", "bank-2"]);
  expect(await f.purge()).toEqual({ failed: 0, purged: 1, skipped: 0 });
  expect(f.removed).toEqual(["access-bank-1", "access-bank-2"]);
  expect(f.organizations()).toEqual([]);
  expect(f.items()).toEqual([]);
  expect(f.usage()).toEqual([
    { organizationId: null, plaidItemId: null, removed: 1 },
    { organizationId: null, plaidItemId: null, removed: 1 },
  ]);
});

it("keeps the organization and its token when Plaid refuses, then retries", async () => {
  const f = await bankFixture(["bank-1", "bank-2"]);
  f.answers.push(undefined, new PlaidApiError("Down.", "API_ERROR", 500));
  const error = spyOn(console, "error").mockImplementation(() => {});
  try {
    await expect(f.purge()).rejects.toThrow();
  } finally {
    error.mockRestore();
  }
  expect(f.organizations()).toEqual([{ id: "gone" }]);
  expect(f.items()).toEqual([
    { id: "bank-1", status: "disconnected" },
    { id: "bank-2", status: "disconnecting" },
  ]);
  // The bank the failed run did remove stays on the organization's record.
  expect(
    f.database
      .query(`SELECT root_id, organization_id, actor_type, actor_source,
          causation_type, causation_id
        FROM activity_events WHERE action = 'finance.connection_disconnected'`)
      .all(),
  ).toEqual([
    {
      actor_source: "purgeDeletedOrganizations",
      actor_type: "system",
      causation_id: "run-1",
      causation_type: "job_run",
      organization_id: "gone",
      root_id: "bank-1",
    },
  ]);
  expect(f.run.report.items).toEqual([
    {
      context: { provider: "plaid", status: 500 },
      outcome: "failed",
      reason: "providerError",
      subject: { id: "gone", type: "organization" },
    },
  ]);

  expect(await f.purge()).toEqual({ failed: 0, purged: 1, skipped: 0 });
  // The bank the first run removed is not removed again.
  expect(f.removed).toEqual([
    "access-bank-1",
    "access-bank-2",
    "access-bank-2",
  ]);
  expect(f.organizations()).toEqual([]);
});

it("finishes a removal whose answer was lost, even past a server error", async () => {
  const f = await bankFixture(["bank-1"]);
  f.answers.push(
    new Error("Response lost after removal"),
    new PlaidApiError("Down.", "API_ERROR", 500),
    new PlaidApiError("Unknown token.", "INVALID_ACCESS_TOKEN", 400),
  );
  const error = spyOn(console, "error").mockImplementation(() => {});
  const savedError = () =>
    f.database.query("SELECT error_code AS code FROM plaid_items").get();
  try {
    await expect(f.purge()).rejects.toThrow();
    expect(savedError()).toEqual({ code: "DISCONNECT_FAILED" });
    await expect(f.purge()).rejects.toThrow();
    expect(savedError()).toEqual({ code: "API_ERROR" });
  } finally {
    error.mockRestore();
  }
  expect(f.items()).toEqual([{ id: "bank-1", status: "disconnecting" }]);
  expect(await f.purge()).toEqual({ failed: 0, purged: 1, skipped: 0 });
  expect(f.usage()).toMatchObject([{ removed: 1 }]);
});

it("never takes a token Plaid refuses from the start as a removed bank", async () => {
  const f = await bankFixture(["bank-1"]);
  const refusal = () =>
    new PlaidApiError("Wrong environment.", "INVALID_ACCESS_TOKEN", 400);
  f.answers.push(
    new PlaidApiError("Plaid is not configured.", "NOT_CONFIGURED", 503),
    refusal(),
    refusal(),
  );
  const error = spyOn(console, "error").mockImplementation(() => {});
  try {
    for (let attempt = 0; attempt < 3; attempt++)
      await expect(f.purge()).rejects.toThrow();
  } finally {
    error.mockRestore();
  }
  expect(f.organizations()).toEqual([{ id: "gone" }]);
  expect(f.items()).toEqual([{ id: "bank-1", status: "active" }]);
});

it("keeps an organization whose bank token cannot be read, but removes its other banks", async () => {
  const f = await bankFixture(["bank-1", "bank-2"]);
  f.database.exec(
    "UPDATE plaid_items SET access_token_ciphertext = 'AAAA' WHERE id = 'bank-1'",
  );
  const error = spyOn(console, "error").mockImplementation(() => {});
  try {
    await expect(f.purge()).rejects.toThrow();
  } finally {
    error.mockRestore();
  }
  expect(f.removed).toEqual(["access-bank-2"]);
  expect(f.organizations()).toEqual([{ id: "gone" }]);
  expect(f.items()).toEqual([
    { id: "bank-1", status: "active" },
    { id: "bank-2", status: "disconnected" },
  ]);
  expect(f.run.report.items).toEqual([
    {
      outcome: "failed",
      reason: "unexpectedError",
      subject: { id: "gone", type: "organization" },
    },
  ]);
});

it("purges an organization whose bank is already gone at Plaid", async () => {
  const f = await bankFixture(["bank-1"]);
  f.answers.push(new PlaidApiError("Gone.", "ITEM_NOT_FOUND", 400));
  expect(await f.purge()).toEqual({ failed: 0, purged: 1, skipped: 0 });
  expect(f.usage()).toMatchObject([{ removed: 1 }]);
});

it("leaves an organization whose bank is still being disconnected", async () => {
  const f = await bankFixture(["bank-1"]);
  f.database.exec(`UPDATE plaid_items SET status = 'disconnecting',
    disconnect_lease_until = '2999-01-01T00:00:00.000Z'`);
  expect(await f.purge()).toEqual({ failed: 0, purged: 0, skipped: 1 });
  expect(f.removed).toEqual([]);
  expect(f.run.report.items).toEqual([
    {
      outcome: "skipped",
      reason: "claimedElsewhere",
      subject: { id: "gone", type: "organization" },
    },
  ]);
});

it("does not disconnect the banks of an organization restored first", async () => {
  const f = await bankFixture(["bank-1"]);
  f.hooks.before(
    /^UPDATE plaid_items SET status = 'disconnecting'/,
    () => {
      f.database.exec("UPDATE organization SET deletedAt = NULL");
    },
    { method: "batch" },
  );
  expect(await f.purge()).toEqual({ failed: 0, purged: 0, skipped: 1 });
  expect(f.removed).toEqual([]);
  expect(f.items()).toEqual([{ id: "bank-1", status: "active" }]);
  expect(f.run.report.items).toMatchObject([{ reason: "restored" }]);
});
