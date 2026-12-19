import { financeRoutes } from "@balebase/validators/finance";
import {
  activityBatch,
  activityStatement,
  insertActivity,
  requestActor,
} from "../shared/activity";
import { readBody, respond } from "../shared/respond";
import type { FinanceContext } from "./financeContext";
import { requireEncryptionKey } from "./financeLinkTokens";
import type { PlaidItemRow } from "./financeSync";
import type { PlaidRequest } from "./plaid";
import { encryptToken } from "./plaidCrypto";
import { disconnectedStatement, removeItem } from "./plaidItemRemoval";

interface ExchangeResponse {
  access_token: string;
  item_id: string;
}

export async function exchangePublicToken(
  context: FinanceContext,
  requestPlaid: PlaidRequest,
) {
  const input = await readBody(
    context,
    financeRoutes.exchangePublicToken,
    "A Plaid public token is required.",
  );
  if (input instanceof Response) return input;
  const secret = requireEncryptionKey(context.env);
  const result = await requestPlaid<ExchangeResponse>(
    context.env,
    "/item/public_token/exchange",
    { public_token: input.publicToken },
  );
  const organizationId = context.get("organizationId");
  const existing = await findItemByPlaidId(context.env.DB, result.item_id);
  if (existing) {
    return existing.organizationId === organizationId
      ? respond(context, financeRoutes.exchangePublicToken, {
          connectionId: existing.id,
        })
      : context.json({ error: "That connection is already in use." }, 409);
  }
  const id = crypto.randomUUID();
  const encrypted = await encryptToken(
    result.access_token,
    secret,
    `${organizationId}:${id}`,
  );
  await insertConnection(context, input, result, encrypted, id);
  return respond(
    context,
    financeRoutes.exchangePublicToken,
    { connectionId: id },
    201,
  );
}

export async function disconnectConnection(
  context: FinanceContext,
  requestPlaid: PlaidRequest,
) {
  const connectionId = context.req.param("id");
  if (!connectionId) {
    return context.json({ error: "Connection not found." }, 404);
  }
  const organizationId = context.get("organizationId");
  const item = await findItem(context.env.DB, organizationId, connectionId);
  if (!item) return context.json({ error: "Connection not found." }, 404);
  const removal = await removeItem(
    context.env,
    requestPlaid,
    organizationId,
    item,
  );
  if (removal === "busy")
    return context.json(
      {
        error:
          "A sync or disconnect is in progress. Try again when it finishes.",
      },
      409,
    );
  if (!(await recordDisconnection(context, item)))
    return context.json(
      { error: "Connection changed. Reload and try again." },
      409,
    );
  return context.body(null, 204);
}

async function recordDisconnection(
  context: FinanceContext,
  item: NonNullable<Awaited<ReturnType<typeof findItem>>>,
) {
  const now = new Date().toISOString();
  const [result] = await activityBatch(context.env.DB, context.get("apiKey"), [
    disconnectedStatement(
      context.env.DB,
      context.get("organizationId"),
      item.id,
      now,
    ),
    activityStatement(
      context.env.DB,
      {
        action: "finance.connection_disconnected",
        actorId: requestActor(context).userId,
        occurredAt: now,
        organizationId: context.get("organizationId"),
        root: {
          id: item.id,
          label: item.institution_name ?? "Bank connection",
          type: "finance_connection",
        },
        subject: { id: item.id, type: "finance_connection" },
        details: { dailySync: false },
      },
      { sql: "changes() > 0", bindings: [] },
    ),
  ]);
  return Boolean(result?.meta.changes);
}

export async function deleteConnectionData(context: FinanceContext) {
  const connectionId = context.req.param("id");
  if (!connectionId) {
    return context.json({ error: "Connection not found." }, 404);
  }
  const organizationId = context.get("organizationId");
  const database = context.env.DB;
  const connection = await findConnectionStatus(
    database,
    organizationId,
    connectionId,
  );
  if (!connection) {
    return context.json({ error: "Connection not found." }, 404);
  }
  if (connection.status !== "disconnected") {
    return context.json(
      { error: "Disconnect the bank before deleting its imported data." },
      409,
    );
  }
  const actor = requestActor(context);
  // Every statement rechecks that the connection is still disconnected, so a
  // concurrent change deletes nothing and records nothing.
  const disconnected = `EXISTS (SELECT 1 FROM plaid_items
    WHERE id = ? AND organization_id = ? AND status = 'disconnected')`;
  const results = await activityBatch(database, actor.apiKey, [
    connectionDataDeletedEvent(
      database,
      actor.userId,
      organizationId,
      connectionId,
    ),
    database
      .prepare(
        `DELETE FROM finance_transaction_annotations
         WHERE organization_id = ? AND transaction_id IN (
           SELECT id FROM plaid_transactions
           WHERE plaid_item_record_id = ? AND organization_id = ?
         ) AND ${disconnected}`,
      )
      .bind(
        organizationId,
        connectionId,
        organizationId,
        connectionId,
        organizationId,
      ),
    database
      .prepare(
        `DELETE FROM plaid_transactions
         WHERE plaid_item_record_id = ? AND organization_id = ?
           AND ${disconnected}`,
      )
      .bind(connectionId, organizationId, connectionId, organizationId),
    database
      .prepare(
        `DELETE FROM plaid_accounts
         WHERE plaid_item_record_id = ? AND organization_id = ?
           AND ${disconnected}`,
      )
      .bind(connectionId, organizationId, connectionId, organizationId),
    database
      .prepare(
        `DELETE FROM plaid_items
         WHERE id = ? AND organization_id = ? AND status = 'disconnected'`,
      )
      .bind(connectionId, organizationId),
  ]);
  if (results.at(-1)?.meta.changes) return context.body(null, 204);
  return (await findConnectionStatus(database, organizationId, connectionId))
    ? context.json({ error: "Connection changed. Reload and try again." }, 409)
    : context.json({ error: "Connection not found." }, 404);
}

