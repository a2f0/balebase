import { describe, expect, it } from "bun:test";
import {
  carriedAddress,
  carriedReport,
  changedListing,
  changedPeriod,
  type FinanceAddress,
  financePageName,
  type ListingChange,
  type ListingDefaults,
  listingAt,
  listsPayeeOf,
  ofListedAccounts,
  reportPeriodAt,
  totalsCategoryOf,
  unfiltered,
} from "./financeAddress";

const plain: ListingDefaults = { view: "list", year: null };
/** The Account choices to open on the current year, by payee. */
const chosen: ListingDefaults = { view: "payees", year: 2027 };
const meals = "/finance/expenses/category/meals";
const report = "/finance/reports/category/meals";

function at(path: string): FinanceAddress {
  const { pathname, search } = new URL(path, "http://localhost");
  return { pathname, search };
}

describe("listingAt", () => {
  it("lists everything, newest first, without a word from the address", () => {
    expect(listingAt(at("/finance"), plain)).toEqual({
      filters: {
        accountIds: [],
        categorySlug: null,
        name: null,
        uncategorized: false,
        year: null,
      },
      search: "",
      sort: "newest",
      view: "list",
    });
  });

  it("opens as the person chose in Account, unless the address says", () => {
    expect(listingAt(at("/finance"), chosen)).toMatchObject({
      filters: { year: 2027 },
      sort: "count",
      view: "payees",
    });
    expect(listingAt(at("/finance?view=list&year=all"), chosen)).toMatchObject({
      filters: { year: null },
      view: "list",
    });
  });

  it("reads every filter", () => {
    expect(
      listingAt(
        at(
          `${meals}?account=a&account=b&q=caf%C3%A9&sort=-total&view=payees&year=2026`,
        ),
        plain,
      ),
    ).toMatchObject({
      filters: {
        accountIds: ["a", "b"],
        categorySlug: "meals",
        uncategorized: false,
        year: 2026,
      },
      search: "café",
      sort: "-total",
      view: "payees",
    });
  });

  it("lists one payee's transactions, whichever view it was opened from", () => {
    expect(
      listingAt(at("/finance?payee=A%26B&sort=total&view=payees"), plain),
    ).toMatchObject({
      filters: { name: "A&B" },
      sort: "newest",
      view: "list",
    });
  });

  it("ignores values it does not know", () => {
    expect(
      listingAt(at("/finance?sort=up&view=map&year=20x6"), plain),
    ).toMatchObject({ filters: { year: null }, sort: "newest", view: "list" });
  });
});

it("narrows nothing by an account Finance does not have", () => {
  const listing = listingAt(at("/finance?account=a&account=gone"), plain);
  const named = (accounts: { id: string }[] | undefined) =>
    ofListedAccounts(listing, accounts).filters.accountIds;
  expect(named([{ id: "a" }, { id: "b" }])).toEqual(["a"]);
  // Another organization's, which may have none at all.
  expect(named([{ id: "c" }])).toEqual([]);
  expect(named([])).toEqual([]);
  // Nothing has loaded to tell by yet.
  expect(named(undefined)).toEqual(["a", "gone"]);
});

describe("changedListing", () => {
  it.each<[string, string, ListingChange, string]>([
    ["sets a year", "/finance", { year: 2026 }, "/finance?year=2026"],
    ["leaves out a default", "/finance?year=2026", { year: null }, "/finance"],
    [
      "replaces the accounts",
      "/finance?account=a&account=b",
      { accountIds: ["b", "c"] },
      "/finance?account=b&account=c",
    ],
    [
      "names the category in the path",
      "/finance?year=2026",
      { categorySlug: null, uncategorized: true },
      "/finance/expenses/category/uncategorized?year=2026",
    ],
    ["clears the category", meals, { categorySlug: null }, "/finance"],
    [
      "opens a payee over the list it is in",
      `${meals}?sort=total&view=payees`,
      { name: "A&B" },
      `${meals}?payee=A%26B&sort=total&view=payees`,
    ],
    [
      "returns from a payee to the same list",
      `${report}?payee=Shell&period=last-month&view=payees`,
      { name: null },
      `${report}?period=last-month&view=payees`,
    ],
    [
      "clears every filter but not the view",
      `${meals}?account=a&q=tea&view=payees&year=2026`,
      unfiltered,
      "/finance?view=payees",
    ],
    [
      "drops what one visit brought, such as Plaid's state",
      "/finance?oauth_state_id=1&q=tea",
      { sort: "payee" },
      "/finance?q=tea&sort=payee",
    ],
  ])("%s", (_name, from, change, to) => {
    expect(changedListing(at(from), change, plain)).toBe(to);
  });

  it("writes what differs from the person's Account choices", () => {
    expect(
      changedListing(at("/finance"), { view: "list", year: null }, chosen),
    ).toBe("/finance?view=list&year=all");
    expect(
      changedListing(
        at("/finance?view=list&year=all"),
        { view: "payees", year: 2027 },
        chosen,
      ),
    ).toBe("/finance");
  });
});

