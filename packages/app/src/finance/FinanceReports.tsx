import { errorMessage, refused } from "@balebase/client-sdk";
import {
  Banner,
  Button,
  Card,
  cx,
  EmptyState,
  Field,
  LoadingState,
  PageSection,
} from "@balebase/ui/react";
import type {
  ExpenseCategory,
  ExpenseCategoryTotal,
  ExpenseReportCurrency,
  FinanceData,
} from "@balebase/validators/finance";
import { type ReactNode, useEffect, useReducer, useRef, useState } from "react";
import { balebase } from "../balebase";
import { AppLink } from "../shared/AppLink";
import { countLabel, formatCalendarDate } from "../shared/labels";
import {
  type ExpenseCategoryFilters,
  financeReportPath,
} from "../workspace/workspacePaths";
import {
  categoryShare,
  type ReportPreset,
  type ReportRange,
  reportPresets,
} from "./expenseReport";
import {
  type ExpenseReportState,
  expenseReportTransition,
  initialExpenseReport,
} from "./expenseReportState";
import {
  FinanceReportCategory,
  ReportCategoryBack,
  type ReportCategoryProps,
} from "./FinanceReportCategory";
import {
  carriedReport,
  changedPeriod,
  type ReportPeriod,
  reportPeriodAt,
} from "./financeAddress";
import { formatMoney } from "./financeFormat";

/**
 * Spending totals by category, or the expenses behind the total of the
 * `category` the path opens. The period carries over between the two.
 */
export function FinanceReports({
  categorizing,
  category,
  onRefused,
  ...listing
}: ReportCategoryProps & {
  /** Category changes still being saved would be missing from totals. */
  categorizing: boolean;
  category: ExpenseCategoryFilters | undefined;
  data: FinanceData;
  /** The report was refused: access ended. */
  onRefused: (cause: unknown) => Promise<void>;
}) {
  const { address, onNavigate } = listing;
  const { preset, range } = reportPeriodAt(address.search, new Date());
  const changePeriod = (period: ReportPeriod) =>
    onNavigate(changedPeriod(address, period), { replace: true });
  const invalid = Boolean(range.from && range.to && range.from > range.to);
  const controls = (
    <ReportControls
      invalid={invalid}
      // Custom dates start from the period they replace.
      onPreset={(preset) => changePeriod({ preset, range })}
      onRange={(range) => changePeriod({ preset: "custom", range })}
      preset={preset}
      range={range}
    />
  );
  if (category) {
    return (
      <>
        <div className="stack">
          <ReportCategoryBack {...listing} category={category} />
          {controls}
        </div>
        <FinanceReportCategory
          {...listing}
          category={category}
          key={address.pathname}
          range={range}
        />
      </>
    );
  }
  return (
    <ReportTotals
      busy={listing.busy || categorizing}
      categories={listing.data.categories}
      controls={controls}
      invalid={invalid}
      onNavigate={onNavigate}
      onRefused={onRefused}
      range={range}
      search={address.search}
    />
  );
}

/** Totalled afresh on return from a category, whose expenses can change. */
function ReportTotals({
  busy,
  categories,
  controls,
  invalid,
  onNavigate,
  onRefused,
  range,
  search,
}: {
  busy: boolean;
  categories: ExpenseCategory[];
  controls: ReactNode;
  invalid: boolean;
  onNavigate: (pathname: string) => void;
  onRefused: (cause: unknown) => Promise<void>;
  range: ReportRange;
  search: string;
}) {
  const state = useExpenseReport(range, invalid, busy, onRefused);
  return (
    <PageSection
      description="Spending by expense category. Each transaction counts toward at most one category. Select a category to see its expenses."
      title="Expenses"
    >
      {controls}
      <ReportContent
        categories={categories}
        onNavigate={onNavigate}
        range={range}
        // A category opens for the same period.
        reportPath={(category) =>
          carriedReport(financeReportPath(category), search)
        }
        state={state}
      />
      <p className="financeReportNote">
        Totals include posted transactions only. Refunds assigned to a category
        reduce its total. Transfers and loan or card payments are left out
        unless you assign them a category, so money moved between your own
        accounts isn’t counted twice.
      </p>
    </PageSection>
  );
}

/**
 * The period's totals. A category save still running (`busy`) would be missed,
 * so they wait for it. The transitions are in `expenseReportState.ts`.
 */
