import { describe, expect, it, mock } from "bun:test";
import type { FinanceTransaction } from "@balebase/validators/finance";
import { act } from "react";
import { installDom } from "../testing/dom";
import { IntersectionObserverFixture } from "../testing/intersectionObserver";
import { transactionIssuePath } from "../workspace/workspacePaths";
import { FinancePayeeList } from "./FinancePayeeList";
import { createFinanceDomHarness, isFeed } from "./financeDomFixture";
import {
  brokenConnection,
  financeData as data,
  datedTransactions as dated,
  financeDomTransaction as transaction,
  financeYear as year,
} from "./financeFixture";
import { groupByPayee } from "./payeeGroups";

const installed = installDom({
  url: "http://localhost:5173/finance",
  globals: () => ({
    IntersectionObserver: IntersectionObserverFixture,
  }),
});
const { window: dom } = installed;
const finance = createFinanceDomHarness(installed);
const {
  button,
  choose,
  click,
  follow,
  menuItems,
  moneyTotals,
  mount,
  mountFinance,
  openRowMenu,
  respond,
  rowNames,
  searchHistory,
  selectedAccounts,
  sortHistory,
} = finance;

describe("Finance filters", () => {
  it("lists every transaction when the address names another organization's account", async () => {
    respond(() =>
      Response.json({
        ...data,
        transactions: [transaction("Fuel", { accountId: "checking" })],
      }),
    );
    await mountFinance("/finance?account=elsewhere");
    expect(selectedAccounts()).toEqual([]);
    expect(rowNames()).toEqual(["Fuel"]);
    // The next choice leaves it out of the address too.
    await click("Checking");
    expect(finance.currentPath).toBe("/finance?account=checking");
  });

  it("filters saved transactions on the device without asking the server again", async () => {
    let requests = 0;
    respond(() => {
      requests++;
      return Response.json({
        ...data,
        transactions: [
          transaction("Fuel", {
            accountId: "checking",
            transactionDate: `${year}-03-01`,
          }),
          transaction("Rent", {
            accountId: "savings",
            transactionDate: `${year}-02-01`,
          }),
          transaction("Paid", {
            accountId: "savings",
            expenseCategoryId: "meals",
            transactionDate: `${year}-01-15`,
          }),
          transaction("Transfer", {
            accountId: "savings",
            categoryPrimary: "TRANSFER_OUT",
            transactionDate: `${year}-01-10`,
          }),
          transaction("Refund", {
            accountId: "savings",
            amount: -5,
            transactionDate: `${year}-01-05`,
          }),
          transaction("Old", {
            accountId: "card",
            transactionDate: `${year - 1}-06-01`,
          }),
        ],
      });
    });
    await mountFinance();
    // One load reads the summary and the change feed.
    expect(requests).toBe(2);
    expect(rowNames()).toEqual([
      "Fuel",
      "Rent",
      "Paid",
      "Transfer",
      "Refund",
      "Old",
    ]);
    expect(moneyTotals()).toEqual(["$5.00", "$50.00"]);
    await click("Checking");
    expect(selectedAccounts()).toEqual(["Checking"]);
    expect(rowNames()).toEqual(["Fuel"]);
    expect(moneyTotals()).toEqual(["$0.00", "$10.00"]);
    await click("Savings");
    expect(selectedAccounts()).toEqual(["Checking", "Savings"]);
    await click("Current year");
    await click("Uncategorized expenses");
    expect(finance.currentPath).toBe(
      `/finance/expenses/category/uncategorized?account=checking&account=savings&year=${year}`,
    );
    // Uncategorized expenses leave out categorized rows, transfers, and refunds.
    expect(rowNames()).toEqual(["Fuel", "Rent"]);
    expect(moneyTotals()).toEqual(["$0.00", "$20.00"]);
    await click("Checking");
    expect(selectedAccounts()).toEqual(["Savings"]);
    expect(rowNames()).toEqual(["Rent"]);
    await click("Previous year");
    expect(button("Current year").getAttribute("aria-pressed")).toBe("false");
    expect(button("Previous year").getAttribute("aria-pressed")).toBe("true");
    expect(rowNames()).toEqual([]);
    expect(moneyTotals()).toEqual(["0.00", "0.00"]);
    await click("All accounts");
    expect(selectedAccounts()).toEqual([]);
    expect(rowNames()).toEqual(["Old"]);
    await click("Clear filters");
    expect(finance.currentPath).toBe("/finance");
    expect(rowNames()).toHaveLength(6);
    expect(moneyTotals()).toEqual(["$5.00", "$50.00"]);
    expect(button("All time").getAttribute("aria-pressed")).toBe("true");
    expect(button("Uncategorized expenses").getAttribute("aria-pressed")).toBe(
      "false",
    );
    await click("Card");
    expect(selectedAccounts()).toEqual(["Card"]);
    await click("Card");
    expect(selectedAccounts()).toEqual([]);
    expect(requests).toBe(2);
  });

  it("shows each list of saved transactions a page at a time", async () => {
    const rows = dated(
      Array.from({ length: 300 }, (_, index) => `Row ${index}`),
    );
    let requests = 0;
    respond(() => {
      requests++;
      return Response.json({ ...data, transactions: rows });
    });
    await mountFinance();
    expect(rowNames()).toHaveLength(250);
    expect(finance.container.textContent).toContain("250 of 300 shown");
    expect(moneyTotals()).toEqual(["$0.00", "$3,000.00"]);
    await act(async () => IntersectionObserverFixture.intersect());
    expect(rowNames()).toHaveLength(300);
    expect(finance.container.textContent).toContain("300 shown");
    expect(moneyTotals()).toEqual(["$0.00", "$3,000.00"]);
    expect(finance.container.textContent).not.toContain(
      "Load more transactions",
    );
    await click("Previous year");
    expect(rowNames()).toHaveLength(250);
    expect(finance.container.textContent).toContain("250 of 299 shown");
    expect(moneyTotals()).toEqual(["$0.00", "$2,990.00"]);
    // A list shown again is as long as it was, so Back can find its place.
    await click("All time");
    expect(rowNames()).toHaveLength(300);
    expect(requests).toBe(2);
  });

  it("searches beyond the first page and resets paging and selection for local preferences", async () => {
    const names = ["Alpha", "Beta"].flatMap((payee) =>
      Array.from(
        { length: 300 },
        (_, index) => `${payee} ${String(index).padStart(3, "0")}`,
      ),
    );
    let requests = 0;
    respond(() => {
      requests++;
      return Response.json({ ...data, transactions: dated(names) });
    });
    await mountFinance();
    expect(rowNames()).not.toContain("Beta 150");
    await searchHistory("beta");
    expect(rowNames()).toHaveLength(250);
    expect(rowNames()[0]).toBe("Beta 000");
    expect(moneyTotals()).toEqual(["$0.00", "$3,000.00"]);
    const selectMiddle = async () => {
      const checkbox = finance.container.querySelector<HTMLInputElement>(
        '[aria-label="Select Beta 150"]',
      );
      if (!checkbox) throw new Error("Missing middle transaction");
      await act(async () => checkbox.click());
      expect(checkbox.checked).toBe(true);
    };
    await selectMiddle();
    await act(async () => IntersectionObserverFixture.intersect());
    expect(rowNames()).toHaveLength(300);
    await sortHistory("-payee");
    expect(rowNames()).toHaveLength(250);
    expect(rowNames()[0]).toBe("Beta 299");
    expect(
      finance.container.querySelectorAll(".financeTransaction input:checked"),
    ).toHaveLength(0);
    await act(async () => IntersectionObserverFixture.intersect());
    expect(rowNames()).toHaveLength(300);
    await selectMiddle();
    await searchHistory("BETA");
    expect(rowNames()).toHaveLength(250);
    expect(
      finance.container.querySelectorAll(".financeTransaction input:checked"),
    ).toHaveLength(0);
    await act(async () => IntersectionObserverFixture.intersect());
    expect(rowNames()).toHaveLength(300);
    await click("Clear filters");
    expect(rowNames()).toHaveLength(250);
    expect(finance.container.textContent).toContain("250 of 600 shown");
    expect(moneyTotals()).toEqual(["$0.00", "$6,000.00"]);
    await sortHistory("newest");
    expect(rowNames()[0]).toBe("Alpha 000");
    expect(requests).toBe(2);
  });

  it("orders searched payee totals and keeps the payees' order through drilldown", async () => {
    respond(() =>
      Response.json({
        ...data,
        transactions: [
          transaction("BANK Alpha", { merchantName: "Alpha", amount: 40 }),
          transaction("Other Alpha", { merchantName: "Alpha", amount: 500 }),
          transaction("Bank Middle", { merchantName: "Middle", amount: 100 }),
          transaction("bank Zulu", { merchantName: "Zulu", amount: -20 }),
        ],
      }),
    );
    const payeeNames = () =>
      [...finance.container.querySelectorAll(".financePayee .rowTitle")].map(
        (row) => row.textContent,
      );
    await mountFinance();
    await searchHistory("bank");
    await sortHistory("-payee");
    expect(rowNames()).toEqual(["Zulu", "Middle", "Alpha"]);
    await click("By payee");
    // Both views can order by payee; only payees can by their totals.
    expect(payeeNames()).toEqual(["Zulu", "Middle", "Alpha"]);
    expect(finance.container.textContent).toContain(
      "3 payees · 3 transactions",
    );
    expect(moneyTotals()).toEqual(["$20.00", "$140.00"]);
    await sortHistory("total");
    expect(payeeNames()).toEqual(["Middle", "Alpha", "Zulu"]);
    await sortHistory("-total");
    expect(payeeNames()).toEqual(["Zulu", "Alpha", "Middle"]);
    // Transactions, which have no totals to order by, are newest first.
    await click("Transactions");
    expect(rowNames()).toEqual(["Zulu", "Middle", "Alpha"]);
    await click("By payee");
    expect(payeeNames()).toEqual(["Zulu", "Alpha", "Middle"]);
    await follow("Alpha");
    expect(rowNames()).toEqual(["Alpha"]);
    expect(moneyTotals()).toEqual(["$0.00", "$40.00"]);
    await follow("All transactions");
    expect(payeeNames()).toEqual(["Zulu", "Alpha", "Middle"]);
    await searchHistory("absent");
    expect(rowNames()).toEqual([]);
    expect(finance.container.textContent).toContain(
      "No transactions match these filters",
    );
    await click("Clear filters");
    expect(payeeNames()).toEqual(["Zulu", "Middle", "Alpha"]);
  });

  it("composes substring search with category, account, and year filters", async () => {
    respond(() =>
      Response.json({
        ...data,
        transactions: [
          transaction("Coffee now", { expenseCategoryId: "meals" }),
          transaction("Coffee old", {
            expenseCategoryId: "meals",
            transactionDate: `${year - 1}-01-01`,
          }),
          transaction("Coffee savings", {
            accountId: "savings",
            expenseCategoryId: "meals",
          }),
          transaction("Coffee uncategorized"),
          transaction("Tea", { expenseCategoryId: "meals" }),
        ],
      }),
    );
    await mountFinance("/finance/expenses/category/meals");
    await searchHistory("COFF");
    expect(rowNames()).toHaveLength(3);
    await click("Checking");
    expect(rowNames().sort()).toEqual(["Coffee now", "Coffee old"]);
    await click("Current year");
    expect(rowNames()).toEqual(["Coffee now"]);
    expect(moneyTotals()).toEqual(["$0.00", "$10.00"]);
    await click("Clear filters");
    expect(rowNames()).toHaveLength(5);
    expect(finance.currentPath).toBe("/finance");
    expect(moneyTotals()).toEqual(["$0.00", "$50.00"]);
  });

  it("keeps currencies separate and includes pending rows in money in and out", async () => {
    respond(() =>
      Response.json({
        ...data,
        transactions: [
          transaction("Charge", { amount: 0.1 }),
          transaction("Pending charge", { amount: 0.2, pending: true }),
          transaction("Refund", { amount: -0.3 }),
          transaction("Deposit", { amount: -40, currencyCode: "CAD" }),
          transaction("Transfer", {
            amount: 12.5,
            categoryPrimary: "TRANSFER_OUT",
            currencyCode: "CAD",
          }),
          transaction("Unknown", { amount: 7, currencyCode: null }),
          transaction("Blank currency", { amount: 0.5, currencyCode: "" }),
          transaction("Dinar refund", { amount: -1.234, currencyCode: "KWD" }),
          transaction("Dinar charge", { amount: 5.678, currencyCode: "KWD" }),
        ],
      }),
    );
    await mountFinance();
    expect(moneyTotals()).toEqual([
      "0.00 (unknown currency)",
      "CAD\u00a040.00",
      "KWD\u00a01.234",
      "USD\u00a00.30",
      "7.50 (unknown currency)",
      "CAD\u00a012.50",
      "KWD\u00a05.678",
      "USD\u00a00.30",
    ]);
  });

  it("keeps scrolling after filters change past a place already reached", async () => {
    const rows = dated(
      Array.from({ length: 600 }, (_, index) => `Row ${index}`),
    );
    respond(() => Response.json({ ...data, transactions: rows }));
    await mountFinance();
    await act(async () => IntersectionObserverFixture.intersect());
    expect(rowNames()).toHaveLength(500);
    // Another filter starts again at 250 shown; reaching the end shows more.
    await click("Previous year");
    expect(rowNames()).toHaveLength(250);
    await act(async () => IntersectionObserverFixture.intersect());
    // Every one of the previous year's 365 days.
    expect(rowNames()).toHaveLength(365);
  });

  it("groups every matching transaction by payee under the current filters", async () => {
    const shell = (id: string, overrides: Partial<FinanceTransaction> = {}) =>
      transaction(id, {
        merchantName: "Shell",
        name: id.toUpperCase(),
        ...overrides,
      });
    respond(() =>
      Response.json({
        ...data,
        transactions: [
          // More rows than one page shows, so counts cover unshown rows too.
          ...Array.from({ length: 255 }, (_, index) =>
            shell(`shell-${index}`, { pending: index === 0 }),
          ),
          ...Array.from({ length: 5 }, (_, index) =>
            shell(`shell-meal-${index}`, { expenseCategoryId: "meals" }),
          ),
          shell("shell-old-1", { transactionDate: `${year - 1}-05-01` }),
          shell("shell-old-2", { transactionDate: `${year - 1}-04-01` }),
          transaction("Olive Garden", { amount: 25.5 }),
        ],
      }),
    );
    const payees = () =>
      [...finance.container.querySelectorAll(".financePayee")].map((row) => [
        row.querySelector(".rowTitle")?.textContent,
        row.querySelector(".rowMeta")?.textContent?.split(" · ")[0],
      ]);
    await mountFinance();
    expect(rowNames()).toHaveLength(250);
    await click("By payee");
    expect(button("By payee").getAttribute("aria-pressed")).toBe("true");
    expect(payees()).toEqual([
      ["Shell", "262 transactions"],
      ["Olive Garden", "1 transaction"],
    ]);
    expect(rowNames()).toEqual([]);
    expect(finance.container.textContent).toContain(
      "2 payees · 263 transactions",
    );
    expect(moneyTotals()).toEqual(["$0.00", "$2,645.50"]);
    expect(finance.container.textContent).toContain("1 pending");
    expect(finance.container.textContent).toContain("-$25.50");
    // Uncategorized expenses leave out categorized and pending rows.
    await click("Uncategorized expenses");
    expect(payees()).toEqual([
      ["Shell", "256 transactions"],
      ["Olive Garden", "1 transaction"],
    ]);
    await click("Current year");
    expect(payees()).toEqual([
      ["Shell", "254 transactions"],
      ["Olive Garden", "1 transaction"],
    ]);
    expect(finance.container.textContent).toContain(
      "2 payees · 255 transactions",
    );
    expect(moneyTotals()).toEqual(["$0.00", "$2,565.50"]);
    // Choosing a payee opens its transactions under the same filters.
    await follow("Shell");
    expect(finance.currentPath).toBe(
      `/finance/expenses/category/uncategorized?payee=Shell&view=payees&year=${year}`,
    );
    expect(finance.container.textContent).not.toContain("By payee");
    expect(new Set(rowNames())).toEqual(new Set(["Shell"]));
    expect(finance.container.textContent).toContain("250 of 254 shown");
    expect(moneyTotals()).toEqual(["$0.00", "$2,540.00"]);
  });

  it("opens transactions grouped by payee when the person chose it", async () => {
    payeeFixture();
    const go = await mountFinance("/finance", true);
    expect(button("By payee").getAttribute("aria-pressed")).toBe("true");
    expect(finance.container.querySelector(".financePayee")).not.toBeNull();
    // Combined with opening on uncategorized expenses, as the sidebar does.
    await go("/finance/expenses/category/uncategorized");
    expect(button("By payee").getAttribute("aria-pressed")).toBe("true");
    // The person can still switch to the list.
    await click("Transactions");
    expect(button("By payee").getAttribute("aria-pressed")).toBe("false");
  });

  it("opens on the period the person chose", async () => {
    respond(() =>
      Response.json({
        ...data,
        transactions: [
          ...data.transactions,
          transaction("Old", { transactionDate: `${year - 1}-06-01` }),
        ],
      }),
    );
    // Whichever page Finance opens on, as Categories' counts share the period.
    const navigate = await mountFinance(
      "/finance/categories",
      false,
      "previousYear",
    );
    expect(button("Previous year").getAttribute("aria-pressed")).toBe("true");
    await navigate("/finance");
    expect(button("Previous year").getAttribute("aria-pressed")).toBe("true");
    expect(rowNames()).toEqual(["Old"]);
    // The person can still choose another period on the page.
    await click("Current year");
    expect(rowNames()).toEqual(["Coffee", "Supplies"]);
    await click("Clear filters");
    expect(button("All time").getAttribute("aria-pressed")).toBe("true");
    expect(rowNames()).toHaveLength(3);
  });

  /** Shell three times (one already Meals) and Olive Garden, with writes. */
  function payeeFixture() {
    const writes: Array<{ body: unknown; method: string; path: string }> = [];
    respond(async (url, init) => {
      const method = init?.method ?? "GET";
      if (method === "GET" && !url.pathname.endsWith("/categorization-rules"))
        return Response.json({
          ...data,
          transactions: [
            ...dated(["shell-1", "shell-2"]).map((row) => ({
              ...row,
              merchantName: "Shell",
            })),
            transaction("shell-3", {
              expenseCategoryId: "meals",
              merchantName: "Shell",
            }),
            transaction("Olive Garden"),
          ],
        });
      const body: unknown = init?.body ? JSON.parse(String(init.body)) : null;
      writes.push({ body, method, path: url.pathname });
      if (url.pathname.endsWith("/categorization-rules"))
        return Response.json(
          {
            applied: 2,
            rule: {
              category: { id: "meals", name: "Meals" },
              createdAt: "2026-11-06T12:00:00.000Z",
              id: "rule-1",
              matchType: "exact",
              owner: null,
              payeeName: "Shell",
              uncategorizedCount: 0,
            },
          },
          { status: 201 },
        );
      return Response.json({ updated: 2 });
    });
    return writes;
  }

  async function choosePayeeAction(payee: string, label: string) {
    await openRowMenu(payee);
    await choose(label);
    const form = finance.container.querySelector("form.financePayeeAction");
    const select = form?.querySelector<HTMLSelectElement>(
      'select:has(option[value="meals"])',
    );
    if (!form || !select) throw new Error("No payee form");
    return { form, select };
  }

  async function pick(select: HTMLSelectElement, value: string) {
    await act(async () => {
      select.value = value;
      select.dispatchEvent(
        new dom.Event("change", { bubbles: true }) as unknown as Event,
      );
    });
  }

  it("gives all of a payee's matching transactions one category in place", async () => {
    const writes = payeeFixture();
    await mountFinance();
    await click("By payee");
    await openRowMenu("Shell");
    expect(menuItems()).toEqual(["Categorize 3 transactions…", "Create rule…"]);
    await act(async () =>
      document.dispatchEvent(
        new dom.KeyboardEvent("keydown", {
          bubbles: true,
          key: "Escape",
        }) as unknown as Event,
      ),
    );
    const { form, select } = await choosePayeeAction(
      "Shell",
      "Categorize 3 transactions…",
    );
    expect(document.activeElement).toBe(select);
    expect(form.textContent).toContain(
      "Category for 3 transactions from “Shell”",
    );
    // Picking the category is enough: there is nothing to confirm.
    expect(form.textContent).not.toContain("Categorize");
    await pick(select, "meals");
    // Only Shell's rows not already in Meals; the view stays where it was.
    expect(writes).toEqual([
      {
        body: { categoryId: "meals", transactionIds: ["shell-1", "shell-2"] },
        method: "PUT",
        path: "/api/finance/transactions/category",
      },
    ]);
    expect(finance.currentPath).toBe("/finance?view=payees");
    expect(button("By payee").getAttribute("aria-pressed")).toBe("true");
    expect(
      finance.container.querySelector("form.financePayeeAction"),
    ).toBeNull();
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Actions for Shell",
    );
  });

  it("asks to confirm a payee's category when the person chose to", async () => {
    const writes = payeeFixture();
    await mountFinance("/finance?view=payees", false, "allTime", false);
    const { form, select } = await choosePayeeAction(
      "Shell",
      "Categorize 3 transactions…",
    );
    expect(button("Categorize").disabled).toBe(true);
    await pick(select, "meals");
    expect(writes).toEqual([]);
    expect(form.isConnected).toBe(true);
    await click("Categorize");
    expect(writes.map(({ body }) => body)).toEqual([
      { categoryId: "meals", transactionIds: ["shell-1", "shell-2"] },
    ]);
    expect(form.isConnected).toBe(false);
  });

  it("clears a payee's categories as soon as Uncategorized is picked", async () => {
    const writes = payeeFixture();
    await mountFinance("/finance?view=payees");
    const { form, select } = await choosePayeeAction(
      "Shell",
      "Categorize 3 transactions…",
    );
    await pick(select, "uncategorized");
    expect(writes.map(({ body }) => body)).toEqual([
      { categoryId: null, transactionIds: ["shell-3"] },
    ]);
    expect(form.isConnected).toBe(false);
  });

  /** What is sent when `keys` are pressed on a payee's list and it changes. */
  async function changedAfter(keys: string[]) {
    const writes = payeeFixture();
    await mountFinance("/finance?view=payees");
    const { form, select } = await choosePayeeAction(
      "Shell",
      "Categorize 3 transactions…",
    );
    for (const key of keys) {
      await act(async () => {
        select.dispatchEvent(
          new dom.KeyboardEvent("keydown", {
            bubbles: true,
            key,
          }) as unknown as Event,
        );
      });
    }
    await pick(select, "uncategorized");
    return { form, select, writes };
  }

  // A Space after a letter is part of the name being typed.
  it.each([[["ArrowDown"]], [["o"]], [["o", " "]], [["End"]]])(
    "waits to confirm a category %j stepped to in the closed list",
    async (keys) => {
      const { form, select, writes } = await changedAfter(keys);
      expect(writes).toEqual([]);
      expect(button("Categorize").disabled).toBe(false);
      // A click opens the list: picking from it is deliberate.
      await act(async () => {
        select.dispatchEvent(
          new dom.Event("pointerdown", { bubbles: true }) as unknown as Event,
        );
      });
      await pick(select, "meals");
      expect(writes).toHaveLength(1);
      expect(form.isConnected).toBe(false);
    },
  );

  it("applies a category picked from a list the keyboard opened", async () => {
    expect((await changedAfter([" "])).writes).toHaveLength(1);
  });

  it.each([
    { applies: true, key: "ArrowDown" },
    { applies: true, key: "ArrowUp" },
    { applies: false, key: "ArrowRight" },
  ])(
    "on a Mac, where Up and Down open the list, $key applies at once: $applies",
    async ({ applies, key }) => {
      Object.defineProperty(navigator, "userAgent", {
        configurable: true,
        value: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      try {
        const { writes } = await changedAfter([key]);
        expect(writes).toHaveLength(applies ? 1 : 0);
      } finally {
        Reflect.deleteProperty(navigator, "userAgent");
      }
    },
  );

  it("still applies a category picked before confirming was turned off", async () => {
    const shell = transaction("shell-1", { merchantName: "Shell" });
    const onCategorize = mock(() => undefined);
    const list = (categorizesAtOnce: boolean) => (
      <FinancePayeeList
        busy={false}
        categories={data.categories}
        categorizesAtOnce={categorizesAtOnce}
        matching={[shell]}
        onCategorize={onCategorize}
        onCreateRule={async () => true}
        onNavigate={() => undefined}
        payeePath={() => "/finance"}
        payees={groupByPayee([shell])}
      />
    );
    const view = await mount(list(false));
    const { select } = await choosePayeeAction(
      "Shell",
      "Categorize 1 transaction…",
    );
    await pick(select, "meals");
    await view.render(list(true));
    expect(onCategorize).not.toHaveBeenCalled();
    await click("Categorize");
    expect(onCategorize).toHaveBeenCalledWith([shell], "meals");
  });

  it("categorizes every payee transaction the filters match, shown or not", async () => {
    const sent: string[] = [];
    const shell = (id: string, overrides: Partial<FinanceTransaction> = {}) =>
      transaction(id, { merchantName: "Shell", ...overrides });
    respond(async (_url, init) => {
      if (init?.method === "PUT") {
        const body = JSON.parse(String(init.body)) as {
          categoryId: string;
          transactionIds: string[];
        };
        expect(body.categoryId).toBe("meals");
        sent.push(...body.transactionIds);
        return Response.json({ updated: body.transactionIds.length });
      }
      return Response.json({
        ...data,
        transactions: [
          // More than a page, all this year.
          ...Array.from({ length: 260 }, (_, index) => shell(`now-${index}`)),
          // Already Meals: left alone.
          shell("now-meals", { expenseCategoryId: "meals" }),
          // Outside the period filter.
          shell("last-year", { transactionDate: `${year - 1}-05-01` }),
          // Another payee.
          transaction("Olive Garden"),
        ],
      });
    });
    await mountFinance();
    await click("Current year");
    await click("By payee");
    const { select } = await choosePayeeAction(
      "Shell",
      "Categorize 261 transactions…",
    );
    await pick(select, "meals");
    expect(new Set(sent)).toEqual(
      new Set(Array.from({ length: 260 }, (_, index) => `now-${index}`)),
    );
    expect(sent).toHaveLength(260);
  });

  it("closes a payee's form at once, and retries its rows when saving fails", async () => {
    const failure = Promise.withResolvers<void>();
    const attempts: string[][] = [];
    respond(async (_url, init) => {
      if (init?.method === "PUT") {
        attempts.push(JSON.parse(String(init.body)).transactionIds);
        await failure.promise;
        return Response.json({ error: "Could not save." }, { status: 500 });
      }
      return Response.json({
        ...data,
        transactions: dated(["shell-1", "shell-2"]).map((row) => ({
          ...row,
          merchantName: "Shell",
        })),
      });
    });
    await mountFinance();
    await click("By payee");
    await click("Uncategorized expenses");
    const { select } = await choosePayeeAction(
      "Shell",
      "Categorize 2 transactions…",
    );
    await pick(select, "meals");
    // Categorized, Shell's rows leave the uncategorized list while it saves.
    expect(finance.container.querySelector(".financePayee")).toBeNull();
    expect(
      finance.container.querySelector("form.financePayeeAction"),
    ).toBeNull();
    await act(async () => {
      failure.resolve();
      await Bun.sleep(5);
    });
    expect(finance.container.querySelector(".financePayee")).not.toBeNull();
    expect(
      finance.container.querySelector("form.financePayeeAction"),
    ).toBeNull();
    expect(finance.container.textContent).toContain(
      "Category not saved for Shell (2).",
    );
    await click("Retry");
    expect(attempts).toHaveLength(2);
    expect(attempts[1]).toEqual(attempts[0]);
    await click("Dismiss");
    expect(finance.container.textContent).not.toContain("Could not save.");
  });

  it("creates a rule for a payee in place", async () => {
    const writes = payeeFixture();
    await mountFinance();
    await click("By payee");
    const { form, select } = await choosePayeeAction("Shell", "Create rule…");
    // A rule cannot clear categories.
    expect(
      [...select.options].map((option) => option.textContent),
    ).not.toContain("Uncategorized");
    expect(button("Create rule").disabled).toBe(true);
    await pick(select, "meals");
    await click("Create rule");
    expect(writes).toEqual([
      {
        body: {
          applyToExisting: true,
          categoryId: "meals",
          matchType: "exact",
          payeeName: "Shell",
        },
        method: "POST",
        path: "/api/finance/categorization-rules",
      },
    ]);
    expect(finance.currentPath).toBe("/finance?view=payees");
    expect(form.isConnected).toBe(false);
    expect(finance.container.textContent).toContain(
      "Added a rule for “Shell” and categorized 2 transactions.",
    );
  });

  it("holds Finance busy and reports a rule save that lands after leaving the payee view", async () => {
    const refusal = Promise.withResolvers<void>();
    respond(async (url) => {
      if (url.pathname.endsWith("/categorization-rules")) {
        await refusal.promise;
        return Response.json(
          { error: "That payee already has a rule." },
          { status: 409 },
        );
      }
      return Response.json({
        ...data,
        transactions: dated(["Shell"]),
      });
    });
    await mountFinance();
    await click("By payee");
    const { select } = await choosePayeeAction("Shell", "Create rule…");
    await pick(select, "meals");
    await click("Create rule");
    await click("Transactions");
    // Category controls wait for the rule, which may categorize these rows.
    expect(
      finance.container.querySelector<HTMLSelectElement>(
        '[aria-label="Expense category for Shell"]',
      )?.disabled,
    ).toBe(true);
    await act(async () => {
      refusal.resolve();
      await Bun.sleep(5);
    });
    expect(finance.container.textContent).toContain(
      "That payee already has a rule.",
    );
    expect(
      finance.container.querySelector<HTMLSelectElement>(
        '[aria-label="Expense category for Shell"]',
      )?.disabled,
    ).toBe(false);
  });

  it("shows a payee's rule on Rules when its save lands after opening them", async () => {
    const save = Promise.withResolvers<void>();
    let created = false;
    const rule = {
      category: { id: "meals", name: "Meals" },
      createdAt: "2026-11-06T12:00:00.000Z",
      id: "rule-1",
      matchType: "exact",
      owner: null,
      payeeName: "Shell",
      uncategorizedCount: 0,
    };
    respond(async (url, init) => {
      if (url.pathname.endsWith("/categorization-rules")) {
        if (init?.method !== "POST")
          return Response.json({ rules: created ? [rule] : [] });
        await save.promise;
        created = true;
        return Response.json({ applied: 0, rule }, { status: 201 });
      }
      return Response.json({ ...data, transactions: dated(["Shell"]) });
    });
    const navigate = await mountFinance();
    await click("By payee");
    const { select } = await choosePayeeAction("Shell", "Create rule…");
    await pick(select, "meals");
    await click("Create rule");
    await navigate("/finance/rules");
    expect(finance.container.textContent).toContain(
      "No categorization rules yet",
    );
    await act(async () => {
      save.resolve();
      await Bun.sleep(5);
    });
    expect(
      finance.container.querySelector('[aria-label="Categorization rules"]')
        ?.textContent,
    ).toContain("Shell");
  });

  it("leaves focus where it went while a payee's categories saved", async () => {
    const save = Promise.withResolvers<void>();
    respond(async (_url, init) => {
      if (init?.method === "PUT") {
        await save.promise;
        return Response.json({ updated: 1 });
      }
      return Response.json({ ...data, transactions: dated(["Shell"]) });
    });
    await mountFinance();
    await click("By payee");
    const { select } = await choosePayeeAction(
      "Shell",
      "Categorize 1 transaction…",
    );
    await pick(select, "meals");
    const elsewhere = button("Transactions");
    await act(async () => elsewhere.focus());
    await act(async () => {
      save.resolve();
      await Bun.sleep(5);
    });
    expect(document.activeElement).toBe(elsewhere);
  });

  it("offers no rule for a name longer than a rule can match", async () => {
    const long = "x".repeat(201);
    respond(() => Response.json({ ...data, transactions: dated([long]) }));
    await mountFinance();
    await openRowMenu(long);
    expect(menuItems()).not.toContain(`Create rule for “${long}”`);
    await act(async () =>
      document.dispatchEvent(
        new dom.KeyboardEvent("keydown", {
          bubbles: true,
          key: "Escape",
        }) as unknown as Event,
      ),
    );
    await click("By payee");
    await openRowMenu(long);
    const item = [
      ...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
    ].find((element) => element.textContent?.startsWith("Create rule…"));
    expect(item?.disabled).toBe(true);
    expect(item?.textContent).toContain("names over 200 characters");
  });

  it("offers payee actions only once there is a category", async () => {
    respond(() =>
      Response.json({
        ...data,
        categories: [],
        transactions: dated(["Shell"]),
      }),
    );
    await mountFinance();
    await click("By payee");
    expect(
      finance.container.querySelector('[aria-label="Actions for Shell"]'),
    ).toBeNull();
  });

  it("annotates, raises an issue, or opens the payee from a row's menu", async () => {
    respond(() =>
      Response.json({
        ...data,
        transactions: [
          ...dated(["shell-1", "Olive Garden", "shell-2"]).map((row) =>
            row.id.startsWith("shell")
              ? { ...row, merchantName: "Shell", name: row.id.toUpperCase() }
              : row,
          ),
          transaction("shell-old", {
            merchantName: "Shell",
            transactionDate: `${year - 1}-05-01`,
          }),
        ],
      }),
    );
    await mountFinance();
    // The row's actions are in its menu, not buttons of their own.
    expect(finance.container.textContent).not.toContain("Raise issue");
    expect(finance.container.textContent).not.toContain("Annotate");
    const row = finance.container.querySelector(".financeTransaction");
    if (!row) throw new Error("No transaction row");
    await act(async () =>
      row.dispatchEvent(
        new dom.MouseEvent("contextmenu", {
          bubbles: true,
          button: 2,
          cancelable: true,
          clientX: 10,
          clientY: 10,
        }) as unknown as Event,
      ),
    );
    expect(menuItems()).toEqual([
      "Annotate",
      "Raise issue",
      "Show only “Shell”",
      "Create rule for “Shell”",
    ]);
    await act(async () =>
      document.dispatchEvent(
        new dom.KeyboardEvent("keydown", {
          bubbles: true,
          key: "Escape",
        }) as unknown as Event,
      ),
    );
    await openRowMenu("Olive Garden");
    await choose("Annotate");
    expect(
      finance.container.querySelector(
        '[aria-label="Annotation for Olive Garden"]',
      ),
    ).not.toBeNull();
    await openRowMenu("Shell");
    await choose("Show only “Shell”");
    expect(finance.currentPath).toBe("/finance?payee=Shell");
    expect(rowNames()).toEqual(["Shell", "Shell", "Shell"]);
    await click("Previous year");
    expect(rowNames()).toEqual(["Shell", "Shell"]);
    // Every row there is the payee's, and clearing filters keeps them so.
    await openRowMenu("Shell");
    expect(menuItems()).not.toContain("Show only “Shell”");
    await click("Clear filters");
    expect(rowNames()).toEqual(["Shell", "Shell", "Shell"]);
    await click("Previous year");
    await follow("All transactions");
    expect(rowNames()).toEqual(["Olive Garden", "Shell", "Shell"]);
    await click("All time");
    expect(rowNames()).toEqual(["Shell", "Olive Garden", "Shell", "Shell"]);
    await openRowMenu("Olive Garden");
    await choose("Raise issue");
    expect(finance.currentPath).toBe(transactionIssuePath("Olive Garden"));
    await openRowMenu("Shell");
    await choose("Create rule for “Shell”");
    expect(finance.currentPath).toBe("/finance/rules?payee=Shell");
  });

  it("keeps the year on the way to a payee's rule and back", async () => {
    respond(() =>
      Response.json({
        ...data,
        transactions: [
          transaction("Shell", { transactionDate: `${year}-05-01` }),
        ],
      }),
    );
    await mountFinance(`/finance?q=shell&year=${year}`);
    await openRowMenu("Shell");
    await choose("Create rule for “Shell”");
    expect(finance.currentPath).toBe(`/finance/rules?payee=Shell&year=${year}`);
    await follow("Overview");
    expect(finance.currentPath).toBe(`/finance?year=${year}`);
  });

  it("keeps the year on the way to connections that need review", async () => {
    respond(() =>
      Response.json({
        ...data,
        connections: [brokenConnection],
      }),
    );
    await mountFinance("/finance?year=2025");
    await click("Review connections");
    expect(finance.currentPath).toBe("/finance/connections?year=2025");
  });

  it("offers Create rule only once there is a category to give", async () => {
    respond(() =>
      Response.json({
        ...data,
        categories: [],
        transactions: dated(["Shell"]),
      }),
    );
    await mountFinance();
    await openRowMenu("Shell");
    expect(menuItems()).toEqual([
      "Annotate",
      "Raise issue",
      "Show only “Shell”",
    ]);
  });

  it("keeps every shown row and the annotation form while a saved note refreshes", async () => {
    const rows = dated(
      Array.from({ length: 260 }, (_, index) => `Row ${index}`),
    );
    const refreshed = Promise.withResolvers<void>();
    let saved = false;
    respond(async (url, init) => {
      if (init?.method === "PATCH") {
        saved = true;
        return Response.json({
          annotation: { labels: [], note: "", reviewed: true },
        });
      }
      if (saved && isFeed(url)) await refreshed.promise;
      return Response.json({
        ...data,
        transactions: rows.map((row) =>
          row.id === "Row 255"
            ? { ...row, annotation: { labels: [], note: "", reviewed: saved } }
            : row,
        ),
      });
    });
    await mountFinance();
    await click("Load more transactions");
    await openRowMenu("Row 255");
    await choose("Annotate");
    const form = finance.container.querySelector<HTMLFormElement>(
      '[aria-label="Annotation for Row 255"]',
    );
    if (!form) throw new Error("No annotation form for the older transaction");
    await act(async () =>
      form.dispatchEvent(
        new dom.Event("submit", {
          bubbles: true,
          cancelable: true,
        }) as unknown as Event,
      ),
    );
    expect(rowNames()).toHaveLength(260);
    expect(finance.container.contains(form)).toBe(true);
    expect(finance.container.textContent).not.toContain("Loading finances");
    await act(async () => refreshed.resolve());
    expect(rowNames()).toHaveLength(260);
    expect(finance.container.contains(form)).toBe(true);
    expect(
      finance.container.querySelectorAll(".financeTransactionStatus")[255]
        ?.textContent,
    ).toBe("Reviewed");
  });
});
