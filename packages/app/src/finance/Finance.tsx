import { type CacheScope, refused } from "@balebase/client-sdk";
import {
  Banner,
  Button,
  ButtonLink,
  LoadingState,
  Page,
  PageBody,
  PageHeader,
  Toast,
} from "@balebase/ui/react";
import type {
  FinanceConnection,
  FinanceTransaction,
  FinanceTransactionAnnotation,
} from "@balebase/validators/finance";
import type { FinancePeriod } from "@balebase/validators/rules";
import { useCallback, useEffect, useRef } from "react";
import { balebase } from "../balebase";
import type { Navigate } from "../routing/route";
import { AppLink } from "../shared/AppLink";
import { websiteUrl } from "../shared/config";
import { useAction } from "../shared/useAction";
import {
  type ExpenseCategoryFilters,
  type FinancePage,
  financePageFor,
  financePages,
  reportCategoryFiltersFor,
} from "../workspace/workspacePaths";
import type { CategoryQueue } from "./categoryQueue";
import {
  FinanceAccounts,
  FinanceConnectionAlert,
  FinanceConnections,
} from "./FinanceAccounts";
import { FinanceCategories } from "./FinanceCategories";
import { FinanceFailedCategories } from "./FinanceFailedCategories";
import { FinanceReports } from "./FinanceReports";
import { FinanceRules } from "./FinanceRules";
import { FinanceSavedCopyBanner } from "./FinanceSavedCopyBanner";
import {
  FinanceTransactionHistory,
  financeLoadingLabel,
} from "./FinanceTransactionHistory";
import {
  carriedAddress,
  changedListing,
  type FinanceAddress,
  type ListingChange,
  type ListingDefaults,
  listingAt,
  ofListedAccounts,
  unfiltered,
} from "./financeAddress";
import {
  confirmDataDeletion,
  confirmDisconnect,
  syncNotice,
} from "./financeConnectionActions";
import type { OverviewHandlers } from "./financeOverviewHandlers";
import { financePeriodYear } from "./financePeriod";
import { createRuleAction } from "./financeRuleAction";
import {
  filterTransactions,
  toggleFinanceAccount,
} from "./financeTransactions";
import { PayeeBack } from "./PayeeBack";
import { type FinanceState, useFinanceData } from "./useFinanceData";
import { useListPaging } from "./useListPaging";
import { usePlaidConnect } from "./usePlaidConnect";

