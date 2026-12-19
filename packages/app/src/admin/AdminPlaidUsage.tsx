import {
  Badge,
  Banner,
  Button,
  Card,
  EmptyState,
  LoadingState,
  Page,
  PageBody,
  PageHeader,
  PageSection,
  Toast,
} from "@balebase/ui/react";
import type {
  AdminPlaidUsage as PlaidUsage,
  AdminPlaidUsageOrganization as UsageOrganization,
} from "@balebase/validators/adminPlaidUsage";
import { useCallback } from "react";
import { balebase } from "../balebase";
import { formatMoney } from "../finance/financeFormat";
import { AppLink } from "../shared/AppLink";
import { countLabel, formatCalendarDate, formatLabel } from "../shared/labels";
import { useLoad } from "../shared/useLoad";
import { adminOrganizationPath } from "../workspace/workspacePaths";

/** What Plaid bills the platform for, from our own connection records. */
export function AdminPlaidUsage({
  onNavigate,
}: {
  onNavigate: (pathname: string) => void;
}) {
  const { data, error, loading, reload } = useLoad(
    useCallback(() => balebase().api.adminPlaidUsage.get(), []),
    "Could not load Plaid usage.",
  );
  return (
    <Page>
      <PageHeader
        actions={
          <Button busy={loading} icon="refresh" onClick={() => void reload()}>
            {loading ? "Loading…" : "Refresh"}
          </Button>
        }
        description="Bank connections Plaid bills, estimated from our records. Plaid's invoice is the final amount."
        eyebrow="Root Admin"
        title="Plaid usage"
      />
      <PageBody>
        {error && <Toast tone="danger">{error}</Toast>}
        {data ? (
          <Usage onNavigate={onNavigate} usage={data} />
        ) : loading ? (
          <LoadingState label="Loading Plaid usage…" />
        ) : null}
      </PageBody>
    </Page>
  );
}

function Usage({
  onNavigate,
  usage,
}: {
  onNavigate: (pathname: string) => void;
  usage: PlaidUsage;
}) {
  const { monthlyRate, totals } = usage;
  return (
    <>
      {totals.unremoved > 0 && (
        <Banner tone="danger">
          {countLabel(totals.unremoved, "connection")} deleted here without
          being removed at Plaid. Plaid keeps billing until Plaid support
          removes each one.
        </Banner>
      )}
      <PageSection title="This month">
        <Card>
          <dl className="keyValue">
            <dt>Estimated cost</dt>
            <dd>
              {monthlyRate === null
                ? "No rate set"
                : formatCost(totals.items, monthlyRate)}
            </dd>
            <dt>Billed connections</dt>
            <dd>{totals.items}</dd>
            <dt>Still connected</dt>
            <dd>{totals.live}</dd>
            <dt>With sync errors</dt>
            <dd>{totals.failing}</dd>
            <dt>Rate</dt>
            <dd>
              {monthlyRate === null
                ? "Set PLAID_TRANSACTIONS_MONTHLY_USD to estimate costs"
                : `${formatRate(monthlyRate)} per connection per month`}
            </dd>
            <dt>Plaid environment</dt>
            <dd>{formatLabel(usage.environment)}</dd>
          </dl>
        </Card>
        <p className="textSm textSubtle">
          Plaid bills every connection that exists at any point in a calendar
          month (UTC), in full, including those with sync errors. People who
          revoke access at Plaid or their bank can make this estimate high.
        </p>
      </PageSection>
      <OrganizationUsage onNavigate={onNavigate} usage={usage} />
      <MonthlyUsage usage={usage} />
    </>
  );
}

