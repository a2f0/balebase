import type { FinanceFilters } from "@balebase/client-sdk";
import { Button } from "@balebase/ui/react";
import type { ExpenseCategory } from "@balebase/validators/finance";
import { FinancePeriodFilter } from "./FinancePeriodFilter";

/** Whether any filter narrows the list, or the payee's page it is on. */
export function hasTransactionFilters(filters: FinanceFilters) {
  return (
    filters.accountIds.length > 0 ||
    filters.categorySlug !== null ||
    filters.year !== null ||
    filters.uncategorized
  );
}

export function FinanceTransactionFilters({
  categories,
  filters,
  onChange,
  onClear,
  searchActive,
}: {
  categories: ExpenseCategory[];
  filters: FinanceFilters;
  onChange: (change: Partial<FinanceFilters>) => void;
  onClear: () => void;
  searchActive: boolean;
}) {
  const categoryName = filters.categorySlug
    ? (categories.find(({ slug }) => slug === filters.categorySlug)?.name ??
      filters.categorySlug)
    : undefined;
  return (
    <div className="financeTransactionFilters">
      <FinancePeriodFilter
        onChange={(year) => onChange({ year })}
        year={filters.year}
      />
      {categoryName && (
        <Button
          aria-pressed
          iconEnd="close"
          onClick={() => onChange({ categorySlug: null })}
          size="sm"
          variant="primary"
        >
          Category: {categoryName}
        </Button>
      )}
      <Button
        aria-pressed={filters.uncategorized}
        onClick={() => onChange({ uncategorized: !filters.uncategorized })}
        size="sm"
        variant={filters.uncategorized ? "primary" : "secondary"}
      >
        Uncategorized expenses
      </Button>
      {(hasTransactionFilters(filters) || searchActive) && (
        <ClearFilters onClear={onClear} />
      )}
    </div>
  );
}

/** Clears a report category's search: its page sets the rest. */
export function ReportTransactionFilters({
  onClear,
  searchActive,
}: {
  onClear: () => void;
  searchActive: boolean;
}) {
  if (!searchActive) return null;
  return (
    <div className="financeTransactionFilters">
      <ClearFilters onClear={onClear} />
    </div>
  );
}

function ClearFilters({ onClear }: { onClear: () => void }) {
  return (
    <Button icon="close" onClick={onClear} size="sm" variant="ghost">
      Clear filters
    </Button>
  );
}
