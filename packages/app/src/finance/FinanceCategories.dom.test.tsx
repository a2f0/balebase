import { describe, expect, it } from "bun:test";
import { act } from "react";
import { installDom } from "../testing/dom";
import { IntersectionObserverFixture } from "../testing/intersectionObserver";
import { createFinanceDomHarness } from "./financeDomFixture";
import {
  financeData as data,
  datedTransactions as dated,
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
const {
  button,
  choose,
  click,
  follow,
  menuItems,
  mountFinance,
  openRowMenu,
  respond,
  rowNames,
} = finance;

describe("Finance categories and rules", () => {
  it("counts and sums categories in the period the overview filters by", async () => {
    respond(() =>
      Response.json({
        ...data,
        categories: [
          {
            id: "meals",
            name: "Meals",
            slug: "meals",
            transactionCount: 3,
            transactionCountsByYear: [
              {
                totals: [{ currencyCode: "USD", total: -10 }],
                transactionCount: 1,
                year: year - 1,
              },
              {
                totals: [{ currencyCode: "USD", total: -25.5 }],
                transactionCount: 2,
                year,
              },
            ],
          },
          {
            id: "travel",
            name: "Travel",
            slug: "travel",
            transactionCount: 2,
            transactionCountsByYear: [
              {
                totals: [
                  { currencyCode: "EUR", total: -7 },
                  { currencyCode: "USD", total: 3 },
                ],
                transactionCount: 2,
                year: year - 1,
              },
            ],
          },
        ],
        transactions: [
          transaction("This year", {
            expenseCategoryId: "meals",
            transactionDate: `${year}-02-01`,
          }),
          transaction("Last year", {
            expenseCategoryId: "meals",
            transactionDate: `${year - 1}-02-01`,
          }),
        ],
      }),
    );
    const counts = () =>
      [...finance.container.querySelectorAll(".rowInteractive")].map(
        (row) =>
          `${row.querySelector(".rowTitle")?.textContent}: ${row.querySelector(".rowMeta")?.textContent}${
            row.querySelector(".financeAmount")
              ? ` = ${[...row.querySelectorAll(".financeAmount > span")]
                  .map((amount) => amount.textContent)
                  .join(" · ")}`
              : ""
          }`,
      );
    await mountFinance("/finance/categories");
    expect(button("All time").getAttribute("aria-pressed")).toBe("true");
    expect(counts()).toEqual([
      "Meals: 3 transactions = -$35.50",
      "Travel: 2 transactions = -EUR\u00a07.00 · USD\u00a03.00",
    ]);
    await click("Current year");
    expect(finance.currentPath).toBe(`/finance/categories?year=${year}`);
    expect(counts()).toEqual([
      "Meals: 2 transactions = -$25.50",
      "Travel: 0 transactions",
    ]);
    await click("Previous year");
    expect(counts()).toEqual([
      "Meals: 1 transaction = -$10.00",
      "Travel: 2 transactions = -EUR\u00a07.00 · USD\u00a03.00",
    ]);
    // The period is the overview's: it holds there and back.
    await follow("Overview");
    expect(button("Previous year").getAttribute("aria-pressed")).toBe("true");
    await click("Current year");
    await follow("Categories");
    expect(button("Current year").getAttribute("aria-pressed")).toBe("true");
    // A category opens its transactions in the same period.
    await click("Meals");
    expect(finance.currentPath).toBe(
      `/finance/expenses/category/meals?year=${year}`,
    );
    expect(button("Current year").getAttribute("aria-pressed")).toBe("true");
    expect(rowNames()).toEqual(["This year"]);
  });

  it("hides categories with no transactions in the period", async () => {
    respond(() =>
      Response.json({
        ...data,
        categories: [
          {
            id: "meals",
            name: "Meals",
            slug: "meals",
            transactionCount: 1,
            transactionCountsByYear: [
              { totals: [], transactionCount: 1, year: year - 1 },
            ],
          },
        ],
      }),
    );
    dom.localStorage.setItem("balebase.finance-hide-empty-categories", "true");
    try {
      await mountFinance("/finance/categories");
      expect(finance.container.querySelectorAll(".rowTitle")).toHaveLength(1);
      await click("Current year");
      expect(finance.container.querySelectorAll(".rowTitle")).toHaveLength(0);
      expect(finance.container.textContent).toContain(
        `No categories have transactions in ${year}`,
      );
      expect(finance.container.textContent).toContain(
        `1 category with no transactions in ${year} is hidden.`,
      );
    } finally {
      dom.localStorage.clear();
    }
  });

  it("hides categories with no transactions and remembers the choice", async () => {
    respond(() =>
      Response.json({
        ...data,
        categories: [
          {
            id: "meals",
            name: "Meals",
            slug: "meals",
            transactionCount: 2,
            transactionCountsByYear: [
              { totals: [], transactionCount: 2, year },
            ],
          },
          {
            id: "travel",
            name: "Travel",
            slug: "travel",
            transactionCount: 0,
            transactionCountsByYear: [],
          },
          {
            id: "gifts",
            name: "Gifts",
            slug: "gifts",
            transactionCount: 0,
            transactionCountsByYear: [],
          },
        ],
      }),
    );
    const categoryNames = () =>
      [...finance.container.querySelectorAll(".rowTitle")].map(
        (row) => row.textContent,
      );
    const toggle = () => {
      const input = finance.container.querySelector<HTMLInputElement>(
        'input[role="switch"]',
      );
      if (!input) throw new Error("Missing switch");
      return input;
    };
    try {
      const navigate = await mountFinance("/finance/categories");
      expect(categoryNames()).toEqual(["Meals", "Travel", "Gifts"]);
      expect(toggle().checked).toBe(false);
      await act(async () => toggle().click());
      expect(categoryNames()).toEqual(["Meals"]);
      expect(finance.container.textContent).toContain(
        "2 categories with no transactions are hidden.",
      );
      expect(
        dom.localStorage.getItem("balebase.finance-hide-empty-categories"),
      ).toBe("true");
      await navigate("/finance");
      await navigate("/finance/categories");
      expect(toggle().checked).toBe(true);
      expect(categoryNames()).toEqual(["Meals"]);
      await act(async () => toggle().click());
      expect(categoryNames()).toEqual(["Meals", "Travel", "Gifts"]);
      expect(finance.container.textContent).not.toContain("are hidden");
    } finally {
      dom.localStorage.clear();
    }
  });

  it("says so when every category is hidden", async () => {
    respond(() => Response.json(data));
    dom.localStorage.setItem("balebase.finance-hide-empty-categories", "true");
    try {
      await mountFinance("/finance/categories");
      expect(finance.container.querySelectorAll(".rowTitle")).toHaveLength(0);
      expect(finance.container.textContent).toContain(
        "No categories have transactions yet",
      );
      expect(finance.container.textContent).toContain(
        "1 category with no transactions is hidden.",
      );
    } finally {
      dom.localStorage.clear();
    }
  });

  it("drills into one category from Categories, drops recategorized rows, and clears back to all", async () => {
    const categories = [
      {
        id: "category-1",
        name: "Meals",
        slug: "meals",
        transactionCount: 2,
        transactionCountsByYear: [{ totals: [], transactionCount: 2, year }],
      },
      {
        id: "category-2",
        name: "Travel",
        slug: "travel",
        transactionCount: 0,
        transactionCountsByYear: [],
      },
    ];
    const moved = new Set<string>();
    respond((_url, init) => {
      if (init?.method === "PUT") {
        for (const id of JSON.parse(String(init.body)).transactionIds)
          moved.add(id);
        return Response.json({ expenseCategoryId: "category-2" });
      }
      return Response.json({
        ...data,
        categories,
        transactions: [
          ...data.transactions,
          ...dated(["Lunch", "Dinner"], { expenseCategoryId: "category-1" }),
        ].map((row) =>
          moved.has(row.id) ? { ...row, expenseCategoryId: "category-2" } : row,
        ),
      });
    });
    await mountFinance("/finance/categories");
    await click("Meals");
    expect(finance.currentPath).toBe("/finance/expenses/category/meals");
    expect(rowNames()).toEqual(["Lunch", "Dinner"]);
    expect(button("Category: Meals").getAttribute("aria-pressed")).toBe("true");
    const select = finance.container.querySelector<HTMLSelectElement>(
      '[aria-label="Expense category for Lunch"]',
    );
    if (!select) throw new Error("Missing category picker");
    await act(async () => {
      select.value = "category-2";
      select.dispatchEvent(
        new dom.Event("change", { bubbles: true }) as unknown as Event,
      );
    });
    expect(rowNames()).toEqual(["Dinner"]);
    await click("Category: Meals");
    expect(finance.currentPath).toBe("/finance");
    // Supplies and Lunch share a date; the later ID comes first.
    expect(rowNames()).toEqual(["Coffee", "Supplies", "Lunch", "Dinner"]);
  });

  it("opens a category from its row's context menu, including an empty one", async () => {
    respond(() =>
      Response.json({
        ...data,
        categories: [
          {
            id: "travel",
            name: "Travel",
            slug: "travel",
            transactionCount: 0,
            transactionCountsByYear: [],
          },
        ],
      }),
    );
    await mountFinance("/finance/categories");
    const row = button("Travel").closest("li");
    if (!row) throw new Error("Missing category row");
    await act(async () => {
      row.dispatchEvent(
        new dom.MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: 20,
          clientY: 20,
        }) as unknown as MouseEvent,
      );
    });
    const menu = document.querySelector('[role="menu"]');
    expect(menu?.getAttribute("aria-label")).toBe("Actions for Travel");
    const show = [
      ...(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []),
    ].find((item) => item.textContent === "Show transactions");
    if (!show) throw new Error("Missing Show transactions");
    await act(async () => show.click());
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(button("Category: Travel").getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(finance.container.textContent).toContain(
      "No transactions match these filters",
    );
  });

  it("renames and deletes a category from its row's menu button", async () => {
    let categories = [
      {
        id: "travel",
        name: "Travel",
        slug: "travel",
        transactionCount: 0,
        transactionCountsByYear: [],
      },
    ];
    const writes: string[] = [];
    respond(async (url, init) => {
      const method = init?.method ?? "GET";
      if (method !== "GET") {
        writes.push(`${method} ${url.pathname} ${init?.body ?? ""}`);
        categories =
          method === "DELETE"
            ? []
            : [{ ...categories[0], name: "Trips" } as (typeof categories)[0]];
        return method === "DELETE"
          ? new Response(null, { status: 204 })
          : Response.json({
              category: { id: "travel", name: "Trips", slug: "trips" },
            });
      }
      return Response.json({ ...data, categories });
    });
    await mountFinance("/finance/categories");
    // Rename and Delete live in the row's menu, not as row buttons.
    expect(finance.container.querySelector(".rowActions")?.textContent).toBe(
      "",
    );
    await openRowMenu("Travel");
    expect(menuItems()).toEqual(["Show transactions", "Rename", "Delete"]);
    await choose("Rename");
    const field = finance.container.querySelector<HTMLInputElement>(
      '[aria-label="Rename Travel"] input',
    );
    if (!field) throw new Error("Missing rename field");
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        dom.HTMLInputElement.prototype,
        "value",
      )?.set?.call(field, "Trips");
      field.dispatchEvent(
        new dom.Event("input", { bubbles: true }) as unknown as Event,
      );
    });
    await click("Save");
    expect(button("Trips")).toBeDefined();
    await openRowMenu("Trips");
    await choose("Delete");
    await click("Delete category");
    expect(writes).toEqual([
      'PATCH /api/finance/categories/travel {"name":"Trips"}',
      "DELETE /api/finance/categories/travel ",
    ]);
    expect(finance.container.textContent).toContain(
      "No expense categories yet",
    );
  });

  it("opens Rules as its own tab", async () => {
    respond((url) =>
      url.pathname.endsWith("/categorization-rules")
        ? Response.json({ rules: [] })
        : Response.json(data),
    );
    const navigate = await mountFinance("/finance/categories");
    expect(finance.container.textContent).not.toContain("Categorization rules");
    await navigate("/finance/rules");
    expect(
      finance.container.querySelector('[aria-current="page"]')?.textContent,
    ).toBe("Rules");
    expect(finance.container.textContent).toContain("Categorization rules");
    expect(finance.container.textContent).not.toContain("Add a category");
  });

  it("opens a bookmarked category path with one load", async () => {
    let requests = 0;
    respond(() => {
      requests++;
      return Response.json({
        ...data,
        transactions: [
          ...data.transactions,
          transaction("Lunch", { expenseCategoryId: "meals" }),
        ],
      });
    });
    await mountFinance("/finance/expenses/category/meals");
    expect(requests).toBe(2);
    expect(rowNames()).toEqual(["Lunch"]);
    expect(button("Category: Meals").getAttribute("aria-pressed")).toBe("true");
    expect(
      finance.container.querySelector('[aria-current="page"]')?.textContent,
    ).toBe("Overview");
  });

  it("opens and leaves the bookmarked uncategorized path", async () => {
    respond(() =>
      Response.json({
        ...data,
        transactions: [
          ...data.transactions,
          transaction("Lunch", { expenseCategoryId: "meals" }),
        ],
      }),
    );
    await mountFinance("/finance/expenses/category/uncategorized");
    expect(button("Uncategorized expenses").getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(rowNames()).toEqual(["Coffee", "Supplies"]);
    await click("Uncategorized expenses");
    expect(finance.currentPath).toBe("/finance");
    expect(rowNames()).toEqual(["Coffee", "Supplies", "Lunch"]);
  });

  it("lists what an address says, such as Back's", async () => {
    respond(() =>
      Response.json({
        ...data,
        transactions: [
          ...data.transactions,
          transaction("Lunch", {
            expenseCategoryId: "meals",
            transactionDate: `${year - 1}-03-01`,
          }),
          transaction("Brunch", { expenseCategoryId: "meals" }),
        ],
      }),
    );
    const navigate = await mountFinance();
    await click("Previous year");
    const filtered = finance.currentPath;
    expect(rowNames()).toEqual(["Lunch"]);
    await navigate(`/finance/expenses/category/meals?q=lun&year=${year - 1}`);
    expect(button("Category: Meals").getAttribute("aria-pressed")).toBe("true");
    expect(button("Previous year").getAttribute("aria-pressed")).toBe("true");
    expect(rowNames()).toEqual(["Lunch"]);
    await navigate("/finance");
    expect(rowNames()).toHaveLength(4);
    await navigate(filtered);
    expect(button("Previous year").getAttribute("aria-pressed")).toBe("true");
    expect(rowNames()).toEqual(["Lunch"]);
  });

  it("explains a category path that matches no category", async () => {
    respond(() => Response.json({ ...data, transactions: [] }));
    await mountFinance("/finance/expenses/category/dining?year=2025");
    expect(button("Category: dining").getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(finance.container.textContent).toContain("Category not found");
    await click("View categories");
    expect(finance.currentPath).toBe("/finance/categories?year=2025");
  });

  it("removes newly categorized expenses immediately and restores them if saving fails", async () => {
    const save = Promise.withResolvers<Response>();
    respond((_url, init) =>
      init?.method === "PUT" ? save.promise : Response.json(data),
    );
    await mountFinance();
    await click("Uncategorized expenses");
    const select = finance.container.querySelector<HTMLSelectElement>(
      '[aria-label="Expense category for Coffee"]',
    );
    if (!select) throw new Error("Missing category picker");
    await act(async () => {
      select.value = "meals";
      select.dispatchEvent(
        new dom.Event("change", { bubbles: true }) as unknown as Event,
      );
    });
    expect(rowNames()).toEqual(["Supplies"]);
    await act(async () =>
      save.resolve(
        Response.json({ error: "Could not save category." }, { status: 500 }),
      ),
    );
    expect(rowNames()).toEqual(["Coffee", "Supplies"]);
    expect(finance.container.textContent).toContain("Could not save category.");
  });
});