export function Finance({
  categorizesAtOnce = true,
  onNavigate,
  opensByPayee,
  opensPeriod = "allTime",
  pathname,
  scope,
  search,
}: {
  /**
   * Whether picking a payee's category applies it at once, rather than ask to
   * confirm it (the person's Account choice).
   */
  categorizesAtOnce?: boolean | undefined;
  onNavigate: Navigate;
  opensByPayee?: boolean | undefined;
  /** The period the filters start on (the person's Account choice). */
  opensPeriod?: FinancePeriod | undefined;
  pathname: string;
  /** Whose saved transactions this device reads; memory only without it. */
  scope?: CacheScope | undefined;
  /** The address's query, which says how its list is narrowed. */
  search: string;
}) {
  const page = financePageFor(pathname);
  const reportCategory = reportCategoryFiltersFor(pathname);
  const { failedCategories, load, onRefused, queue, ...loaded } =
    useFinanceData(page === "overview" || reportCategory !== undefined, scope);
  const paging = useListPaging();
  const address = { pathname, search };
  const defaults: ListingDefaults = {
    view: opensByPayee ? "payees" : "list",
    year: financePeriodYear(opensPeriod),
  };
  const listingPath = (change: ListingChange) =>
    changedListing(address, change, defaults);
  const { error, notice, run, setError, setNotice, ...action } = useAction(
    "Could not update finances.",
  );
  // Saves and actions that finish after navigation reload with the loader
  // for the page shown by then (the overview's keeps transactions).
  const latestLoad = useRef(load);
  latestLoad.current = load;
  const reloadLatest = useCallback(() => latestLoad.current(), []);
  const plaid = usePlaidConnect(reloadLatest, onRefused, setError, setNotice);
  const actions = financeActions(queue, reloadLatest, onRefused, run);
  // Stays connected once this page is gone, as saves go on without it.
  useEffect(
    () => queue.connect({ onRefused, reload: reloadLatest }),
    [onRefused, queue, reloadLatest],
  );

  return (
    <>
      {failedCategories && (
        <FinanceFailedCategories failed={failedCategories} queue={queue} />
      )}
      <FinanceView
        busy={action.busy || plaid.busy}
        carriedPath={(path) => carriedAddress(path, search)}
        categoriesSaved={queue.allSaved}
        categorizesAtOnce={categorizesAtOnce}
        {...loaded}
        address={address}
        error={error}
        listing={listingAt(address, defaults)}
        listingPath={listingPath}
        notice={notice}
        onAnnotate={actions.annotate}
        onCreateRule={actions.createRule}
        onCategorize={(transactions, categoryId) => {
          setError(undefined);
          const { loadError, refreshing, savedCopy } = loaded;
          const current = !(loadError || refreshing || savedCopy);
          queue.choose(transactions, categoryId, current);
        }}
        onConnect={plaid.connect}
        onDeleteData={actions.deleteData}
        onDisconnect={actions.disconnect}
        // Filters refine the list, so Back leaves it rather than undo them.
        onListingChange={(change) =>
          onNavigate(listingPath(change), { replace: true })
        }
        onNavigate={onNavigate}
        onRefused={onRefused}
        // Category and rule saves on Categories reload once they finish, maybe
        // after navigation: with the loader for the page shown by then.
        onReload={reloadLatest}
        onRepair={plaid.repair}
        onSync={actions.sync}
        page={page}
        paging={paging}
        reportCategory={reportCategory}
      />
    </>
  );
}

function financeActions(
  queue: CategoryQueue,
  load: () => Promise<void>,
  onRefused: (cause: unknown) => Promise<void>,
  runAction: ReturnType<typeof useAction>["run"],
) {
  /** Runs `action` as Finance's one action; resolves whether it saved. */
  function save(action: () => Promise<string>) {
    return runAction(
      async () => {
        try {
          const notice = await action();
          await load();
          return notice;
        } catch (cause) {
          // Access ended: nothing shown or saved stays.
          if (refused(cause)) await onRefused(cause);
          throw cause;
        }
      },
      (notice) => notice,
    );
  }
  async function run(action: () => Promise<string>) {
    await save(action);
  }
  return {
    annotate: (
      transaction: FinanceTransaction,
      input: FinanceTransactionAnnotation,
    ) =>
      run(async () => {
        await balebase().api.finance.updateTransactionAnnotation(
          transaction.id,
          input,
        );
        return "Transaction annotation saved.";
      }),
    deleteData: async (connection: FinanceConnection) => {
      if (await confirmDataDeletion(connection)) {
        await run(async () => {
          await balebase().api.finance.deleteConnectionData(connection.id);
          return "Imported bank data permanently deleted.";
        });
      }
    },
    disconnect: async (connection: FinanceConnection) => {
      if (await confirmDisconnect(connection)) {
        await run(async () => {
          await balebase().api.finance.disconnectConnection(connection.id);
          return "Bank disconnected. Imported history was retained.";
        });
      }
    },
    sync: (id: string) =>
      run(async () => syncNotice(await balebase().api.finance.startSync(id))),
    createRule: createRuleAction(async (create) =>
      save(async () => {
        // A rule fills uncategorized transactions: as people left them.
        await queue.allSaved();
        return create();
      }),
    ),
  };
}

const setupNoticeId = "finance-setup-notice";

