import { z } from "zod";
import { route } from "./route";
import { financePeriods } from "./rules";

const OkSchema = z.object({ ok: z.literal(true) });

const securityEventActions = [
  "two_factor_enabled",
  "two_factor_disabled",
  "password_changed",
  "two_factor_authenticator_replaced",
  "two_factor_backup_codes_regenerated",
  "name_changed",
  "image_changed",
] as const;
export type SecurityEventAction = (typeof securityEventActions)[number];
/** How many of a person's latest security changes the account page lists. */
export const securityEventLimit = 50;

export const accountSettingsRoutes = {
  updateDefaultOrganization: route({
    method: "PATCH",
    path: "/api/account-settings/default-organization",
    body: z.object({ organizationId: z.string().min(1) }),
    response: z.object({ defaultOrganizationId: z.string() }),
  }),
  /** Whether the sidebar's Finance opens on uncategorized expenses. */
  updateFinanceStart: route({
    method: "PATCH",
    path: "/api/account-settings/finance-start",
    body: z.object({ uncategorized: z.boolean() }),
    response: z.object({ uncategorized: z.boolean() }),
  }),
  /** Whether Finance's transactions open grouped by payee. */
  updateFinanceView: route({
    method: "PATCH",
    path: "/api/account-settings/finance-view",
    body: z.object({ byPayee: z.boolean() }),
    response: z.object({ byPayee: z.boolean() }),
  }),
  /** The period Finance's transactions open on. */
  updateFinancePeriod: route({
    method: "PATCH",
    path: "/api/account-settings/finance-period",
    body: z.object({ period: z.enum(financePeriods) }),
    response: z.object({ period: z.enum(financePeriods) }),
  }),
  /** Whether picking a payee's category applies it, with no confirmation. */
  updateFinanceCategorize: route({
    method: "PATCH",
    path: "/api/account-settings/finance-categorize",
    body: z.object({ atOnce: z.boolean() }),
    response: z.object({ atOnce: z.boolean() }),
  }),
  securityEvents: route({
    method: "GET",
    path: "/api/account-settings/security-events",
    response: z.object({
      /** The signed-in person's own latest security changes, newest first. */
      events: z.array(
        z.object({
          action: z.enum(securityEventActions),
          /** The previous and new name, for `name_changed` only. */
          change: z
            .object({ after: z.string(), before: z.string() })
            .nullable(),
          occurredAt: z.string(),
        }),
      ),
    }),
  }),
  deletion: route({
    method: "GET",
    path: "/api/account-settings/deletion",
    response: z.object({
      /** When the user asked for their account to be deleted, if they have. */
      requestedAt: z.string().nullable(),
    }),
  }),
  requestDeletion: route({
    method: "POST",
    path: "/api/account-settings/deletion",
    body: z.object({ confirm: z.literal("delete my account") }),
    response: OkSchema,
  }),
  cancelDeletion: route({
    method: "DELETE",
    path: "/api/account-settings/deletion",
    response: OkSchema,
  }),
};
