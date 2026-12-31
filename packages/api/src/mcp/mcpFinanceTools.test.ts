import { expect, it } from "bun:test";
import { createApiKeyFixture } from "../testing/apiKeyFixture";

type Fixture = Awaited<ReturnType<typeof createApiKeyFixture>>;

interface Listing {
  transactions: { amount: number; id: string }[];
}
interface Report {
  currencies: {
    categories: {
      id: string | null;
      total: number;
      transactionCount: number;
    }[];
  }[];
}
interface Rule {
  id: string;
  matchType: string;
  payeeName: string;
  uncategorizedCount: number;
}

/** Calls tools as one key, returning the parsed JSON or the tool's error. */
function caller(fixture: Fixture, token: string) {
  return async <T = unknown>(name: string, args: unknown = {}) => {
    const result = await fixture.callTool<{
      content: Array<{ text: string }>;
      isError?: boolean;
    }>(token, name, args);
    const text = result.content[0]?.text ?? "";
    if (result.isError) throw new Error(text);
    return (text === "Done." ? text : JSON.parse(text)) as T;
  };
}

async function financeFixture() {
  const fixture = await createApiKeyFixture();
  const { database, organizationId, userId } = fixture;
  const at = "2026-08-31T12:00:00.000Z";
  database
    .query(
      `INSERT INTO plaid_items
         (id, organization_id, plaid_item_id, access_token_ciphertext,
          access_token_iv, institution_name, status, created_by, created_at,
          updated_at)
       VALUES ('item', ?, 'plaid-item', '', '', 'Example bank', 'active', ?, ?, ?)`,
    )
    .run(organizationId, userId, at, at);
  database
    .query(
      `INSERT INTO plaid_accounts
         (id, plaid_account_id, organization_id, plaid_item_record_id, name,
          type, updated_at)
       VALUES ('account', 'plaid-account', ?, 'item', 'Operating',
               'depository', ?)`,
    )
    .run(organizationId, at);
  const rows: [string, string, number, string, number][] = [
    ["july", "Shell", 80, "2026-07-31", 0],
    ["first", "Shell", 100, "2026-08-01", 0],
    ["refund", "Shell", -20, "2026-08-31", 0],
    ["pending", "Shell", 40, "2026-08-18", 1],
    ["september", "Shell", 60, "2026-09-01", 0],
    ["lunch", "Cafe", 15, "2026-08-10", 0],
  ];
  for (const [id, name, amount, date, pending] of rows) {
    database
      .query(
        `INSERT INTO plaid_transactions
           (id, plaid_transaction_id, organization_id, plaid_item_record_id,
            account_record_id, name, amount, currency_code, transaction_date,
            pending, source_status, updated_at)
         VALUES (?, ?, ?, 'item', 'account', ?, ?, 'USD', ?, ?, 'active', ?)`,
      )
      .run(id, `plaid-${id}`, organizationId, name, amount, date, pending, at);
  }
  const read = await fixture.createKey("read");
  const write = await fixture.createKey("write");
  return {
    read: caller(fixture, read.token),
    write: caller(fixture, write.token),
  };
}

async function fuelRule(write: ReturnType<typeof caller>) {
  const { category } = await write<{ category: { id: string; slug: string } }>(
    "create_expense_category",
    { name: "Fuel" },
  );
  const created = await write<{ applied: number; rule: Rule }>(
    "create_categorization_rule",
    {
      applyToExisting: false,
      categoryId: category.id,
      matchType: "exact",
      payeeName: "Shell",
    },
  );
  return { category, created };
}

it("lists the transactions behind each expense report total", async () => {
  const { read, write } = await financeFixture();
  const { category, created } = await fuelRule(write);
  await write("apply_categorization_rule", { id: created.rule.id });

  const august = { from: "2026-08-01", to: "2026-08-31" };
  const report = await read<Report>("get_expense_report", august);
  const totals = report.currencies[0]?.categories ?? [];
  const behind = async (filter: Record<string, string>) =>
    (
      await read<Listing>("get_finance_overview", {
        ...august,
        ...filter,
        posted: "true",
      })
    ).transactions;

  const fuel = await behind({ category: category.slug });
  expect(fuel.map(({ id }) => id)).toEqual(["refund", "first"]);
  expect(totals.find(({ id }) => id === category.id)).toMatchObject({
    total: fuel.reduce((sum, { amount }) => sum + amount, 0),
    transactionCount: fuel.length,
  });
  const uncategorized = await behind({ uncategorized: "true" });
  expect(uncategorized.map(({ id }) => id)).toEqual(["lunch"]);
  expect(totals.find(({ id }) => id === null)).toMatchObject({
    total: 15,
    transactionCount: 1,
  });
  await expect(
    read("get_finance_overview", { from: "2026-09-01", to: "2026-08-01" }),
  ).rejects.toThrow("Invalid transaction filters.");
});

it("manages categorization rules with a write key", async () => {
  const { read, write } = await financeFixture();
  const { category, created } = await fuelRule(write);
  expect(created).toMatchObject({
    applied: 0,
    rule: { payeeName: "Shell", uncategorizedCount: 5 },
  });
  const { id } = created.rule;
  expect(await write("apply_categorization_rule", { id })).toEqual({
    applied: 5,
  });
  await write("update_categorization_rule", {
    categoryId: category.id,
    id,
    matchType: "startsWith",
    payeeName: "Caf",
  });
  const listed = await read<{ rules: Rule[] }>("list_categorization_rules");
  expect(listed.rules).toMatchObject([
    { id, matchType: "startsWith", payeeName: "Caf", uncategorizedCount: 1 },
  ]);
  await expect(read("delete_categorization_rule", { id })).rejects.toThrow();
  expect(await write("delete_categorization_rule", { id })).toBe("Done.");
  expect(await read("list_categorization_rules")).toEqual({ rules: [] });
});

it("reads a connection and account and changes daily sync", async () => {
  const { read, write } = await financeFixture();
  const daily = async () =>
    (
      await read<{ connection: { dailySync: boolean } }>(
        "get_finance_connection",
        { id: "item" },
      )
    ).connection.dailySync;
  const before = await daily();
  expect(
    await write("update_finance_sync_settings", {
      dailySync: !before,
      id: "item",
    }),
  ).toEqual({ dailySync: !before });
  expect(await daily()).toBe(!before);
  expect(
    await read<{ recentTransactions: unknown[] }>("get_finance_account", {
      id: "account",
    }),
  ).toMatchObject({ connection: { id: "item" } });
});