export function FinanceView({
  address,
  data,
  error,
  notice,
  onReload,
  page,
  reportCategory,
  ...handlers
}: OverviewHandlers &
  FinanceState & {
    address: FinanceAddress;
    error: string | undefined;
    notice: string | undefined;
    onReload: () => Promise<void>;
    page: FinancePage;
    /** The category Reports shows the expenses of; absent for its totals. */
    reportCategory?: ExpenseCategoryFilters | undefined;
  }) {
  const unconfigured = data?.configured === false;
  const connectable = page === "overview" || page === "connections";
  // These say beside what they list that it could not load.
  const showsLoadError =
    connectable || (page === "reports" && (!data || Boolean(reportCategory)));
  return (
    <Page>
      <FinanceHeader
        busy={handlers.busy}
        connectable={connectable}
        onConnect={handlers.onConnect}
        onNavigate={handlers.onNavigate}
        page={page}
        search={address.search}
        unconfigured={unconfigured}
      />
      <PageBody>
        <FinanceNotices
          connectable={connectable}
          error={error ?? (showsLoadError ? undefined : handlers.loadError)}
          notice={notice}
          showDataNotice={data?.accounts.length === 0}
          unconfigured={unconfigured}
        />
        {/* Reports read their own totals: they go when what Finance shows
            does (access ended here or in another tab). */}
        {page === "reports" && data && (
          <FinanceReports
            {...handlers}
            address={address}
            category={reportCategory}
            data={data}
            onReload={onReload}
          />
        )}
        {page === "reports" && !data && (
          <ReportsUnloaded {...handlers} onReload={onReload} />
        )}
        {page === "categories" && (
          <FinanceCategories
            categories={data?.categories}
            onChanged={onReload}
            onRefused={handlers.onRefused}
            onShowTransactions={({ slug }) =>
              handlers.onNavigate(
                handlers.listingPath({
                  ...unfiltered,
                  categorySlug: slug,
                  year: handlers.listing.filters.year,
                }),
              )
            }
            onYearChange={(year) => handlers.onListingChange({ year })}
            year={handlers.listing.filters.year}
          />
        )}
        {page === "rules" && (
          <FinanceRules
            carriedPath={handlers.carriedPath}
            categories={data?.categories}
            categoriesSaved={handlers.categoriesSaved}
            onChanged={onReload}
            onNavigate={handlers.onNavigate}
            onRefused={handlers.onRefused}
          />
        )}
        {page === "connections" && (
          <FinanceConnections
            busy={handlers.busy}
            connections={data?.connections}
            loadError={handlers.loadError}
            onConnect={handlers.onConnect}
            onDeleteData={handlers.onDeleteData}
            onDisconnect={handlers.onDisconnect}
            onNavigate={handlers.onNavigate}
            onReload={onReload}
            onRepair={handlers.onRepair}
            onSync={handlers.onSync}
          />
        )}
        {page === "overview" && (
          <FinanceOverview
            address={address}
            data={data}
            onReload={onReload}
            {...handlers}
          />
        )}
      </PageBody>
    </Page>
  );
}

/** Reports before anything loads: its progress, or why it failed. */
function ReportsUnloaded({
  loadError,
  loading,
  onReload,
  saving,
}: Pick<FinanceState, "loadError" | "loading" | "saving"> & {
  onReload: () => Promise<void>;
}) {
  if (loading) return <LoadingState label={financeLoadingLabel(saving)} />;
  if (!loadError) return null;
  return (
    <Banner
      actions={
        <Button onClick={() => void onReload()} size="sm">
          Retry
        </Button>
      }
      tone="danger"
    >
      {loadError}
    </Banner>
  );
}

