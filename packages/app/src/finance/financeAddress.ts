import type { FinanceFilters } from "@balebase/client-sdk";
import {
  expenseCategoryFiltersFor,
  financeOverviewPath,
  financePath,
  financeReportsPath,
  isFinanceOverview,
  listsTransactions,
  reportCategoryFiltersFor,
} from "../workspace/workspacePaths";
import {
  presetRange,
  type ReportPreset,
  type ReportRange,
  reportPresets,
} from "./expenseReport";
import type { TransactionSort } from "./financeTransactions";
import type { PayeeSort } from "./payeeGroups";

/**
 * What Finance's addresses say. The path names the page and its category; the
 * query says how its list is narrowed, so an address can be bookmarked and
 * Back returns to the list it was. Parameters at their defaults are left out.
 *
 * | Parameter              | Says                                            |
 * | ---------------------- | ----------------------------------------------- |
 * | `account` (repeatable) | the accounts listed; all without it             |
 * | `year`                 | a year, or `all`; the Account choice without it |
 * | `view`                 | `list`, or `payees` for one row per payee       |
 * | `payee`                | one payee, whose transactions are then a page   |
 * | `q`, `sort`            | the search text and order                       |
 * | `period`, `from`, `to` | Reports' dates; the last two only for `custom`  |
 */
export interface FinanceAddress {
  pathname: string;
  search: string;
}

/** How the transactions are listed: one row each, or one per payee. */
export type TransactionView = "list" | "payees";

export type TransactionListing = { filters: FinanceFilters; search: string } & (
  | { sort: TransactionSort; view: "list" }
  | { sort: PayeeSort; view: "payees" }
);

export type ListingChange = Partial<
  FinanceFilters & {
    search: string;
    sort: PayeeSort | TransactionSort;
    view: TransactionView;
  }
>;

/** Every filter off: every transaction, of every year. */
export const unfiltered: FinanceFilters & { search: string } = {
  accountIds: [],
  categorySlug: null,
  name: null,
  search: "",
  uncategorized: false,
  year: null,
};

/** How lists open without a word from the address (the Account choices). */
export interface ListingDefaults {
  view: TransactionView;
  year: number | null;
}

/** Narrows every page, so the tabs carry it from one to the next. */
const shared = ["account", "year"];
const period = ["from", "period", "to"];
const list = ["payee", "q", "sort", "view"];

const listSorts: TransactionSort[] = ["newest", "payee", "-payee"];
const payeeSorts: PayeeSort[] = ["count", "payee", "-payee", "total", "-total"];

/** The payee an address is the page of, if it is one: Rules names one too. */
function payeeAt({ pathname, search }: FinanceAddress) {
  if (!listsTransactions(pathname)) return null;
  return new URLSearchParams(search).get("payee") || null;
}

export function listingAt(
  { pathname, search }: FinanceAddress,
  defaults: ListingDefaults,
): TransactionListing {
  const query = new URLSearchParams(search);
  const name = payeeAt({ pathname, search });
  const listing = {
    filters: {
      ...(reportCategoryFiltersFor(pathname) ??
        expenseCategoryFiltersFor(pathname)),
      accountIds: query.getAll("account"),
      name,
      year: yearOf(query.get("year"), defaults.year),
    },
    search: query.get("q") ?? "",
  };
  const view = query.get("view") ?? defaults.view;
  // One payee's transactions are always listed; `view` is what Back shows.
  return view === "payees" && name === null
    ? { ...listing, sort: oneOf(payeeSorts, query.get("sort")), view }
    : { ...listing, sort: oneOf(listSorts, query.get("sort")), view: "list" };
}

export function withFilters<Listing extends TransactionListing>(
  listing: Listing,
  filters: Partial<FinanceFilters>,
): Listing {
  return { ...listing, filters: { ...listing.filters, ...filters } };
}

/**
 * The listing without accounts Finance does not have: an address may name a
 * disconnected one, or another organization's after switching.
 */
export function ofListedAccounts(
  listing: TransactionListing,
  accounts: { id: string }[] | undefined,
) {
  if (!accounts) return listing;
  return withFilters(listing, {
    accountIds: listing.filters.accountIds.filter((listed) =>
      accounts.some(({ id }) => id === listed),
    ),
  });
}