function OrganizationUsage({
  onNavigate,
  usage: { monthlyRate, organizations, totals },
}: {
  onNavigate: (pathname: string) => void;
  usage: PlaidUsage;
}) {
  const hidden = totals.organizations - organizations.length;
  return (
    <PageSection
      actions={
        <span className="sectionCount">
          {countLabel(totals.organizations, "organization")}
        </span>
      }
      title="This month by organization"
    >
      {organizations.length === 0 ? (
        <EmptyState compact icon="finance" title="No billed connections." />
      ) : (
        <div className="tableWrap tableStack">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Organization</th>
                <NumericHeader>Billed</NumericHeader>
                <NumericHeader>Still connected</NumericHeader>
                <NumericHeader>Sync errors</NumericHeader>
                <NumericHeader>Estimated cost</NumericHeader>
              </tr>
            </thead>
            <tbody>
              {organizations.map((organization) => (
                <tr key={organization.id}>
                  <td data-label="Organization">
                    <OrganizationName
                      onNavigate={onNavigate}
                      organization={organization}
                    />
                  </td>
                  <NumericCell label="Billed">{organization.items}</NumericCell>
                  <NumericCell label="Still connected">
                    {organization.live}
                  </NumericCell>
                  <NumericCell label="Sync errors">
                    {organization.failing}
                  </NumericCell>
                  <NumericCell label="Estimated cost">
                    {formatCost(organization.items, monthlyRate)}
                  </NumericCell>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {totals.deleted > 0 && (
        <p className="textSm textSubtle">
          {countLabel(totals.deleted, "billed connection")} since deleted, and
          no longer tied to an organization. The totals above include them.
        </p>
      )}
      {hidden > 0 && (
        <p className="textSm textSubtle">
          {countLabel(hidden, "organization")} with fewer connections not shown.
          The totals above include them.
        </p>
      )}
    </PageSection>
  );
}

function OrganizationName({
  onNavigate,
  organization,
}: {
  onNavigate: (pathname: string) => void;
  organization: UsageOrganization;
}) {
  return (
    <div className="adminStatus">
      {organization.name === null ? (
        <>
          <span>Purged organization</span>
          <span className="adminSlug mono">{organization.id}</span>
        </>
      ) : (
        <AppLink
          className="adminOrganizationName adminLink"
          href={adminOrganizationPath(organization.id)}
          onNavigate={onNavigate}
        >
          {organization.name}
        </AppLink>
      )}
      {organization.name !== null && organization.deletedAt !== null && (
        <Badge dot tone="danger">
          Pending deletion
        </Badge>
      )}
      {organization.unremoved > 0 && (
        <Badge dot tone="danger">
          {organization.unremoved} not removed at Plaid
        </Badge>
      )}
    </div>
  );
}

function MonthlyUsage({
  usage: { monthlyRate, months },
}: {
  usage: PlaidUsage;
}) {
  return (
    <PageSection title="By month">
      <div className="tableWrap tableStack">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Month</th>
              <NumericHeader>Billed</NumericHeader>
              <NumericHeader>Estimated cost</NumericHeader>
            </tr>
          </thead>
          <tbody>
            {months.map(({ items, month }) => (
              <tr key={month}>
                <td data-label="Month">
                  {formatCalendarDate(`${month}-01`, {
                    month: "long",
                    year: "numeric",
                  })}
                </td>
                <NumericCell label="Billed">{items}</NumericCell>
                <NumericCell label="Estimated cost">
                  {formatCost(items, monthlyRate)}
                </NumericCell>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="textSm textSubtle">
        Past months use today's rate, and leave out connections deleted before
        usage was recorded.
      </p>
    </PageSection>
  );
}

function NumericHeader({ children }: { children: string }) {
  return (
    <th className="adminNumeric" scope="col">
      {children}
    </th>
  );
}

function NumericCell({
  children,
  label,
}: {
  children: number | string;
  label: string;
}) {
  return (
    <td className="adminNumeric tabular" data-label={label}>
      {children}
    </td>
  );
}

function formatCost(items: number, monthlyRate: number | null) {
  return formatMoney(monthlyRate === null ? null : items * monthlyRate, "USD");
}

/** A rate can be a fraction of a cent, which an amount would round away. */
function formatRate(rate: number) {
  return new Intl.NumberFormat(undefined, {
    currency: "USD",
    maximumFractionDigits: 4,
    style: "currency",
  }).format(rate);
}