function FinanceOverview({
  address,
  data,
  loading,
  refreshing,
  savedCopy,
  ...props
}: OverviewHandlers &
  FinanceState & { address: FinanceAddress; onReload: () => Promise<void> }) {
  const listing = ofListedAccounts(props.listing, data?.accounts);
  const { filters } = listing;
  const selectedAccounts =
    data?.accounts.filter((account) =>
      filters.accountIds.includes(account.id),
    ) ?? [];
  const accountName =
    filters.accountIds.length === 1
      ? (selectedAccounts[0]?.name ?? "selected account")
      : filters.accountIds.length > 1
        ? `${filters.accountIds.length} accounts`
        : undefined;
  // Every saved transaction is on the device: filter and page locally.
  const matching =
    loading || !data
      ? undefined
      : filterTransactions(data.transactions, filters, data.categories);
  return (
    <>
      <FinanceSavedCopyBanner onReload={props.onReload} savedCopy={savedCopy} />
      <FinanceConnectionAlert
        carriedPath={props.carriedPath}
        connections={data?.connections}
        onNavigate={props.onNavigate}
      />
      {filters.name === null ? (
        <FinanceAccounts
          accounts={data?.accounts}
          onSelect={(accountId) =>
            props.onListingChange({
              accountIds: toggleFinanceAccount(filters.accountIds, accountId),
            })
          }
          selectedAccountIds={filters.accountIds}
        />
      ) : (
        <PayeeBack {...props} address={address}>
          All transactions
        </PayeeBack>
      )}
      <FinanceTransactionHistory
        {...props}
        accountName={accountName}
        busy={props.busy}
        listing={listing}
        refreshing={refreshing}
        categories={data?.categories ?? []}
        matching={matching}
        title={filters.name ?? "Transactions"}
      />
    </>
  );
}

function FinanceHeader({
  busy,
  connectable,
  onConnect,
  onNavigate,
  page,
  search,
  unconfigured,
}: {
  busy: boolean;
  connectable: boolean;
  onConnect: () => Promise<void>;
  onNavigate: (pathname: string) => void;
  page: FinancePage;
  search: string;
  unconfigured: boolean;
}) {
  return (
    <PageHeader
      actions={
        connectable && (
          <Button
            aria-describedby={unconfigured ? setupNoticeId : undefined}
            busy={busy}
            disabled={unconfigured}
            icon="add"
            onClick={() => void onConnect()}
            variant="primary"
          >
            {busy ? "Working…" : "Connect bank"}
          </Button>
        )
      }
      description="Balances and transactions from your connected institutions, ready for your team to review, categorize, and report on."
      eyebrow="Connected accounts"
      tabs={financePages.map((item) => (
        <AppLink
          aria-current={page === item.page ? "page" : undefined}
          className="tab"
          // The tabs keep the year and accounts from one to the next.
          href={carriedAddress(item.path, search)}
          key={item.path}
          onNavigate={onNavigate}
        >
          {item.label}
        </AppLink>
      ))}
      tabsLabel="Finance sections"
      title="Finance"
    />
  );
}

function FinanceNotices({
  connectable,
  error,
  notice,
  showDataNotice,
  unconfigured,
}: {
  /** Setup and data-handling notices belong beside the Connect bank action. */
  connectable: boolean;
  error: string | undefined;
  notice: string | undefined;
  showDataNotice: boolean;
  unconfigured: boolean;
}) {
  return (
    <>
      {error && <Toast tone="danger">{error}</Toast>}
      {notice && <Toast tone="success">{notice}</Toast>}
      {connectable && (unconfigured || showDataNotice) && (
        <div className="stack stackMd">
          {unconfigured && <FinanceSetupNotice />}
          {showDataNotice && <FinanceDataNotice />}
        </div>
      )}
    </>
  );
}

function FinanceDataNotice() {
  return (
    <Banner
      announce={false}
      icon="lock"
      title="Before you add an account"
      tone="neutral"
    >
      <p>
        Plaid securely connects your institution. Balebase imports up to 24
        months of account balances and transaction details so authorized
        organization members can review and annotate them. We do not receive
        your bank credentials, never sell customer information, and let you
        disconnect later.{" "}
        <ButtonLink
          href={`${websiteUrl}/privacy/`}
          iconEnd="external"
          variant="link"
        >
          Privacy details
        </ButtonLink>
      </p>
    </Banner>
  );
}

function FinanceSetupNotice() {
  return (
    <div id={setupNoticeId}>
      <Banner
        announce={false}
        icon="key"
        title="Plaid setup is incomplete"
        tone="warning"
      >
        Add the Plaid credentials and token-encryption key before connecting.
      </Banner>
    </div>
  );
}
