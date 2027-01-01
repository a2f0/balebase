import type { CacheScope } from "@balebase/client-sdk";
import {
  Badge,
  Banner,
  Button,
  Card,
  cx,
  EmptyState,
  LoadingState,
  Page,
  PageBody,
  PageHeader,
  PageSection,
} from "@balebase/ui/react";
import type { FinanceAccountDetail } from "@balebase/validators/finance";
import { useCallback } from "react";
import { balebase } from "../balebase";
import { BackLink } from "../routing/BackLink";
import { usePageTabs } from "../routing/usePageTabs";
import { AppLink } from "../shared/AppLink";
import {
  formatCalendarDate,
  formatDateTime,
  formatLabel,
} from "../shared/labels";
import {
  financeConnectionPath,
  financePath,
  financeTransactionPath,
  isFinanceOverview,
} from "../workspace/workspacePaths";
import { connectionTone } from "./FinanceAccounts";
import { FinanceSourceFields, type SourceField } from "./FinanceSourceFields";
import { FinanceSyncSettings } from "./FinanceSyncSettings";
import { formatImportedHistory, formatMoney } from "./financeFormat";
import { useGuardedLoad } from "./useCacheScope";

export function FinanceAccountPage({
  id,
  onNavigate,
  scope,
}: {
  id: string;
  onNavigate: (path: string) => void;
  /** Whose saved transactions a refusal here clears. */
  scope?: CacheScope | undefined;
}) {
  const { data, error, guard, setData } = useAccount(id, scope);
  const sections = usePageTabs([
    { id: "overview", label: "Overview" },
    { id: "transactions", label: "Recent transactions" },
    { id: "source", label: "Source data" },
  ]);
  return (
    <Page>
      <PageHeader
        actions={
          data && (
            <Button
              onClick={() =>
                onNavigate(financeConnectionPath(data.connection.id))
              }
            >
              View connection
            </Button>
          )
        }
        back={
          <BackLink
            href={financePath}
            isList={isFinanceOverview}
            onNavigate={onNavigate}
          >
            Finance
          </BackLink>
        }
        eyebrow="Finance account"
        tabs={data && sections.tabs}
        tabsKind="panels"
        tabsLabel="Account sections"
        title={data?.account.name ?? "Account"}
      />
      <PageBody>
        {error && <Banner tone="danger">{error}</Banner>}
        {!data && !error && <LoadingState label="Loading account…" />}
        {data && (
          <>
            {sections.panel(
              "overview",
              <>
                <AccountSummary data={data} onNavigate={onNavigate} />
                <FinanceSyncSettings
                  id={data.connection.id}
                  dailySync={data.connection.dailySync}
                  guard={guard}
                  onSaved={(dailySync) =>
                    setData(
                      (current) =>
                        current && {
                          ...current,
                          connection: { ...current.connection, dailySync },
                        },
                    )
                  }
                  status={data.connection.status}
                />
              </>,
            )}
            {sections.panel(
              "transactions",
              <RecentTransactions
                onNavigate={onNavigate}
                transactions={data.recentTransactions}
              />,
            )}
            {sections.panel(
              "source",
              <PageSection
                description="Values as Plaid reports them. Plaid support asks for the account and Item IDs."
                title="Source data"
              >
                <FinanceSourceFields fields={sourceFields(data)} />
              </PageSection>,
            )}
          </>
        )}
      </PageBody>
    </Page>
  );
}

function AccountSummary({
  data: { account, connection },
  onNavigate,
}: {
  data: FinanceAccountDetail;
  onNavigate: (path: string) => void;
}) {
  const connectionPath = financeConnectionPath(connection.id);
  return (
    <PageSection title="Account">
      <Card>
        <dl className="keyValue">
          <dt>Institution</dt>
          <dd>
            <AppLink href={connectionPath} onNavigate={onNavigate}>
              {connection.institutionName ?? "Financial institution"}
            </AppLink>
          </dd>
          <dt>Connection</dt>
          <dd>
            <Badge dot tone={connectionTone(connection.status)}>
              {formatLabel(connection.status)}
            </Badge>
          </dd>
          <dt>Current balance</dt>
          <dd>{formatMoney(account.currentBalance, account.currencyCode)}</dd>
          <dt>Available balance</dt>
          <dd>{formatMoney(account.availableBalance, account.currencyCode)}</dd>
          <dt>Balances as of</dt>
          <dd>{formatDateTime(account.updatedAt)}</dd>
          <dt>Imported history</dt>
          <dd>{formatImportedHistory(account.transactions)}</dd>
        </dl>
      </Card>
    </PageSection>
  );
}

function RecentTransactions({
  onNavigate,
  transactions,
}: {
  onNavigate: (path: string) => void;
  transactions: FinanceAccountDetail["recentTransactions"];
}) {
  return (
    <PageSection
      description="The ten newest imported transactions."
      title="Recent transactions"
    >
      {transactions.length ? (
        <Card className="financeListCard" flush>
          <ul className="rowList">
            {transactions.map((transaction) => {
              const path = financeTransactionPath(transaction.id);
              return (
                <li className="row rowInteractive" key={transaction.id}>
                  <div className="rowMain">
                    <AppLink
                      className="rowTitle rowTarget"
                      href={path}
                      onNavigate={onNavigate}
                    >
                      {transaction.merchantName ?? transaction.name}
                    </AppLink>
                    <span className="rowMeta">
                      {formatCalendarDate(transaction.transactionDate)}
                      {transaction.pending && " · Pending"}
                    </span>
                  </div>
                  <span
                    className={cx(
                      "financeAmount",
                      transaction.amount < 0 && "financeAmountCredit",
                    )}
                  >
                    {formatMoney(-transaction.amount, transaction.currencyCode)}
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
      ) : (
        <EmptyState icon="finance" title="No transactions imported yet">
          Sync the connection to import this account's transactions.
        </EmptyState>
      )}
    </PageSection>
  );
}

function useAccount(id: string, givenScope: CacheScope | undefined) {
  return useGuardedLoad(
    givenScope,
    useCallback(() => balebase().api.finance.account(id), [id]),
    "Could not load account.",
  );
}

function sourceFields({
  account,
  connection,
}: FinanceAccountDetail): SourceField[] {
  return [
    { label: "Name", value: account.name },
    { label: "Official name", value: account.officialName },
    { label: "Type", value: account.type },
    { label: "Subtype", value: account.subtype },
    { label: "Mask", value: account.mask },
    { label: "Currency", value: account.currencyCode },
    {
      copyable: true,
      label: "Plaid account ID",
      value: account.plaidAccountId,
    },
    { copyable: true, label: "Plaid Item ID", value: connection.plaidItemId },
    { copyable: true, label: "Balebase ID", value: account.id },
  ];
}
