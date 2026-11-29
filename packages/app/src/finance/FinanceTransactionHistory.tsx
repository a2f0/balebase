import type { FinanceFilters } from "@balebase/client-sdk";
import {
  Banner,
  Button,
  Card,
  cx,
  EmptyState,
  LoadingState,
  PageSection,
} from "@balebase/ui/react";
import type {
  ExpenseCategory,
  FinanceTransaction,
} from "@balebase/validators/finance";
import { useMemo, useState } from "react";
import { InfiniteScroll } from "../shared/InfiniteScroll";
import { countLabel } from "../shared/labels";
import { FinancePayeeList, type TransactionView } from "./FinancePayeeList";
import { FinanceTransactionControls } from "./FinanceTransactionControls";
import {
  FinanceTransactionFilters,
  hasTransactionFilters,
} from "./FinanceTransactionFilters";
import {
  type AnnotationHandlers,
  FinanceTransactionRow,
} from "./FinanceTransactionRow";
import {
  type TransactionSelection,
  TransactionSelectionBar,
  useTransactionSelection,
} from "./FinanceTransactionSelection";
import { FinanceTransactionTotals } from "./FinanceTransactionTotals";
import type { CreateRule } from "./financeRuleAction";
import {
  searchTransactions,
  sortTransactions,
  type TransactionSort,
} from "./financeTransactions";
import { groupByPayee, type PayeeGroup, type PayeeSort } from "./payeeGroups";
import { initialFilters } from "./useFinanceData";

/** Gives several transactions one category; true once it is saved. */
type CategorizeMany = (
  transactions: FinanceTransaction[],
  categoryId: string | null,
) => Promise<boolean>;

type HistoryProps = Omit<AnnotationHandlers, "onFilterByName"> & {
  accountName: string | undefined;
  /** How the list starts: as transactions, or grouped by payee (Account). */
  initialView?: TransactionView;
  /** Shown while the list loads, such as a first download's progress. */
  loadingLabel?: string | undefined;
  /** Every transaction the filters match, newest first; absent while loading. */
  matching: FinanceTransaction[] | undefined;
  /** How many rows (transactions or payees) to show; the end shows more. */
  visible: number;
  onCategorizeMany: CategorizeMany;
  onClearFilter: () => void;
  filters: FinanceFilters;
  onFiltersChange: (filters: FinanceFilters) => void;
  loadError: string | undefined;
  onLoadMore: () => Promise<boolean>;
  onReload: () => Promise<void>;
  /** Creates a payee's categorization rule; resolves whether it saved. */
  onCreateRule: CreateRule;
};

export function FinanceTransactionHistory(props: HistoryProps) {
  const listing = useTransactionListing(props);
  return (
    <PageSection
      actions={
        <TransactionSummary
          accountName={props.accountName}
          label={summaryLabel(listing.matching, listing.payees, props.visible)}
          matching={listing.matching}
          onClearFilter={props.onClearFilter}
        />
      }
      title="Transactions"
    >
      <FinanceTransactionControls
        onSearchChange={listing.changeSearch}
        onSortChange={listing.changeSort}
        onViewChange={listing.setView}
        search={listing.search}
        sort={listing.sort}
        view={listing.view}
      />
      <FinanceTransactionFilters
        categories={props.categories}
        filters={props.filters}
        onChange={props.onFiltersChange}
        onClear={listing.clearFilters}
        searchActive={listing.search.length > 0}
      />
      <CategoryFilterNotice
        categories={props.categories}
        filters={props.filters}
        loaded={Boolean(listing.matching)}
        onNavigate={props.onNavigate}
      />
      <CategorySetupBanner
        onNavigate={props.onNavigate}
        shown={Boolean(listing.matching?.length) && !props.categories.length}
      />
      <TransactionResults {...props} listing={listing} />
    </PageSection>
  );
}

interface TransactionListing {
  matching: FinanceTransaction[] | undefined;
  payees: PayeeGroup[] | undefined;
  transactions: FinanceTransaction[] | undefined;
  selection: TransactionSelection;
  search: string;
  sort: TransactionSort | PayeeSort;
  view: TransactionView;
  nextCursor: string | null;
  setView: (view: TransactionView) => void;
  changeSearch: (search: string) => void;
  changeSort: (sort: TransactionSort | PayeeSort) => void;
  clearFilters: () => void;
}