function useExpenseReport(
  range: ReportRange,
  invalid: boolean,
  busy: boolean,
  onRefused: (cause: unknown) => Promise<void>,
) {
  const [state, dispatch] = useReducer(
    expenseReportTransition,
    initialExpenseReport,
  );
  const requests = useRef(0);
  const { from, to } = range;
  useEffect(() => {
    if (invalid) return dispatch({ type: "invalidDates" });
    if (busy) return dispatch({ type: "saveStarted" });
    const request = ++requests.current;
    dispatch({ type: "requested", request });
    // A cleaned-up effect (unmount, a new period) reports nothing.
    let current = true;
    balebase()
      .api.finance.expenseReport({ from, to })
      .then((report) => {
        if (current) dispatch({ type: "received", request, report });
      })
      .catch((cause: unknown) => {
        if (!current) return;
        const error = errorMessage(cause, "Could not load report.");
        dispatch({ type: "failed", request, error });
        if (refused(cause)) void onRefused(cause);
      });
    return () => {
      current = false;
    };
  }, [busy, from, invalid, onRefused, to]);
  return state;
}

function ReportControls({
  invalid,
  onPreset,
  onRange,
  preset,
  range,
}: {
  invalid: boolean;
  onPreset: (preset: ReportPreset) => void;
  onRange: (range: ReportRange) => void;
  preset: ReportPreset;
  range: ReportRange;
}) {
  return (
    <div className="financeReportControls">
      <fieldset className="segmented">
        <legend className="srOnly">Report period</legend>
        {reportPresets.map((item) => (
          <button
            aria-pressed={preset === item.preset}
            key={item.preset}
            onClick={() => onPreset(item.preset)}
            type="button"
          >
            {item.label}
          </button>
        ))}
      </fieldset>
      {preset === "custom" && (
        <div className="financeReportDates">
          <Field label="From">
            <input
              aria-invalid={invalid || undefined}
              className="input inputSm"
              onChange={(event) =>
                onRange({ ...range, from: event.target.value || null })
              }
              type="date"
              value={range.from ?? ""}
            />
          </Field>
          <Field label="To">
            <input
              aria-invalid={invalid || undefined}
              className="input inputSm"
              onChange={(event) =>
                onRange({ ...range, to: event.target.value || null })
              }
              type="date"
              value={range.to ?? ""}
            />
          </Field>
          {invalid && (
            <p className="fieldError" role="alert">
              Choose a start date on or before the end date.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function ReportContent({
  categories,
  onNavigate,
  range,
  reportPath,
  state,
}: {
  categories: ExpenseCategory[];
  onNavigate: (pathname: string) => void;
  range: ReportRange;
  reportPath: ReportPath;
  state: ExpenseReportState;
}) {
  // Dates out of order total nothing; the period says how to fix them.
  if (state.status === "invalid") return null;
  if (state.status === "failed")
    return <Banner tone="danger">{state.error}</Banner>;
  if (state.status !== "loaded")
    return <LoadingState label="Totalling expenses…" />;
  const { report } = state;
  if (!report.currencies.length) {
    return (
      <EmptyState icon="finance" title="No expenses in this period">
        Choose a longer period, or connect and sync a bank account.
      </EmptyState>
    );
  }
  const multiple = report.currencies.length > 1;
  return (
    <div className="stack stackLg">
      {report.currencies.map((currency) => (
        <CurrencyReport
          categories={categories}
          currency={currency}
          key={currency.currency}
          onNavigate={onNavigate}
          rangeLabel={rangeLabel(range)}
          reportPath={reportPath}
          showCurrency={multiple}
        />
      ))}
    </div>
  );
}

function CurrencyReport({
  categories,
  currency,
  onNavigate,
  rangeLabel,
  reportPath,
  showCurrency,
}: {
  categories: ExpenseCategory[];
  currency: ExpenseReportCurrency;
  onNavigate: (pathname: string) => void;
  rangeLabel: string;
  reportPath: ReportPath;
  showCurrency: boolean;
}) {
  const [showEmpty, setShowEmpty] = useState(false);
  const code = currency.currency || null;
  const active = currency.categories.filter((item) => item.transactionCount);
  const empty = currency.categories.filter((item) => !item.transactionCount);
  const excluded = currency.excludedTransfers;
  // Bars compare gross spending, so refunds and credits can't hide them.
  const spending = currency.categories.reduce(
    (sum, item) => sum + Math.max(item.total, 0),
    0,
  );
  return (
    <Card
      className="financeReportCard"
      description={`${countLabel(currency.transactionCount, "transaction")} · ${rangeLabel}`}
      flush
      footer={
        (excluded.transactionCount > 0 || empty.length > 0) && (
          <ReportFooter
            currency={code}
            empty={empty.length}
            excluded={excluded}
            onToggleEmpty={() => setShowEmpty(!showEmpty)}
            showEmpty={showEmpty}
          />
        )
      }
      title={
        <span className="financeReportTotal">
          <span className="financeReportTotalLabel">
            {showCurrency
              ? `Total expenses · ${currency.currency || "Unspecified currency"}`
              : "Total expenses"}
          </span>
          <span
            className={cx(
              "financeReportTotalAmount",
              currency.total < 0 && "financeAmountCredit",
            )}
          >
            {formatMoney(currency.total, code)}
          </span>
        </span>
      }
    >
      <ul aria-label="Expenses by category" className="rowList">
        {[...active, ...(showEmpty ? empty : [])].map((item) => (
          <CategoryTotalRow
            currency={code}
            href={categoryHref(item, categories, reportPath)}
            spending={spending}
            item={item}
            key={item.id ?? "uncategorized"}
            onNavigate={onNavigate}
          />
        ))}
      </ul>
    </Card>
  );
}

/** The address of a category's expenses. */
type ReportPath = (category: ExpenseCategoryFilters) => string;

/** Where a total's expenses are listed, unless its category is unknown. */
function categoryHref(
  item: ExpenseCategoryTotal,
  categories: ExpenseCategory[],
  reportPath: ReportPath,
) {
  if (item.id === null)
    return reportPath({ categorySlug: null, uncategorized: true });
  const slug = categories.find(({ id }) => id === item.id)?.slug;
  return slug && reportPath({ categorySlug: slug, uncategorized: false });
}

function CategoryTotalRow({
  currency,
  href,
  item,
  onNavigate,
  spending,
}: {
  currency: string | null;
  href: string | undefined;
  item: ExpenseCategoryTotal;
  onNavigate: (pathname: string) => void;
  spending: number;
}) {
  const share = categoryShare(item.total, spending);
  return (
    <li className={cx("row financeReportRow", href && "rowInteractive")}>
      <div className="rowMain">
        {href ? (
          <AppLink
            className="rowTitle rowTarget"
            href={href}
            onNavigate={onNavigate}
          >
            {item.name}
          </AppLink>
        ) : (
          <span className="rowTitle">{item.name}</span>
        )}
        <span className="rowMeta">
          {countLabel(item.transactionCount, "transaction")}
          {share > 0 && ` · ${Math.round(share)}%`}
        </span>
      </div>
      <span
        className={cx("financeAmount", item.total < 0 && "financeAmountCredit")}
      >
        {formatMoney(item.total, currency)}
      </span>
      <span aria-hidden="true" className="financeReportBar">
        <span style={{ width: `${share}%` }} />
      </span>
    </li>
  );
}

function ReportFooter({
  currency,
  empty,
  excluded,
  onToggleEmpty,
  showEmpty,
}: {
  currency: string | null;
  empty: number;
  excluded: ExpenseReportCurrency["excludedTransfers"];
  onToggleEmpty: () => void;
  showEmpty: boolean;
}) {
  return (
    <>
      <span className="textSm textSubtle">
        {excluded.transactionCount > 0 &&
          `Excluded transfers and payments: ${formatMoney(excluded.total, currency)} across ${countLabel(excluded.transactionCount, "transaction")}.`}
      </span>
      {empty > 0 && (
        <Button onClick={onToggleEmpty} size="sm" variant="ghost">
          {showEmpty
            ? "Hide categories with no spending"
            : `Show ${countLabel(empty, "category", "categories")} with no spending`}
        </Button>
      )}
    </>
  );
}

function rangeLabel(range: ReportRange) {
  if (range.from && range.to) {
    return `${formatCalendarDate(range.from)} – ${formatCalendarDate(range.to)}`;
  }
  if (range.from) return `Since ${formatCalendarDate(range.from)}`;
  if (range.to) return `Through ${formatCalendarDate(range.to)}`;
  return "All time";
}
