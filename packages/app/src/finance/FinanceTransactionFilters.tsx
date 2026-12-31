import type { FinanceFilters } from "@balebase/client-sdk";
import { Button } from "@balebase/ui/react";
import type { ExpenseCategory } from "@balebase/validators/finance";
import { FinancePeriodFilter } from "./FinancePeriodFilter";

/** Whether any filter narrows the transaction list. */
export function hasTransactionFilters(filters: FinanceFilters) {
  return (
    filters.accountIds.length > 0 ||
    filters.categorySlug !== null ||
    filters.name !== null ||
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
  onChange: (filters: FinanceFilters) => void;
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
        onChange={(year) => onChange({ ...filters, year })}
        year={filters.year}
      />
      {categoryName && (
        <Button
          aria-pressed
          iconEnd="close"
          onClick={() => onChange({ ...filters, categorySlug: null })}
          size="sm"
          variant="primary"
        >
          Category: {categoryName}
        </Button>
      )}
      <NameFilter filters={filters} onChange={onChange} />
      <Button
        aria-pressed={filters.uncategorized}
        onClick={() =>
          onChange({
            ...filters,
            categorySlug: null,
            uncategorized: !filters.uncategorized,
          })
        }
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

/** What narrows a report category's list, whose page sets the rest. */
export function ReportTransactionFilters({
  filters,
  onChange,
  onClear,
  searchActive,
}: {
  filters: FinanceFilters;
  onChange: (filters: FinanceFilters) => void;
  onClear: () => void;
  searchActive: boolean;
}) {
  if (filters.name === null && !searchActive) return null;
  return (
    <div className="financeTransactionFilters">
      <NameFilter filters={filters} onChange={onChange} />
      <ClearFilters onClear={onClear} />
    </div>
  );
}

function NameFilter({
  filters,
  onChange,
}: {
  filters: FinanceFilters;
  onChange: (filters: FinanceFilters) => void;
}) {
  if (filters.name === null) return null;
  return (
    <Button
      aria-pressed
      iconEnd="close"
      onClick={() => onChange({ ...filters, name: null })}
      size="sm"
      variant="primary"
    >
      Name: {filters.name}
    </Button>
  );
}

function ClearFilters({ onClear }: { onClear: () => void }) {
  return (
    <Button icon="close" onClick={onClear} size="sm" variant="ghost">
      Clear filters
    </Button>
  );
}
