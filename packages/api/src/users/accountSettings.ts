import {
  accountSettingsRoutes,
  type SecurityEventAction,
  securityEventLimit,
} from "@balebase/validators/accountSettings";
import { Hono } from "hono";
import type { ApiEnv } from "../auth/apiEnv";
import { readBody, respond } from "../shared/respond";

const accountSettings = new Hono<ApiEnv>();

accountSettings.patch("/default-organization", async (context) => {
  const body = await readBody(
    context,
    accountSettingsRoutes.updateDefaultOrganization,
    "An organization is required.",
  );
  if (body instanceof Response) return body;

  const userId = context.get("authSession").user.id;
  const result = await context.env.DB.prepare(
    `UPDATE "user" SET "defaultOrganizationId" = ?, "defaultOrganizationPinned" = 1
     WHERE "id" = ?
       AND EXISTS (
         SELECT 1 FROM "member"
         JOIN "organization" ON organization.id = member.organizationId
         WHERE member.userId = "user"."id"
           AND member.organizationId = ?
           AND organization.deletedAt IS NULL
       )`,
  )
    .bind(body.organizationId, userId, body.organizationId)
    .run();
  if (!result.meta.changes) {
    return context.json({ error: "Organization is unavailable." }, 403);
  }
  return respond(context, accountSettingsRoutes.updateDefaultOrganization, {
    defaultOrganizationId: body.organizationId,
  });
});

// A personal display choice, like the theme: it changes nothing anyone else
// sees, so it records no history (as the default organization does not).
accountSettings.patch("/finance-start", async (context) => {
  const body = await readBody(
    context,
    accountSettingsRoutes.updateFinanceStart,
    "Choose whether Finance opens on uncategorized expenses.",
  );
  if (body instanceof Response) return body;
  await context.env.DB.prepare(
    `UPDATE "user" SET "financeOpensUncategorized" = ? WHERE "id" = ?`,
  )
    .bind(body.uncategorized ? 1 : 0, context.get("authSession").user.id)
    .run();
  return respond(context, accountSettingsRoutes.updateFinanceStart, {
    uncategorized: body.uncategorized,
  });
});

// The same kind of personal choice: how Finance's transactions open.
accountSettings.patch("/finance-view", async (context) => {
  const body = await readBody(
    context,
    accountSettingsRoutes.updateFinanceView,
    "Choose whether Finance's transactions open grouped by payee.",
  );
  if (body instanceof Response) return body;
  await context.env.DB.prepare(
    `UPDATE "user" SET "financeOpensByPayee" = ? WHERE "id" = ?`,
  )
    .bind(body.byPayee ? 1 : 0, context.get("authSession").user.id)
    .run();
  return respond(context, accountSettingsRoutes.updateFinanceView, {
    byPayee: body.byPayee,
  });
});

// Likewise: the period Finance's transactions open on.
accountSettings.patch("/finance-period", async (context) => {
  const body = await readBody(
    context,
    accountSettingsRoutes.updateFinancePeriod,
    "Choose the period Finance's transactions open on.",
  );
  if (body instanceof Response) return body;
  await context.env.DB.prepare(
    `UPDATE "user" SET "financeOpensPeriod" = ? WHERE "id" = ?`,
  )
    .bind(body.period, context.get("authSession").user.id)
    .run();
  return respond(context, accountSettingsRoutes.updateFinancePeriod, {
    period: body.period,
  });
});

// Likewise: whether picking a payee's category in Finance applies it at once.
accountSettings.patch("/finance-categorize", async (context) => {
  const body = await readBody(
    context,
    accountSettingsRoutes.updateFinanceCategorize,
    "Choose whether Finance categorizes without confirming.",
  );
  if (body instanceof Response) return body;
  await context.env.DB.prepare(
    `UPDATE "user" SET "financeCategorizesAtOnce" = ? WHERE "id" = ?`,
  )
    .bind(body.atOnce ? 1 : 0, context.get("authSession").user.id)
    .run();
  return respond(context, accountSettingsRoutes.updateFinanceCategorize, {
    atOnce: body.atOnce,
  });
});

// Triggers record these when Better Auth changes the person's two-factor
// setting, authenticator, backup codes, password, name or picture (migrations
// 0082 and 0085). Only the person reads them here; root admins read them in D1.
accountSettings.get("/security-events", async (context) => {
  const { results } = await context.env.DB.prepare(
    `SELECT action, occurred_at,
            json_extract(details, '$.before') AS before_value,
            json_extract(details, '$.after') AS after_value
     FROM user_security_events
     WHERE user_id = ? ORDER BY id DESC LIMIT ?`,
  )
    .bind(context.get("authSession").user.id, securityEventLimit)
    .all<{
      action: SecurityEventAction;
      after_value: string | null;
      before_value: string | null;
      occurred_at: string;
    }>();
  return respond(context, accountSettingsRoutes.securityEvents, {
    events: results.map((row) => ({
      action: row.action,
      change:
        row.action === "name_changed"
          ? { after: row.after_value ?? "", before: row.before_value ?? "" }
          : null,
      occurredAt: row.occurred_at,
    })),
  });
});

export { accountSettings };