function findConnectionStatus(
  database: D1Database,
  organizationId: string,
  id: string,
) {
  return database
    .prepare(
      "SELECT status FROM plaid_items WHERE id = ? AND organization_id = ?",
    )
    .bind(id, organizationId)
    .first<{ status: string }>();
}

/**
 * Records what a data deletion removes, read in the deleting batch before the
 * rows go. Migration 0081 keeps this event when the connection row is deleted.
 */
function connectionDataDeletedEvent(
  database: D1Database,
  actorId: string,
  organizationId: string,
  connectionId: string,
) {
  return database
    .prepare(
      `${insertActivity}
       SELECT item.organization_id, 'finance_connection', item.id,
              COALESCE(item.institution_name, 'Bank connection'),
              'finance_connection', item.id, 'finance.connection_data_deleted',
              actor.id, actor.name, actor.email, ?,
              json_object(
                'institutionName', item.institution_name,
                'accountCount', (SELECT COUNT(*) FROM plaid_accounts
                  WHERE plaid_item_record_id = item.id
                    AND organization_id = item.organization_id),
                'transactionCount', (SELECT COUNT(*) FROM plaid_transactions
                  WHERE plaid_item_record_id = item.id
                    AND organization_id = item.organization_id),
                'annotationCount', (SELECT COUNT(*)
                  FROM finance_transaction_annotations AS annotation
                  JOIN plaid_transactions AS txn
                    ON txn.id = annotation.transaction_id
                  WHERE txn.plaid_item_record_id = item.id
                    AND txn.organization_id = item.organization_id
                    AND annotation.organization_id = item.organization_id),
                -- Deleting the transactions also deletes their issues (with
                -- the issues' history) and their email links, by trigger.
                'issueCount', (SELECT COUNT(*) FROM issues AS issue
                  JOIN plaid_transactions AS txn ON txn.id = issue.target_id
                  WHERE issue.organization_id = item.organization_id
                    AND issue.target_type = 'finance_transaction'
                    AND txn.plaid_item_record_id = item.id
                    AND txn.organization_id = item.organization_id),
                'openIssueCount', (SELECT COUNT(*) FROM issues AS issue
                  JOIN plaid_transactions AS txn ON txn.id = issue.target_id
                  WHERE issue.organization_id = item.organization_id
                    AND issue.target_type = 'finance_transaction'
                    AND issue.status = 'open'
                    AND txn.plaid_item_record_id = item.id
                    AND txn.organization_id = item.organization_id),
                'emailLinkCount', (SELECT COUNT(*)
                  FROM inbound_email_links AS link
                  JOIN plaid_transactions AS txn ON txn.id = link.target_id
                  WHERE link.organization_id = item.organization_id
                    AND link.target_type = 'finance_transaction'
                    AND txn.plaid_item_record_id = item.id
                    AND txn.organization_id = item.organization_id)
              )
       FROM plaid_items AS item
       JOIN user AS actor ON actor.id = ?
       WHERE item.id = ? AND item.organization_id = ?
         AND item.status = 'disconnected'`,
    )
    .bind(new Date().toISOString(), actorId, connectionId, organizationId);
}

async function insertConnection(
  context: FinanceContext,
  input: {
    institutionId?: string | null | undefined;
    institutionName?: string | null | undefined;
  },
  exchange: ExchangeResponse,
  encrypted: { ciphertext: string; iv: string },
  id: string,
) {
  const now = new Date().toISOString();
  const database = context.env.DB;
  const organizationId = context.get("organizationId");
  const actor = requestActor(context);
  const label = input.institutionName ?? "Bank connection";
  await activityBatch(database, actor.apiKey, [
    database
      .prepare(
        `INSERT INTO plaid_items
         (id, organization_id, plaid_item_id, access_token_ciphertext,
          access_token_iv, institution_id, institution_name, status, created_by,
          created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
      )
      .bind(
        id,
        organizationId,
        exchange.item_id,
        encrypted.ciphertext,
        encrypted.iv,
        input.institutionId ?? null,
        input.institutionName ?? null,
        actor.userId,
        now,
        now,
      ),
    activityStatement(
      database,
      {
        action: "finance.connection_created",
        actorId: actor.userId,
        // Plaid's Item ID and token stay out of activity.
        details: {
          institutionId: input.institutionId ?? null,
          institutionName: input.institutionName ?? null,
        },
        occurredAt: now,
        organizationId,
        root: { id, label, type: "finance_connection" },
        subject: { id, type: "finance_connection" },
      },
      { sql: "changes() > 0", bindings: [] },
    ),
  ]);
}

async function findItem(
  database: D1Database,
  organizationId: string,
  id: string,
) {
  return database
    .prepare(
      `SELECT id, access_token_ciphertext, access_token_iv, cursor, status, institution_name
       FROM plaid_items
       WHERE id = ? AND organization_id = ? AND status <> 'disconnected'`,
    )
    .bind(id, organizationId)
    .first<
      PlaidItemRow & { status: string; institution_name: string | null }
    >();
}

async function findItemByPlaidId(database: D1Database, plaidItemId: string) {
  return database
    .prepare(
      `SELECT id, organization_id AS organizationId
       FROM plaid_items WHERE plaid_item_id = ?`,
    )
    .bind(plaidItemId)
    .first<{ id: string; organizationId: string }>();
}
