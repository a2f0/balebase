import {
  type AdminPlaidUsageOrganization,
  adminPlaidUsageRoutes,
} from "@balebase/validators/adminPlaidUsage";
import { Hono } from "hono";
import type { ApiEnv } from "../auth/apiEnv";
import { respond } from "../shared/respond";

const monthCount = 12;
const organizationLimit = 100;

interface Period {
  end: string;
  month: string;
  start: string;
}

/**
 * Plaid bills an Item for each UTC calendar month it exists in, without
 * proration. Binds the month's end, then its start.
 */
const billed = `usage.connected_at < ?
  AND (usage.removed_at IS NULL OR usage.removed_at >= ?)`;

const counts = `COUNT(*) AS items,
  COALESCE(SUM(usage.removed_at IS NULL), 0) AS live,
  COALESCE(SUM(usage.removed_at IS NULL AND item.status = 'error'), 0) AS failing,
  COALESCE(SUM(usage.removed_at IS NULL AND usage.deleted_at IS NOT NULL), 0)
    AS unremoved`;

const usageRows = `plaid_item_usage AS usage
  LEFT JOIN plaid_items AS item ON item.id = usage.connection_id`;

const adminPlaidUsage = new Hono<ApiEnv>();

adminPlaidUsage.get("/", async (context) => {
  const database = context.env.DB;
  const periods = recentMonths(new Date());
  const [current] = periods;
  const [months, totals, organizations] = await Promise.all([
    database
      .prepare(
        `SELECT json_extract(period.value, '$.month') AS month,
                COUNT(usage.connection_id) AS items
         FROM json_each(?) AS period
         LEFT JOIN plaid_item_usage AS usage
           ON usage.connected_at < json_extract(period.value, '$.end')
          AND (usage.removed_at IS NULL
            OR usage.removed_at >= json_extract(period.value, '$.start'))
         GROUP BY period.key ORDER BY period.key`,
      )
      .bind(JSON.stringify(periods))
      .all<{ items: number; month: string }>(),
    database
      .prepare(
        `SELECT ${counts}, COUNT(DISTINCT usage.organization_id) AS organizations,
                COALESCE(SUM(usage.organization_id IS NULL), 0) AS deleted
         FROM ${usageRows} WHERE ${billed}`,
      )
      .bind(current.end, current.start)
      .first<
        Omit<AdminPlaidUsageOrganization, "deletedAt" | "id" | "name"> & {
          deleted: number;
          organizations: number;
        }
      >(),
    database
      .prepare(
        `SELECT usage.organization_id AS id, organization.name,
                organization.deletedAt AS deletedAt, ${counts}
         FROM ${usageRows}
         LEFT JOIN organization ON organization.id = usage.organization_id
         WHERE ${billed} AND usage.organization_id IS NOT NULL
         GROUP BY usage.organization_id
         ORDER BY unremoved DESC, items DESC, organization.name, usage.organization_id
         LIMIT ${organizationLimit}`,
      )
      .bind(current.end, current.start)
      .all<AdminPlaidUsageOrganization>(),
  ]);
  return respond(context, adminPlaidUsageRoutes.get, {
    environment: context.env.PLAID_ENV ?? "sandbox",
    monthlyRate: dollars(context.env.PLAID_TRANSACTIONS_MONTHLY_USD),
    months: months.results,
    organizations: organizations.results,
    totals: totals ?? {
      deleted: 0,
      failing: 0,
      items: 0,
      live: 0,
      organizations: 0,
      unremoved: 0,
    },
  });
});

/** This UTC month and those before it, newest first. */
export function recentMonths(now: Date): [Period, ...Period[]] {
  const period = (back: number): Period => {
    const start = monthStart(now, -back);
    return {
      end: monthStart(now, 1 - back),
      month: start.slice(0, 7),
      start,
    };
  };
  return [
    period(0),
    ...Array.from({ length: monthCount - 1 }, (_, index) => period(index + 1)),
  ];
}

function monthStart(now: Date, offset: number) {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset),
  ).toISOString();
}

/** A configured price, or null when it is unset or not a price. */
function dollars(value: string | undefined) {
  if (!value?.trim()) return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

export { adminPlaidUsage };