/** Search and order the whole cached result before paging either view. */
function useTransactionListing({
  filters,
  initialView = "list",
  matching: unsearched,
  onFiltersChange,
  visible,
}: HistoryProps): TransactionListing {
  const [view, setView] = useState<TransactionView>(initialView);
  const [search, setSearch] = useState("");
  const [listSort, setListSort] = useState<TransactionSort>("newest");
  const [payeeSort, setPayeeSort] = useState<PayeeSort>("count");
  const matching = useMemo(
    () => unsearched && searchTransactions(unsearched, search),
    [unsearched, search],
  );
  const ordered = useMemo(
    () =>
      view === "list" && matching
        ? listSort === "newest"
          ? matching
          : sortTransactions(matching, listSort)
        : undefined,
    [matching, listSort, view],
  );
  const payees = useMemo(
    () =>
      view === "payees" && matching
        ? groupByPayee(matching, payeeSort)
        : undefined,
    [matching, payeeSort, view],
  );
  const transactions = ordered?.slice(0, visible);
  const sort = view === "payees" ? payeeSort : listSort;
  const identity = JSON.stringify([view, filters, search, sort]);
  const listed = payees ?? ordered;
  const selection = useTransactionSelection(transactions, identity);
  return {
    matching,
    payees,
    transactions,
    selection,
    search,
    sort,
    view,
    setView,
    nextCursor:
      listed && listed.length > visible ? `${identity}#${visible}` : null,
    clearFilters() {
      setSearch("");
      onFiltersChange(initialFilters);
    },
    changeSearch(value: string) {
      setSearch(value);
      onFiltersChange(filters);
    },
    changeSort(value: TransactionSort | PayeeSort) {
      if (view === "payees") setPayeeSort(value as PayeeSort);
      else setListSort(value as TransactionSort);
      onFiltersChange(filters);
    },
  };
}

/** Keeps payee actions mounted while their filtered rows change or disappear. */
function TransactionResults({
  filters,
  loadError,
  listing,
  loadingLabel,
  onCategorizeMany,
  onFiltersChange,
  onLoadMore,
  onReload,
  visible,
  ...handlers
}: HistoryProps & { listing: TransactionListing }) {
  const { matching, payees, transactions, selection, nextCursor, view } =
    listing;
  return (
    <>
      {loadError && (
        <Banner
          tone="danger"
          actions={
            <Button onClick={() => void onReload()} size="sm">
              Retry
            </Button>
          }
        >
          {loadError}
        </Banner>
      )}
      {payees && (
        <FinancePayeeList
          {...handlers}
          matching={matching ?? []}
          onCategorizeMany={onCategorizeMany}
          onSelect={(name) => {
            listing.setView("list");
            onFiltersChange({ ...filters, name });
          }}
          payees={payees.slice(0, visible)}
        />
      )}
      {(!loadError || matching) && !payees?.length && (
        <TransactionContent
          filtered={hasTransactionFilters(filters) || listing.search.length > 0}
          loadingLabel={loadingLabel}
          onCategorizeMany={onCategorizeMany}
          onFilterByName={(name) => onFiltersChange({ ...filters, name })}
          selection={selection}
          transactions={view === "payees" ? matching : transactions}
          {...handlers}
        />
      )}
      {nextCursor && (
        <InfiniteScroll
          autoLoad={!loadError}
          cursor={nextCursor}
          busy={false}
          disabled={handlers.busy}
          onLoadMore={onLoadMore}
        >
          {view === "payees" ? "Load more payees" : "Load more transactions"}
        </InfiniteScroll>
      )}
    </>
  );
}