it("carries the year and accounts between pages, and dates within Reports", () => {
  const { search } = at(
    "/finance?account=a&payee=Shell&period=all-time&q=tea&year=2026",
  );
  // A rule's address says its payee, which is not the list's.
  expect(carriedAddress("/finance/rules?payee=Arco", search)).toBe(
    "/finance/rules?account=a&payee=Arco&year=2026",
  );
  expect(carriedAddress("/finance/categories", search)).toBe(
    "/finance/categories?account=a&year=2026",
  );
  expect(carriedReport(report, search)).toBe(
    `${report}?account=a&period=all-time&year=2026`,
  );
});

it("tells a payee's page from Rules with a payee filled in", () => {
  const payee = "/finance?payee=Shell";
  expect(financePageName(at("/finance?payee=Shell&year=2026"))).toBe(payee);
  expect(financePageName(at(`${meals}?payee=Shell`))).toBe(payee);
  expect(financePageName(at(`${report}?payee=Shell`))).toBe(payee);
  expect(financePageName(at("/finance/rules?payee=Shell"))).toBe("/finance");
  expect(financePageName(at("/finance?payee="))).toBe("/finance");
});

it("knows the list a payee's page is part of", () => {
  const overview = at(`${meals}?payee=Shell`);
  expect(listsPayeeOf(overview, at("/finance?view=payees"))).toBe(true);
  expect(listsPayeeOf(overview, at("/finance?payee=Arco"))).toBe(false);
  expect(listsPayeeOf(overview, at(report))).toBe(false);
  const reported = at(`${report}?payee=Shell`);
  expect(listsPayeeOf(reported, at(report))).toBe(true);
  expect(listsPayeeOf(reported, at("/finance/reports"))).toBe(false);
  // Chosen for the payee, other dates carry back to the category.
  const earlier = at(`${report}?payee=Shell&period=last-month`);
  expect(listsPayeeOf(earlier, at(report))).toBe(false);
  expect(listsPayeeOf(earlier, at(`${report}?period=last-month`))).toBe(true);
});

it("knows the totals a category is one of, for the same dates", () => {
  const totals = at("/finance/reports?period=last-month&year=2026");
  expect(totalsCategoryOf(at(`${report}?period=last-month`), totals)).toBe(
    true,
  );
  expect(totalsCategoryOf(at(report), totals)).toBe(false);
  expect(totalsCategoryOf(at(report), at("/finance"))).toBe(false);
});

describe("report periods", () => {
  const today = new Date(2027, 0, 15);

  it("reads a preset or custom dates, and this month otherwise", () => {
    expect(reportPeriodAt("", today)).toEqual({
      preset: "this-month",
      range: { from: "2027-01-01", to: "2027-01-15" },
    });
    expect(reportPeriodAt("?period=last-month", today).range).toEqual({
      from: "2026-12-01",
      to: "2026-12-31",
    });
    expect(
      reportPeriodAt("?from=2026-02-03&period=custom&to=soon", today),
    ).toEqual({ preset: "custom", range: { from: "2026-02-03", to: null } });
    expect(
      reportPeriodAt("?from=2026-02-31&period=custom&to=2026-13-01", today)
        .range,
    ).toEqual({ from: null, to: null });
  });

  it("writes dates only for a custom period", () => {
    const range = { from: "2026-02-03", to: null };
    const custom = changedPeriod(at("/finance/reports?year=2026"), {
      preset: "custom",
      range,
    });
    expect(custom).toBe(
      "/finance/reports?from=2026-02-03&period=custom&year=2026",
    );
    expect(changedPeriod(at(custom), { preset: "all-time", range })).toBe(
      "/finance/reports?period=all-time&year=2026",
    );
    expect(changedPeriod(at(custom), { preset: "this-month", range })).toBe(
      "/finance/reports?year=2026",
    );
  });
});