/** The address of the same list with `change` made to it. */
export function changedListing(
  { pathname, search }: FinanceAddress,
  change: ListingChange,
  defaults: ListingDefaults,
) {
  const query = kept(search, [...shared, ...period, ...list]);
  if (change.accountIds) {
    query.delete("account");
    for (const id of change.accountIds) query.append("account", id);
  }
  if (change.year !== undefined)
    set(query, "year", String(change.year ?? "all"), yearText(defaults));
  if (change.view) set(query, "view", change.view, defaults.view);
  if (change.name !== undefined) set(query, "payee", change.name);
  if (change.search !== undefined) set(query, "q", change.search);
  // A view ignores an order only the other has, which then keeps it.
  if (change.sort) set(query, "sort", change.sort, "newest", "count");
  const path =
    change.categorySlug === undefined && change.uncategorized === undefined
      ? pathname
      : financeOverviewPath({
          categorySlug: change.categorySlug ?? null,
          uncategorized: change.uncategorized ?? false,
        });
  return addressOf(path, query);
}

/** `path` with what Finance's pages share, such as the year, carried over. */
export function carriedAddress(path: string, search: string) {
  const [pathname = path, own] = path.split("?");
  return addressOf(
    pathname,
    new URLSearchParams([...kept(search, shared), ...new URLSearchParams(own)]),
  );
}

/** `path` in Reports, with the report's dates carried over too. */
export function carriedReport(path: string, search: string) {
  return addressOf(path, kept(search, [...shared, ...period]));
}

/** Finance is one page that changes, and a payee's opens over its list. */
export function financePageName(address: FinanceAddress) {
  const payee = payeeAt(address);
  return payee === null ? financePath : `${financePath}?payee=${payee}`;
}

/** Whether `from` shows the list that `address` shows one payee of. */
export function listsPayeeOf(address: FinanceAddress, from: FinanceAddress) {
  if (payeeAt(from) !== null) return false;
  return isFinanceOverview(address.pathname)
    ? isFinanceOverview(from.pathname)
    : reportsFor(address.pathname, address, from);
}

/** Whether `from` shows the totals that `address` lists one category of. */
export function totalsCategoryOf(
  address: FinanceAddress,
  from: FinanceAddress,
) {
  return reportsFor(financeReportsPath, address, from);
}

/**
 * Whether `from` is the report at `path`, for the dates `address` has. A
 * report left for other dates is not what its way up leads to: those carry.
 */
function reportsFor(
  path: string,
  address: FinanceAddress,
  from: FinanceAddress,
) {
  const dates = ({ search }: FinanceAddress) =>
    addressOf("", kept(search, period));
  return from.pathname === path && dates(from) === dates(address);
}

export type ReportPeriod = { preset: ReportPreset; range: ReportRange };

export function reportPeriodAt(search: string, today: Date): ReportPeriod {
  const query = new URLSearchParams(search);
  const preset = oneOf(
    reportPresets.map(({ preset }) => preset),
    query.get("period"),
  );
  return preset === "custom"
    ? {
        preset,
        range: { from: dateOf(query, "from"), to: dateOf(query, "to") },
      }
    : { preset, range: presetRange(preset, today) };
}

/** The address of the same report for another period. */
export function changedPeriod(
  { pathname, search }: FinanceAddress,
  { preset, range }: ReportPeriod,
) {
  const query = kept(search, [...shared, ...list]);
  set(query, "period", preset, "this-month");
  if (preset === "custom") {
    set(query, "from", range.from);
    set(query, "to", range.to);
  }
  return addressOf(pathname, query);
}

function addressOf(path: string, query: URLSearchParams) {
  query.sort();
  return query.size ? `${path}?${query}` : path;
}

/** Only these parameters: others, such as Plaid's, are for one visit. */
function kept(search: string, names: string[]) {
  return new URLSearchParams(
    [...new URLSearchParams(search)].filter(([name]) => names.includes(name)),
  );
}

/** Sets a parameter, or leaves it out when empty or one of `defaults`. */
function set(
  query: URLSearchParams,
  name: string,
  value: string | null,
  ...defaults: string[]
) {
  if (value && !defaults.includes(value)) query.set(name, value);
  else query.delete(name);
}

/** `value` if it is one of `options`, or else the first. */
function oneOf<Option extends string>(
  options: readonly Option[],
  value: string | null,
) {
  return (options.find((option) => option === value) ?? options[0]) as Option;
}

function yearOf(value: string | null, otherwise: number | null) {
  if (value === "all") return null;
  return value && /^\d{4}$/.test(value) ? Number(value) : otherwise;
}

function yearText({ year }: ListingDefaults) {
  return String(year ?? "all");
}

function dateOf(query: URLSearchParams, name: string) {
  const value = query.get(name);
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  // A day its month does not have is refused, or becomes one of the next.
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().startsWith(value)
    ? value
    : null;
}
