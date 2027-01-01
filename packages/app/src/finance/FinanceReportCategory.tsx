import { BackLink } from "../routing/BackLink";
import {
  type ExpenseCategoryFilters,
  financeReportsPath,
} from "../workspace/workspacePaths";
import type { ReportRange } from "./expenseReport";
import { FinanceSavedCopyBanner } from "./FinanceSavedCopyBanner";
import { FinanceTransactionHistory } from "./FinanceTransactionHistory";
import {
  carriedReport,
  type FinanceAddress,
  totalsCategoryOf,
  withFilters,
} from "./financeAddress";
import type { OverviewHandlers } from "./financeOverviewHandlers";
import { reportTransactions } from "./financeTransactions";
import { PayeeBack } from "./PayeeBack";
import type { FinanceState } from "./useFinanceData";

/** What a report category's list reads and acts with. */
export type ReportCategoryProps = Pick<
  OverviewHandlers,
  | "busy"
  | "carriedPath"
  | "categorizesAtOnce"
  | "listing"
  | "listingPath"
  | "onAnnotate"
  | "onCategorize"
  | "onCreateRule"
  | "onListingChange"
  | "onNavigate"
  | "paging"
> &
  Pick<
    FinanceState,
    "data" | "loadError" | "loading" | "refreshing" | "savedCopy" | "saving"
  > & { address: FinanceAddress; onReload: () => Promise<void> };

/**
 * The way up, above the report's period: from one payee's expenses to its
 * category's, and from those to every category's total.
 */
export function ReportCategoryBack({
  category,
  ...props
}: Pick<
  ReportCategoryProps,
  "address" | "data" | "listing" | "listingPath" | "onNavigate"
> & { category: ExpenseCategoryFilters }) {
  const { address, data, listing, onNavigate } = props;
  if (listing.filters.name !== null)
    return (
      <PayeeBack {...props}>
        {categoryTitle(category, data?.categories ?? [])}
      </PayeeBack>
    );
  return (
    <div>
      <BackLink
        href={carriedReport(financeReportsPath, address.search)}
        isList={(pathname, search) =>
          totalsCategoryOf(address, { pathname, search })
        }
        onNavigate={onNavigate}
      >
        All categories
      </BackLink>
    </div>
  );
}

/**
 * The expenses one category's total counts in the report's period, from the
 * transactions saved on this device, to review or recategorize in place.
 */
export function FinanceReportCategory({
  address: _,
  category,
  data,
  loading,
  range,
  refreshing,
  savedCopy,
  ...props
}: ReportCategoryProps & {
  category: ExpenseCategoryFilters;
  range: ReportRange;
}) {
  const categories = data?.categories ?? [];
  // The report's dates apply here, not the year and accounts of the overview.
  const listing = withFilters(props.listing, { accountIds: [], year: null });
  const { filters } = listing;
  // A load that failed before any transactions arrived matched nothing yet.
  const unread = loading || (props.loadError && !data?.transactions.length);
  const matching =
    unread || !data
      ? undefined
      : reportTransactions(data.transactions, filters, range, categories);
  return (
    <>
      <FinanceSavedCopyBanner onReload={props.onReload} savedCopy={savedCopy} />
      <FinanceTransactionHistory
        {...props}
        accountName={undefined}
        busy={props.busy}
        categories={categories}
        listing={listing}
        matching={matching}
        refreshing={refreshing}
        report
        title={filters.name ?? categoryTitle(category, categories)}
      />
    </>
  );
}

function categoryTitle(
  { categorySlug, uncategorized }: ExpenseCategoryFilters,
  categories: { name: string; slug: string }[],
) {
  if (uncategorized) return "Uncategorized";
  return (
    categories.find(({ slug }) => slug === categorySlug)?.name ??
    categorySlug ??
    ""
  );
}
