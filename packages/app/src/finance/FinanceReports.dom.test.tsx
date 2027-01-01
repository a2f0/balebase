import { beforeEach, describe, expect, it } from "bun:test";
import type {
  ExpenseReport,
  FinanceTransaction,
} from "@balebase/validators/finance";
import { act } from "react";
import { installDom } from "../testing/dom";
import { IntersectionObserverFixture } from "../testing/intersectionObserver";
import { presetRange } from "./expenseReport";
import { createFinanceDomHarness, isFeed } from "./financeDomFixture";
import {
  financeData as data,
  financeDomTransaction as transaction,
} from "./financeFixture";

const installed = installDom({
  url: "http://localhost:5173/finance/reports",
  globals: () => ({
    IntersectionObserver: IntersectionObserverFixture,
  }),
});
const { link, window: dom } = installed;
const finance = createFinanceDomHarness(installed);
const {
  click,
  follow,
  mountFinance,
  moneyTotals,
  respond,
  rowNames,
  searchHistory,
} = finance;

const thisMonth = presetRange("this-month", new Date()).from ?? "";
const lastMonth = presetRange("last-month", new Date()).to ?? "";
const mealsPath = "/finance/reports/category/meals";
const uncategorizedPath = "/finance/reports/category/uncategorized";

let transactions: FinanceTransaction[];
let reports: string[];
let feeds: number;
/** What a category save waits for before the server has it. */
let saving: Promise<void> | undefined;

/** What the API totals: the fixture's rows need not add up to it. */
const report: ExpenseReport = {
  currencies: [
    {
      categories: [
        { id: "meals", name: "Meals", total: 25, transactionCount: 2 },
        { id: "gone", name: "Made elsewhere", total: 9, transactionCount: 1 },
        { id: null, name: "Uncategorized", total: 7, transactionCount: 1 },
      ],
      currency: "USD",
      excludedTransfers: { total: 0, transactionCount: 0 },
      total: 41,
      transactionCount: 4,
    },
  ],
  from: null,
  to: null,
};

function respondWithReport() {
  respond(async (url, init) => {
    if (url.pathname.endsWith("/reports/expenses")) {
      reports.push(url.search);
      return Response.json(report);
    }
    if (init?.method === "PUT") {
      await saving;
      const { categoryId, transactionIds } = JSON.parse(String(init.body));
      transactions = transactions.map((row) =>
        transactionIds.includes(row.id)
          ? { ...row, expenseCategoryId: categoryId }
          : row,
      );
      return Response.json({ expenseCategoryId: categoryId });
    }
    if (isFeed(url)) feeds++;
    return Response.json({ ...data, transactions });
  });
}

/** Gives a listed transaction the Meals category, as its picker does. */
async function assignMeals(name: string) {
  const select = finance.container.querySelector<HTMLSelectElement>(
    `[aria-label="Expense category for ${name}"]`,
  );
  if (!select) throw new Error("Missing category picker");
  await act(async () => {
    select.value = "meals";
    select.dispatchEvent(
      new dom.Event("change", { bubbles: true }) as unknown as Event,
    );
  });
}

function text() {
  return finance.container.textContent;
}

beforeEach(() => {
  reports = [];
  feeds = 0;
  saving = undefined;
  const meals = { expenseCategoryId: "meals", transactionDate: thisMonth };
  transactions = [
    transaction("Lunch", { ...meals, amount: 30 }),
    transaction("Lunch refund", { ...meals, amount: -5 }),
    transaction("Pending lunch", { ...meals, pending: true }),
    transaction("Old lunch", { ...meals, transactionDate: lastMonth }),
    transaction("Mystery", { amount: 7, transactionDate: thisMonth }),
    transaction("Paycheck", { amount: -900, transactionDate: thisMonth }),
    transaction("Savings", {
      categoryPrimary: "TRANSFER_OUT",
      transactionDate: thisMonth,
    }),
  ];
  respondWithReport();
});

