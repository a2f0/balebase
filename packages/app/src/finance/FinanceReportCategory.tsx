import type { FinanceFilters } from "@balebase/client-sdk";
import { useState } from "react";
import { AppButtonLink } from "../shared/AppLink";
import {
  type ExpenseCategoryFilters,
  financeReportsPath,
} from "../workspace/workspacePaths";
import type { ReportRange } from "./expenseReport";
import { FinanceSavedCopyBanner } from "./FinanceSavedCopyBanner";
import { FinanceTransactionHistory } from "./FinanceTransactionHistory";
import type { OverviewHandlers } from "./financeOverviewHandlers";
import { reportTransactions } from "./financeTransactions";
import {
  type FinanceListingState,
  initialFilters,
  transactionPageSize,
} from "./useFinanceData";

/** What a report category's list reads and acts with. */
export type ReportCategoryProps = Pick<
  OverviewHandlers,
  | "busy"
  | "onAnnotate"
  | "onCategorize"
  | "onCategorizeMany"
  | "onCreateRule"
  | "onNavigate"
> &
  Pick<
    FinanceListingState,
    "data" | "loadError" | "loading" | "refreshing" | "savedCopy" | "saving"
  > & { onReload: () => Promise<void> };

/** A way back to every category's total, above the report's period. */
export function ReportCategoryBack({
  onNavigate,
}: Pick<OverviewHandlers, "onNavigate">) {
  return (
    <div>
      <AppButtonLink
        href={financeReportsPath}
        icon="arrowLeft"
        onNavigate={onNavigate}
        size="sm"
        variant="ghost"
      >
        All categories
      </AppButtonLink>
    </div>
  );
}

/**
 * The expenses one category's total counts in the report's period, from the
 * transactions saved on this device, to review or recategorize in place.
 */
export function FinanceReportCategory({
  busy,
  category,
  data,
  loadError,
  loading,
  onAnnotate,
  onCategorize,
  onCategorizeMany,
  onCreateRule,
  onNavigate,
  onReload,
  range,
  refreshing,
  savedCopy,
  saving,
}: ReportCategoryProps & {
  category: ExpenseCategoryFilters;
  range: ReportRange;
}) {
  // Kept apart from the overview's filters, which its own paths select.
  const [name, setName] = useState<string | null>(null);
  const [visible, setVisible] = useState(transactionPageSize);
  const categories = data?.categories ?? [];
  const filters: FinanceFilters = { ...initialFilters, ...category, name };
  // A load that failed before any transactions arrived matched nothing yet.
  const unread = loading || (loadError && !data?.transactions.length);
  const matching =
    unread || !data
      ? undefined
      : reportTransactions(data.transactions, filters, range, categories);
  return (
    <>
      <FinanceSavedCopyBanner onReload={onReload} savedCopy={savedCopy} />
      <FinanceTransactionHistory
        accountName={undefined}
        busy={busy || refreshing}
        categories={categories}
        filters={filters}
        loadError={loadError}
        matching={matching}
        onAnnotate={onAnnotate}
        onCategorize={onCategorize}
        onCategorizeMany={onCategorizeMany}
        onClearFilter={() => undefined}
        onCreateRule={onCreateRule}
        onFiltersChange={(next) => {
          setName(next.name);
          setVisible(transactionPageSize);
        }}
        onLoadMore={async () => {
          setVisible((count) => count + transactionPageSize);
          return true;
        }}
        onNavigate={onNavigate}
        onReload={onReload}
        report={{ range, title: categoryTitle(category, categories) }}
        saving={saving}
        visible={visible}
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
