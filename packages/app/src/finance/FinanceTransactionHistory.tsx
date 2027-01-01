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
import { useCallback, useMemo, useRef, useState } from "react";
import { InfiniteScroll } from "../shared/InfiniteScroll";
import { countLabel } from "../shared/labels";
import {
  financeCategoriesPath,
  financeRulePath,
} from "../workspace/workspacePaths";
import { FinancePayeeList } from "./FinancePayeeList";
import { FinanceTransactionControls } from "./FinanceTransactionControls";
import {
  FinanceTransactionFilters,
  hasTransactionFilters,
  ReportTransactionFilters,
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
import {
  type ListingChange,
  type TransactionListing,
  unfiltered,
} from "./financeAddress";
import type { CreateRule } from "./financeRuleAction";
import { searchTransactions, sortTransactions } from "./financeTransactions";
import { groupByPayee, type PayeeGroup } from "./payeeGroups";
import type { ListPaging } from "./useListPaging";
import { useSearchText } from "./useSearchText";

type HistoryProps = Omit<
  AnnotationHandlers,
  | "onSelectAnnotation"
  | "payeePath"
  | "payeeShown"
  | "rulePath"
  | "selectedTransactionId"
> & {
  accountName: string | undefined;
  /** Another Finance page's address, with the year and accounts kept. */
  carriedPath: (path: string) => string;
  /** Whether picking a payee's category applies it, with no confirmation. */
  categorizesAtOnce: boolean;
  /** What the address asks for: which transactions, and how they are listed. */
  listing: TransactionListing;
  /** The address of the same list with a change made to it. */
  listingPath: (change: ListingChange) => string;
  /** Refines the list in place, for its filters, search, view, and order. */
  onListingChange: (change: ListingChange) => void;
  paging: ListPaging;
  /**
   * Lists one report category's expenses: the report picks the category and
   * dates, so the list offers neither.
   */
  report?: boolean;
  /** Names the list. */
  title: string;
  /** Transactions saved so far by a first download, shown while it runs. */
  saving: number | undefined;
  /** Every transaction the filters match, newest first; absent while loading. */
  matching: FinanceTransaction[] | undefined;
  loadError: string | undefined;
  onReload: () => Promise<void>;
  /** Creates a payee's categorization rule; resolves whether it saved. */
  onCreateRule: CreateRule;
};

export function FinanceTransactionHistory(props: HistoryProps) {
  const { listing, onListingChange } = props;
  const { filters } = listing;
  const shown = useShownTransactions(props);
  const openCategories = () =>
    props.onNavigate(props.carriedPath(financeCategoriesPath));
  return (
    <PageSection
      actions={
        <TransactionSummary
          accountName={props.accountName}
          label={summaryLabel(shown.matching, shown.payees, shown.visible)}
          matching={shown.matching}
          onClearFilter={() => onListingChange({ accountIds: [] })}
        />
      }
      title={props.title}
    >
      <FinanceTransactionControls
        onePayee={filters.name !== null}
        onSearchChange={shown.onSearchChange}
        onSortChange={(sort) => onListingChange({ sort })}
        onViewChange={(view) => onListingChange({ view })}
        search={shown.search}
        sort={listing.sort}
        view={listing.view}
      />
      {props.report ? (
        <ReportTransactionFilters
          onClear={() => shown.onSearchChange("")}
          searchActive={shown.search.length > 0}
        />
      ) : (
        <FinanceTransactionFilters
          categories={props.categories}
          filters={filters}
          onChange={onListingChange}
          // A payee's page stays that payee's.
          onClear={() => {
            shown.onSearchChange("");
            onListingChange({ ...unfiltered, name: filters.name });
          }}
          searchActive={shown.search.length > 0}
        />
      )}
      <CategoryFilterNotice
        categories={props.categories}
        filters={filters}
        loaded={Boolean(shown.matching)}
        onOpenCategories={openCategories}
      />
      <CategorySetupBanner
        onOpenCategories={openCategories}
        shown={Boolean(shown.matching?.length) && !props.categories.length}
      />
      <TransactionResults {...props} shown={shown} />
    </PageSection>
  );
}

interface ShownTransactions {
  matching: FinanceTransaction[] | undefined;
  payees: PayeeGroup[] | undefined;
  transactions: FinanceTransaction[] | undefined;
  selection: TransactionSelection;
  search: string;
  onSearchChange: (search: string) => void;
  /** How many rows (transactions or payees) show; the end shows more. */
  visible: number;
  nextCursor: string | null;
  showMore: () => Promise<boolean>;
}

/** Search and order the whole cached result before paging either view. */
function useShownTransactions({
  listing,
  listingPath,
  matching: unsearched,
  onListingChange,
  paging,
}: HistoryProps): ShownTransactions {
  const { sort, view } = listing;
  // Saved later, once typing pauses: with the list as it is by then.
  const latest = useRef(onListingChange);
  latest.current = onListingChange;
  const [search, onSearchChange] = useSearchText(
    listing.search,
    useCallback((search: string) => latest.current({ search }), []),
  );
  const matching = useMemo(
    () => unsearched && searchTransactions(unsearched, search),
    [unsearched, search],
  );
  const payees = useMemo(
    () =>
      view === "payees" && matching ? groupByPayee(matching, sort) : undefined,
    [matching, sort, view],
  );
  const ordered = useMemo(() => {
    if (view !== "list" || !matching) return undefined;
    return sort === "newest" ? matching : sortTransactions(matching, sort);
  }, [matching, sort, view]);
  // The list's address, with what is typed so far, says all that narrows it.
  const identity = listingPath({ search });
  const visible = paging.shownIn(identity);
  const transactions = ordered?.slice(0, visible);
  const listed = payees ?? ordered;
  return {
    matching,
    payees,
    transactions,
    selection: useTransactionSelection(transactions, identity),
    search,
    onSearchChange,
    visible,
    nextCursor:
      listed && listed.length > visible ? `${identity}#${visible}` : null,
    showMore: () => paging.showMore(identity),
  };
}

/** Keeps payee actions mounted while their filtered rows change or disappear. */
function TransactionResults({
  carriedPath,
  categorizesAtOnce,
  listing,
  listingPath,
  loadError,
  onReload,
  report,
  saving,
  shown,
  ...handlers
}: HistoryProps & { shown: ShownTransactions }) {
  const { matching, nextCursor, payees, search, transactions } = shown;
  const [selectedTransactionId, setSelectedTransactionId] = useState<string>();
  // With what is typed so far, which the address may not have yet.
  const payeePath = (name: string) => listingPath({ name, search });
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
          categorizesAtOnce={categorizesAtOnce}
          matching={matching ?? []}
          payeePath={payeePath}
          payees={payees.slice(0, shown.visible)}
        />
      )}
      {(!loadError || matching) && !payees?.length && (
        <TransactionContent
          empty={emptyListing(listing.filters, search, Boolean(report))}
          loadingLabel={financeLoadingLabel(saving)}
          onSelectAnnotation={(transactionId) =>
            setSelectedTransactionId((current) =>
              current === transactionId ? undefined : transactionId,
            )
          }
          payeePath={payeePath}
          payeeShown={listing.filters.name}
          rulePath={(name) => carriedPath(financeRulePath(name))}
          selectedTransactionId={selectedTransactionId}
          selection={shown.selection}
          transactions={payees ? matching : transactions}
          {...handlers}
        />
      )}
      {nextCursor && (
        <InfiniteScroll
          autoLoad={!loadError}
          cursor={nextCursor}
          busy={false}
          disabled={handlers.busy}
          onLoadMore={shown.showMore}
        >
          {payees ? "Load more payees" : "Load more transactions"}
        </InfiniteScroll>
      )}
    </>
  );
}