describe("Report categories", () => {
  it("opens the expenses a category's total counts, for the chosen period", async () => {
    await mountFinance("/finance/reports");
    // The totals need no transactions on the device.
    expect(feeds).toBe(0);
    await follow("Meals");
    expect(finance.currentPath).toBe(mealsPath);
    expect(link("Reports").getAttribute("aria-current")).toBe("page");
    // Posted ones only, with refunds, as the total counts them.
    expect(rowNames()).toEqual(["Lunch refund", "Lunch"]);
    expect(moneyTotals()).toEqual(["$5.00", "$30.00"]);
    // The report picks the category and the dates; the list offers neither.
    expect(text()).not.toContain("Uncategorized expenses");
    expect(text()).not.toContain("Previous year");
    await click("Last month");
    expect(rowNames()).toEqual(["Old lunch"]);
    // The period carries back to the totals.
    await follow("All categories");
    expect(finance.currentPath).toBe("/finance/reports?period=last-month");
    const { from, to } = presetRange("last-month", new Date());
    expect(reports.at(-1)).toBe(`?from=${from}&to=${to}`);
    expect(finance.button("Last month").getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("drops a category's selected rows for good once the period changes", async () => {
    await mountFinance(mealsPath);
    const all = finance.container.querySelector<HTMLInputElement>(
      '[aria-label="Select all shown transactions"]',
    );
    await act(async () => all?.click());
    expect(text()).toContain("2 selected");
    await click("Last month");
    expect(text()).not.toContain("selected");
    await click("This month");
    expect(rowNames()).toEqual(["Lunch refund", "Lunch"]);
    expect(text()).not.toContain("selected");
  });

  it("recategorizes an uncategorized expense in place and totals again on return", async () => {
    await mountFinance("/finance/reports");
    await follow("Uncategorized");
    expect(finance.currentPath).toBe(uncategorizedPath);
    // Income and transfers are not uncategorized expenses.
    expect(rowNames()).toEqual(["Mystery"]);
    await assignMeals("Mystery");
    expect(rowNames()).toEqual([]);
    expect(text()).toContain("No expenses in this period");
    expect(reports).toHaveLength(1);
    await follow("All categories");
    expect(reports).toHaveLength(2);
    await follow("Meals");
    expect(rowNames()).toContain("Mystery");
  });

  it("totals only once a category save still running on return has finished", async () => {
    const save = Promise.withResolvers<void>();
    saving = save.promise;
    await mountFinance("/finance/reports");
    await follow("Uncategorized");
    await assignMeals("Mystery");
    await follow("All categories");
    expect(text()).toContain("Totalling expenses…");
    expect(reports).toHaveLength(1);
    await act(async () => save.resolve());
    expect(reports).toHaveLength(2);
    expect(link("Meals")).toBeDefined();
  });

  it("searches and groups a category's expenses without leaving it", async () => {
    await mountFinance(mealsPath);
    expect(rowNames()).toEqual(["Lunch refund", "Lunch"]);
    await searchHistory("refund");
    expect(rowNames()).toEqual(["Lunch refund"]);
    await click("Clear filters");
    expect(rowNames()).toHaveLength(2);
    await click("By payee");
    await follow("Lunch");
    expect(finance.currentPath).toBe(`${mealsPath}?payee=Lunch&view=payees`);
    expect(rowNames()).toEqual(["Lunch"]);
    // Up one level: to the category's payees, then to every category.
    await follow("Meals");
    expect(finance.currentPath).toBe(`${mealsPath}?view=payees`);
    await follow("All categories");
    expect(finance.currentPath).toBe("/finance/reports");
  });

  it("keeps a category's name filter out of the overview", async () => {
    const navigate = await mountFinance(mealsPath);
    await finance.openRowMenu("Lunch");
    await finance.choose("Show only “Lunch”");
    expect(rowNames()).toEqual(["Lunch"]);
    await navigate("/finance");
    expect(rowNames()).toHaveLength(transactions.length);
  });

  it("does not total forever on return with the dates out of order", async () => {
    await mountFinance("/finance/reports");
    await click("Custom");
    await follow("Meals");
    const to =
      finance.container.querySelectorAll<HTMLInputElement>(
        'input[type="date"]',
      )[1];
    if (!to) throw new Error("Missing end date");
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        dom.HTMLInputElement.prototype,
        "value",
      )?.set?.call(to, lastMonth);
      to.dispatchEvent(
        new dom.Event("input", { bubbles: true }) as unknown as Event,
      );
    });
    expect(rowNames()).toEqual([]);
    await follow("All categories");
    expect(() => link("Meals")).toThrow();
    expect(text()).toContain("Choose a start date on or before the end date.");
    expect(text()).not.toContain("Totalling expenses…");
    await click("This month");
    expect(link("Meals")).toBeDefined();
  });

  it("says when no category uses the link", async () => {
    await mountFinance("/finance/reports/category/renamed");
    expect(rowNames()).toEqual([]);
    expect(text()).toContain("No expense category uses the link “renamed”.");
  });

  it("links only the totals whose category it knows", async () => {
    await mountFinance("/finance/reports");
    expect(text()).toContain("Made elsewhere");
    expect(() => link("Made elsewhere")).toThrow();
    expect(link("Meals").getAttribute("href")).toBe(mealsPath);
  });

  it("offers a retry when nothing could be loaded for a category's link", async () => {
    let down = true;
    respond(() =>
      down
        ? Response.json({ error: "Service unavailable." }, { status: 503 })
        : Response.json({ ...data, transactions }),
    );
    await mountFinance(mealsPath);
    expect(text()?.split("Service unavailable.")).toHaveLength(2);
    down = false;
    await click("Retry");
    expect(rowNames()).toEqual(["Lunch refund", "Lunch"]);
  });

  it("offers a retry when a category's expenses cannot be loaded", async () => {
    let down = true;
    respond((url) =>
      down && isFeed(url)
        ? Response.json({ error: "Service unavailable." }, { status: 503 })
        : url.pathname.endsWith("/reports/expenses")
          ? Response.json(report)
          : Response.json({ ...data, transactions }),
    );
    await mountFinance("/finance/reports");
    await follow("Meals");
    expect(text()).toContain("Service unavailable.");
    expect(text()).not.toContain("No transactions match");
    down = false;
    await click("Retry");
    expect(rowNames()).toEqual(["Lunch refund", "Lunch"]);
  });
});
