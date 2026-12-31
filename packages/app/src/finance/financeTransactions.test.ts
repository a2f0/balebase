import { describe, expect, it } from "bun:test";
import type { FinanceFilters } from "@balebase/client-sdk";
import { financeTransaction as transaction } from "./financeFixture";
import {
  reportTransactions,
  searchTransactions,
  sortTransactions,
  toggleFinanceAccount,
} from "./financeTransactions";

describe("finance account selection", () => {
  it("adds an unselected account without changing the others", () => {
    expect(toggleFinanceAccount([], "checking")).toEqual(["checking"]);
    expect(toggleFinanceAccount(["checking"], "savings")).toEqual([
      "checking",
      "savings",
    ]);
  });

  it("removes a selected account without changing the others", () => {
    expect(
      toggleFinanceAccount(["checking", "savings", "card"], "savings"),
    ).toEqual(["checking", "card"]);
    expect(toggleFinanceAccount(["checking"], "checking")).toEqual([]);
  });
});

describe("report transactions", () => {
  const category = {
    id: "meals-id",
    name: "Meals",
    slug: "meals",
    transactionCount: 0,
    transactionCountsByYear: [],
  };
  const filters: FinanceFilters = {
    accountIds: [],
    categorySlug: "meals",
    name: null,
    uncategorized: false,
    year: null,
  };
  const meals = { expenseCategoryId: "meals-id" };
  const rows = [
    transaction("before", { ...meals, transactionDate: "2026-07-31" }),
    transaction("first", { ...meals, transactionDate: "2026-08-01" }),
    transaction("refund", {
      ...meals,
      amount: -4,
      transactionDate: "2026-08-10",
    }),
    transaction("transfer", {
      ...meals,
      categoryPrimary: "TRANSFER_OUT",
      transactionDate: "2026-08-11",
    }),
    transaction("pending", {
      ...meals,
      pending: true,
      transactionDate: "2026-08-12",
    }),
    transaction("unassigned", { transactionDate: "2026-08-13" }),
    transaction("unassigned-transfer", {
      categoryPrimary: "LOAN_PAYMENTS",
      transactionDate: "2026-08-14",
    }),
    transaction("last", { ...meals, transactionDate: "2026-08-31" }),
    transaction("after", { ...meals, transactionDate: "2026-09-01" }),
  ];
  const august = { from: "2026-08-01", to: "2026-08-31" };
  const listed = (
    overrides: Partial<FinanceFilters>,
    range: { from: string | null; to: string | null },
  ) =>
    reportTransactions(rows, { ...filters, ...overrides }, range, [
      category,
    ]).map(({ id }) => id);

  it("lists what a category's total counts, both dates included", () => {
    expect(listed({}, august)).toEqual(["last", "transfer", "refund", "first"]);
    expect(listed({}, { from: null, to: "2026-08-01" })).toEqual([
      "first",
      "before",
    ]);
    expect(listed({}, { from: "2026-08-31", to: null })).toEqual([
      "after",
      "last",
    ]);
  });

  it("lists uncategorized expenses, and nothing for an unknown category", () => {
    const uncategorized = { categorySlug: null, uncategorized: true };
    expect(listed(uncategorized, august)).toEqual(["unassigned"]);
    expect(listed({ categorySlug: "renamed" }, august)).toEqual([]);
  });
});

describe("transaction search", () => {
  it("matches substrings of displayed payees and original bank descriptions, ignoring case", () => {
    const rows = [
      transaction("cafe", {
        merchantName: "ÉSPRESSO Café",
        name: "CARD PURCHASE 123",
      }),
      transaction("bank", { name: "LOCAL CAFÉ 456" }),
      transaction("other", { merchantName: "Market", name: "GROCER 789" }),
    ];
    expect(searchTransactions(rows, "éSpRe").map(({ id }) => id)).toEqual([
      "cafe",
    ]);
    expect(searchTransactions(rows, "CAFÉ").map(({ id }) => id)).toEqual([
      "cafe",
      "bank",
    ]);
    expect(searchTransactions(rows, "purchase 12").map(({ id }) => id)).toEqual(
      ["cafe"],
    );
    expect(searchTransactions(rows, "missing")).toEqual([]);
  });

  it("treats punctuation and whitespace literally and leaves empty queries unchanged", () => {
    const rows = [
      transaction("literal", { name: "Shop*?[x]." }),
      transaction("plain", { name: "ShopABCxZ" }),
    ];
    for (const query of ["*", "?", "[x]", "."]) {
      expect(searchTransactions(rows, query).map(({ id }) => id)).toEqual([
        "literal",
      ]);
    }
    expect(searchTransactions(rows, " Shop")).toEqual([]);
    expect(searchTransactions(rows, "")).toEqual(rows);
  });
});

describe("transaction sorting", () => {
  const rows = [
    transaction("e", { name: "aLPHA", transactionDate: "2026-01-02" }),
    transaction("b", { name: "beta" }),
    transaction("c", {
      merchantName: "ALPHA",
      name: "ZZZ BANK DESCRIPTION",
      transactionDate: "2026-01-03",
    }),
    transaction("z", { name: "ÉCLAIR", transactionDate: "2026-01-02" }),
    transaction("d", { name: "alpha", transactionDate: "2026-01-03" }),
    transaction("y", { name: "éclair", transactionDate: "2026-01-03" }),
  ];

  it("preserves the newest-first date and descending ID order", () => {
    expect(sortTransactions(rows, "newest").map(({ id }) => id)).toEqual([
      "y",
      "d",
      "c",
      "z",
      "e",
      "b",
    ]);
  });

  it("sorts displayed names case-insensitively in both directions with newest-first ties", () => {
    expect(sortTransactions(rows, "payee").map(({ id }) => id)).toEqual([
      "d",
      "c",
      "e",
      "b",
      "y",
      "z",
    ]);
    expect(sortTransactions(rows, "-payee").map(({ id }) => id)).toEqual([
      "y",
      "z",
      "b",
      "d",
      "c",
      "e",
    ]);
  });

  it("does not mutate the cached array or transaction records", () => {
    const cached = rows.map((row) => Object.freeze({ ...row }));
    const original = [...cached];
    Object.freeze(cached);
    searchTransactions(cached, "alpha");
    sortTransactions(cached, "newest");
    sortTransactions(cached, "payee");
    sortTransactions(cached, "-payee");
    expect(cached).toEqual(original);
  });
});
