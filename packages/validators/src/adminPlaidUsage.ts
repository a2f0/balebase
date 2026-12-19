import { z } from "zod";
import { route } from "./route";

const itemCounts = {
  /** Connections Plaid bills this month, including those removed during it. */
  items: z.number(),
  /** Connections not removed at Plaid yet, which it bills next month too. */
  live: z.number(),
  /** Live connections whose last sync failed. Plaid bills these as well. */
  failing: z.number(),
  /** Connections deleted here without being removed at Plaid. */
  unremoved: z.number(),
};

const AdminPlaidUsageOrganizationSchema = z.object({
  ...itemCounts,
  // D1 returns this date as it was stored: ISO text or an epoch number.
  deletedAt: z.union([z.number(), z.string()]).nullable(),
  id: z.string(),
  /** Null when a purged organization's connection is still at Plaid. */
  name: z.string().nullable(),
});
export type AdminPlaidUsageOrganization = z.infer<
  typeof AdminPlaidUsageOrganizationSchema
>;

const AdminPlaidUsageSchema = z.object({
  environment: z.enum(["development", "production", "sandbox"]),
  /** US dollars per connection per month; null until it is configured. */
  monthlyRate: z.number().nullable(),
  /** The last 12 UTC calendar months, this one first. */
  months: z.array(
    z.object({ items: z.number(), month: z.string().regex(/^\d{4}-\d{2}$/) }),
  ),
  /**
   * Organizations with a billed connection this month: those with one not
   * removed at Plaid first, then those with the most.
   */
  organizations: z.array(AdminPlaidUsageOrganizationSchema),
  totals: z.object({
    ...itemCounts,
    /** Billed connections since deleted, which no organization is named for. */
    deleted: z.number(),
    organizations: z.number(),
  }),
});
export type AdminPlaidUsage = z.infer<typeof AdminPlaidUsageSchema>;

export const adminPlaidUsageRoutes = {
  get: route({
    method: "GET",
    path: "/api/admin/plaid-usage",
    response: AdminPlaidUsageSchema,
  }),
};