/** What a loading list says, with a first download's progress. */
export function financeLoadingLabel(saving: number | undefined) {
  return saving === undefined
    ? "Loading finances…"
    : `Saving transactions to this device (${saving.toLocaleString()})…`;
}

interface EmptyListing {
  hint: string;
  icon: "finance" | "search";
  title: string;
}

/** What a list with nothing to show says, by what narrows it. */
function emptyListing(
  filters: FinanceFilters,
  search: string,
  report: boolean,
): EmptyListing {
  if (report && filters.name === null && !search) {
    return {
      hint: "Choose another period to see this category’s expenses.",
      icon: "finance",
      title: "No expenses in this period",
    };
  }
  if (search || filters.name !== null || hasTransactionFilters(filters)) {
    return {
      hint: report
        ? "Choose another period, or clear the filters."
        : "Try another account or period, or clear the filters.",
      icon: "search",
      title: "No transactions match these filters",
    };
  }
  return {
    hint: "Connect an account or sync an existing connection.",
    icon: "finance",
    title: "No transactions imported yet",
  };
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
  onOpenCategories,
  shown,
}: {
  onOpenCategories: () => void;
  shown: boolean;
}) {
  if (!shown) return null;
  return (
    <Banner
      actions={
        <Button onClick={onOpenCategories} size="sm">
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
  onOpenCategories,
}: {
  categories: ExpenseCategory[];
  filters: FinanceFilters;
  loaded: boolean;
  onOpenCategories: () => void;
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
        <Button onClick={onOpenCategories} size="sm">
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
  empty,
  loadingLabel,
  selection,
  transactions,
  ...handlers
}: AnnotationHandlers & {
  empty: EmptyListing;
  loadingLabel: string;
  selection: TransactionSelection;
  transactions: FinanceTransaction[] | undefined;
}) {
  if (!transactions) return <LoadingState label={loadingLabel} />;
  if (!transactions.length) {
    return (
      <EmptyState icon={empty.icon} title={empty.title}>
        {empty.hint}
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
          onCategorize={handlers.onCategorize}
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