/** "250 of 300 shown", or for payees "12 payees · 40 transactions". */
function summaryLabel(
  matching: FinanceTransaction[] | undefined,
  payees: PayeeGroup[] | undefined,
  visible: number,
) {
  if (!matching) return "";
  const of = (total: number) =>
    total > visible
      ? `${visible.toLocaleString()} of ${total.toLocaleString()}`
      : total.toLocaleString();
  if (payees) {
    const noun = payees.length === 1 ? "payee" : "payees";
    return `${of(payees.length)} ${noun} · ${countLabel(matching.length, "transaction")}`;
  }
  return `${of(matching.length)} shown`;
}

function CategorySetupBanner({
  onNavigate,
  shown,
}: {
  onNavigate: (pathname: string) => void;
  shown: boolean;
}) {
  if (!shown) return null;
  return (
    <Banner
      actions={
        <Button onClick={() => onNavigate("/finance/categories")} size="sm">
          Set up categories
        </Button>
      }
      announce={false}
      icon="layers"
      title="Sort spending into expense categories"
    >
      Give each transaction a category to see totals by category in Reports.
    </Banner>
  );
}

function TransactionSummary({
  accountName,
  label,
  matching,
  onClearFilter,
}: {
  accountName: string | undefined;
  label: string;
  matching: FinanceTransaction[] | undefined;
  onClearFilter: () => void;
}) {
  return (
    <div className="cluster">
      <span className="sectionCount" aria-live="polite">
        {label}
        {accountName ? ` for ${accountName}` : ""}
      </span>
      {accountName && (
        <Button icon="close" onClick={onClearFilter} size="sm" variant="ghost">
          All accounts
        </Button>
      )}
      {matching && <FinanceTransactionTotals matching={matching} />}
    </div>
  );
}

/** Explains the uncategorized filter, or a category path that matches nothing. */
function CategoryFilterNotice({
  categories,
  filters,
  loaded,
  onNavigate,
}: {
  categories: ExpenseCategory[];
  filters: FinanceFilters;
  loaded: boolean;
  onNavigate: (pathname: string) => void;
}) {
  if (filters.uncategorized) {
    return (
      <p className="textSm textSubtle">
        Posted expenses without a category. Income, transfers, and loan or card
        payments are excluded.
      </p>
    );
  }
  const slug = filters.categorySlug;
  if (!slug || !loaded || categories.some((item) => item.slug === slug)) {
    return null;
  }
  return (
    <Banner
      actions={
        <Button onClick={() => onNavigate("/finance/categories")} size="sm">
          View categories
        </Button>
      }
      title="Category not found"
      tone="warning"
    >
      No expense category uses the link “{slug}”. Renaming a category changes
      its link.
    </Banner>
  );
}

function TransactionContent({
  filtered,
  loadingLabel,
  onCategorizeMany,
  selection,
  transactions,
  ...handlers
}: AnnotationHandlers & {
  filtered: boolean;
  loadingLabel: string | undefined;
  onCategorizeMany: CategorizeMany;
  selection: TransactionSelection;
  transactions: FinanceTransaction[] | undefined;
}) {
  if (!transactions)
    return <LoadingState label={loadingLabel ?? "Loading finances…"} />;
  if (!transactions.length) {
    return (
      <EmptyState
        icon={filtered ? "search" : "finance"}
        title={
          filtered
            ? "No transactions match these filters"
            : "No transactions imported yet"
        }
      >
        {filtered
          ? "Try another account or period, or clear the filters."
          : "Connect an account or sync an existing connection."}
      </EmptyState>
    );
  }
  // Selection only categorizes, so it waits for categories to exist.
  const selectable = handlers.categories.length > 0;
  return (
    <Card className="financeListCard" flush>
      {selectable && (
        <TransactionSelectionBar
          busy={handlers.busy}
          categories={handlers.categories}
          onCategorize={onCategorizeMany}
          selection={selection}
        />
      )}
      <ul
        className={cx(
          "rowList financeTransactions",
          selectable && "financeSelectable",
        )}
      >
        {transactions.map((transaction) => (
          <FinanceTransactionRow
            key={transaction.id}
            select={
              selectable
                ? {
                    checked: selection.isSelected(transaction.id),
                    onToggle: (range) =>
                      selection.toggle(transaction.id, range),
                  }
                : undefined
            }
            transaction={transaction}
            {...handlers}
          />
        ))}
      </ul>
    </Card>
  );
}
