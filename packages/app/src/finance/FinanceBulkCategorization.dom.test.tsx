import { describe, expect, it } from "bun:test";
import type {
  FinanceData,
  FinanceTransaction,
} from "@balebase/validators/finance";
import { act } from "react";
import { installDom } from "../testing/dom";
import { IntersectionObserverFixture } from "../testing/intersectionObserver";
import { createFinanceDomHarness, isFeed } from "./financeDomFixture";
import {
  financeData as data,
  financeDomTransaction as transaction,
  financeYear as year,
} from "./financeFixture";

const installed = installDom({
  url: "http://localhost:5173/finance",
  globals: () => ({
    IntersectionObserver: IntersectionObserverFixture,
  }),
});
const { window: dom } = installed;
const finance = createFinanceDomHarness(installed);
const { click, mountFinance, respond, rowNames } = finance;

describe("Bulk categorization", () => {
  // Newest first in this order, as the list shows them.
  const rows = ["Coffee", "Lunch", "Supplies", "Taxi"].map((id, index) =>
    transaction(id, { transactionDate: `${year}-01-0${4 - index}` }),
  );
  /** Many rows, dated so the list shows them in order. */
  const manyRows = (count: number) =>
    Array.from({ length: count }, (_, index) =>
      transaction(`Row ${index}`, {
        transactionDate: new Date(Date.UTC(year, 0, 1) - index * 86400000)
          .toISOString()
          .slice(0, 10),
      }),
    );
  const listing: FinanceData = {
    ...data,
    categories: [
      {
        id: "meals",
        name: "Meals",
        slug: "meals",
        transactionCount: 0,
        transactionCountsByYear: [],
      },
      {
        id: "travel",
        name: "Travel",
        slug: "travel",
        transactionCount: 0,
        transactionCountsByYear: [],
      },
    ],
    transactions: rows,
  };
  function checkbox(label: string) {
    const input = finance.container.querySelector<HTMLInputElement>(
      `input[type="checkbox"][aria-label="${label}"]`,
    );
    if (!input) throw new Error(`Missing checkbox: ${label}`);
    return input;
  }
  async function check(label: string, shiftKey = false) {
    await act(async () => {
      checkbox(label).dispatchEvent(
        new dom.MouseEvent("click", {
          bubbles: true,
          shiftKey,
        }) as unknown as MouseEvent,
      );
    });
  }
  /** Checked rows among those shown. */
  function checkedRows() {
    return rows
      .map(({ id }) => id)
      .filter(
        (id) =>
          finance.container.querySelector<HTMLInputElement>(
            `input[type="checkbox"][aria-label="Select ${id}"]`,
          )?.checked,
      );
  }
  async function setBulkCategory(value: string) {
    const select = finance.container.querySelector<HTMLSelectElement>(
      '[aria-label="Category for selected transactions"]',
    );
    if (!select) throw new Error("Missing bulk category picker");
    await act(async () => {
      select.value = value;
      select.dispatchEvent(
        new dom.Event("change", { bubbles: true }) as unknown as Event,
      );
    });
  }
  function categoryOf(name: string) {
    return finance.container.querySelector<HTMLSelectElement>(
      `[aria-label="Expense category for ${name}"]`,
    )?.value;
  }

  /**
   * A server that keeps the categories it saves, so the refresh after a bulk
   * save lists them; `hold` delays each save, and `fail` refuses the saves
   * it picks by their order (0 for the first).
   */
  function serveCategories(options: {
    fail?: (attempt: number) => boolean;
    hold?: Promise<void>;
    transactions?: FinanceTransaction[];
  }) {
    const listed = options.transactions ?? rows;
    const stored = new Map<string, string | null>();
    const saves: { categoryId: string | null; transactionIds: string[] }[] = [];
    let attempts = 0;
    const server = { loads: 0, saves };
    respond(async (url, init) => {
      if (init?.method !== "PUT") {
        if (isFeed(url)) server.loads++;
        return Response.json({
          ...listing,
          transactions: listed.map((row) => ({
            ...row,
            expenseCategoryId: stored.get(row.id) ?? null,
          })),
        });
      }
      await options.hold;
      if (options.fail?.(attempts++)) {
        return Response.json({ error: "Could not save." }, { status: 500 });
      }
      const body = JSON.parse(String(init.body));
      saves.push(body);
      for (const id of body.transactionIds) stored.set(id, body.categoryId);
      return Response.json(body);
    });
    return server;
  }

  it("selects all, a range with Shift, or none, then categorizes the selection in one save", async () => {
    const { saves } = serveCategories({});
    await mountFinance();
    const all = () => checkbox("Select all shown transactions");
    expect(finance.container.textContent).toContain(
      "Select transactions to categorize them together",
    );

    await check("Select Lunch");
    await check("Select Taxi", true);
    expect(checkedRows()).toEqual(["Lunch", "Supplies", "Taxi"]);
    expect(finance.container.textContent).toContain("3 selected");
    const partial = checkbox("Clear selection");
    expect(partial.indeterminate).toBe(true);
    expect(partial.checked).toBe(false);
    // A partial selection clears first, as in Gmail; the next click selects all.
    await check("Clear selection");
    expect(checkedRows()).toEqual([]);
    await act(async () => {
      all().dispatchEvent(
        new dom.MouseEvent("click", { bubbles: true }) as unknown as MouseEvent,
      );
    });
    expect(checkedRows()).toEqual(["Coffee", "Lunch", "Supplies", "Taxi"]);
    expect(checkbox("Clear selection").checked).toBe(true);
    await check("Select Coffee");

    await setBulkCategory("travel");
    expect(saves).toEqual([
      { categoryId: "travel", transactionIds: ["Lunch", "Supplies", "Taxi"] },
    ]);
    expect(rows.map(({ id }) => categoryOf(id))).toEqual([
      "",
      "travel",
      "travel",
      "travel",
    ]);
    expect(checkedRows()).toEqual([]);
    expect(finance.container.textContent).not.toContain("3 selected");

    // Rows already in the category are not sent again; others move from theirs.
    await check("Select Coffee");
    await check("Select Lunch");
    await setBulkCategory("uncategorized");
    expect(saves.at(-1)).toEqual({
      categoryId: null,
      transactionIds: ["Lunch"],
    });
    expect(categoryOf("Lunch")).toBe("");
  });

  it("restores and names the rows when saving fails, and retries them", async () => {
    const { saves } = serveCategories({ fail: (attempt) => attempt === 0 });
    await mountFinance();
    await check("Select Coffee");
    await check("Select Supplies");
    await setBulkCategory("meals");
    expect(finance.container.textContent).toContain("Could not save.");
    expect(finance.container.textContent).toContain(
      "Category not saved for Coffee and Supplies.",
    );
    expect(rows.map(({ id }) => categoryOf(id))).toEqual(["", "", "", ""]);

    await click("Retry");
    expect(saves).toEqual([
      { categoryId: "meals", transactionIds: ["Coffee", "Supplies"] },
    ]);
    expect(categoryOf("Coffee")).toBe("meals");
    expect(finance.container.textContent).not.toContain("Could not save.");
  });

  it("starts a new selection whichever control changes the filters", async () => {
    respond(() => Response.json(listing));
    await mountFinance();
    await check("Select Coffee");
    await click("Uncategorized expenses");
    expect(checkedRows()).toEqual([]);
    expect(finance.container.textContent).not.toContain("1 selected");
    // An account card changes the filters outside the filter toolbar.
    await check("Select Lunch");
    await click("Checking");
    expect(checkedRows()).toEqual([]);
    await check("Select Taxi");
    await click("All accounts");
    expect(checkedRows()).toEqual([]);
    // Returning to the earlier filters does not bring their selection back.
    await check("Select Coffee");
    await click("Checking");
    await click("All accounts");
    expect(checkedRows()).toEqual([]);
  });

  for (const outcome of ["saved", "failed"] as const) {
    it(`settles on the server's rows when a load lands during a bulk save that ${outcome}`, async () => {
      const save = Promise.withResolvers<void>();
      const server = serveCategories({
        fail: () => outcome === "failed",
        hold: save.promise,
      });
      const navigate = await mountFinance();
      await check("Select Coffee");
      await setBulkCategory("meals");
      expect(categoryOf("Coffee")).toBe("meals");
      // A load mid-save (here, leaving and coming back) reads the rows as the
      // server has them now; the change still on its way shows over them.
      await navigate("/finance/categories");
      await navigate("/finance");
      expect(categoryOf("Coffee")).toBe("meals");
      const before = server.loads;
      await act(async () => save.resolve());
      expect(server.loads).toBe(before + 1);
      expect(categoryOf("Coffee")).toBe(outcome === "saved" ? "meals" : "");
    });
  }

  it("keeps the batches that saved when a later one fails, and retries only the rest", async () => {
    const server = serveCategories({
      fail: (attempt) => attempt === 1,
      transactions: manyRows(252),
    });
    await mountFinance();
    await click("Load more transactions");
    await check("Select all shown transactions");
    await setBulkCategory("meals");
    expect(finance.container.textContent).toContain("Could not save.");
    expect(
      server.saves.map(({ transactionIds }) => transactionIds.length),
    ).toEqual([250]);
    // The first batch stays categorized; the refused rows go back.
    expect(categoryOf("Row 0")).toBe("meals");
    expect(categoryOf("Row 249")).toBe("meals");
    expect(categoryOf("Row 250")).toBe("");
    expect(categoryOf("Row 251")).toBe("");
    expect(finance.container.textContent).toContain(
      "Category not saved for Row 250 and Row 251.",
    );

    await click("Retry");
    // The retry sends one request, for the refused rows only.
    expect(server.saves.slice(1)).toEqual([
      { categoryId: "meals", transactionIds: ["Row 250", "Row 251"] },
    ]);
    expect(categoryOf("Row 251")).toBe("meals");
    expect(finance.container.textContent).not.toContain("Could not save.");
  });

  it("clears what is shown when a bulk save finds access gone", async () => {
    let refused = false;
    respond((_url, init) => {
      if (init?.method === "PUT") {
        refused = true;
        return Response.json(
          { error: "Finance access required." },
          { status: 403 },
        );
      }
      return refused
        ? Response.json({ error: "Service unavailable." }, { status: 503 })
        : Response.json(listing);
    });
    await mountFinance();
    await check("Select Coffee");
    await setBulkCategory("meals");
    expect(rowNames()).toEqual([]);
    expect(finance.container.textContent).toContain("Finance access required.");
  });

  it("saves more than one request's worth of rows in batches", async () => {
    const many = manyRows(251);
    const saves: string[][] = [];
    respond(async (_url, init) => {
      if (init?.method !== "PUT") {
        return Response.json({ ...listing, transactions: many });
      }
      const body = JSON.parse(String(init.body));
      saves.push(body.transactionIds);
      return Response.json(body);
    });
    await mountFinance();
    // Select all takes the rows shown: show the rest first.
    await check("Select all shown transactions");
    expect(finance.container.textContent).toContain("250 selected");
    await check("Clear selection");
    await click("Load more transactions");
    await check("Select all shown transactions");
    expect(finance.container.textContent).toContain("251 selected");
    await setBulkCategory("meals");
    expect(saves.map((ids) => ids.length)).toEqual([250, 1]);
    expect(saves.flat()).toEqual(many.map(({ id }) => id));
  });
});
