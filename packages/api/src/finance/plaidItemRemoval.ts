import {
  type SystemActor,
  systemActivityStatement,
} from "../shared/systemActivity";
import type { Bindings } from "../types";
import { requireEncryptionKey } from "./financeLinkTokens";
import { PlaidApiError, type PlaidRequest } from "./plaid";
import { decryptToken } from "./plaidCrypto";

/** The stored columns that removing a connection's Item needs. */
export interface RemovableItem {
  access_token_ciphertext: string;
  access_token_iv: string;
  id: string;
  institution_name: string | null;
  status: string;
}

interface Condition {
  bindings: string[];
  sql: string;
}

interface RemovalOptions {
  /** The claim is taken only while this holds. */
  condition?: Condition;
  /**
   * Keeps a bank `disconnecting` when Plaid's answer does not say whether the
   * Item is gone, so a retry that finds its token invalid can finish. Without
   * it, the bank goes back to the status it had.
   */
  keepUnanswered?: boolean;
}

/**
 * Claims a connection and removes its Item at Plaid, which ends the bank's
 * access and Plaid's monthly charge. The caller then records the
 * disconnection. `busy` means a sync or another disconnect holds it, or
 * `condition` no longer does; Plaid was not called. A failure ends the claim
 * and is thrown.
 */
export async function removeItem(
  env: Bindings,
  requestPlaid: PlaidRequest,
  organizationId: string,
  item: RemovableItem,
  {
    condition = { bindings: [], sql: "1 = 1" },
    keepUnanswered = false,
  }: RemovalOptions = {},
): Promise<"busy" | "removed"> {
  const accessToken = await decryptToken(
    {
      ciphertext: item.access_token_ciphertext,
      iv: item.access_token_iv,
    },
    requireEncryptionKey(env),
    `${organizationId}:${item.id}`,
  );
  if (!(await claimDisconnection(env.DB, item.id, condition))) return "busy";
  try {
    await requestPlaid(env, "/item/remove", { access_token: accessToken });
  } catch (error) {
    // The earlier request may have removed the remote Item before its local
    // commit was interrupted. An expired claim can finish that disconnection.
    const alreadyRemoved =
      error instanceof PlaidApiError &&
      (error.code === "ITEM_NOT_FOUND" ||
        (item.status === "disconnecting" &&
          error.code === "INVALID_ACCESS_TOKEN"));
    if (!alreadyRemoved) {
      if (keepUnanswered && mayBeRemoved(item, error))
        await expireDisconnectionClaim(env.DB, item.id);
      else await releaseDisconnectionClaim(env.DB, item, error);
      throw error;
    }
  }
  return "removed";
}

/** Erases a claimed connection's token and marks it disconnected. */
export function disconnectedStatement(
  database: D1Database,
  organizationId: string,
  itemId: string,
  now: string,
) {
  return database
    .prepare(
      `UPDATE plaid_items SET access_token_ciphertext = '', access_token_iv = '', cursor = NULL,
      status = 'disconnected', daily_sync = 0, disconnect_lease_until = NULL,
      error_code = NULL, error_message = NULL, disconnected_at = ?, updated_at = ?
      WHERE id = ? AND organization_id = ? AND status = 'disconnecting'`,
    )
    .bind(now, now, itemId, organizationId);
}

/**
 * Disconnects every bank an organization still has at Plaid, for a purge that
 * is about to delete their tokens. Each is claimed only while `condition`
 * holds. One that fails does not keep the others connected: the first failure
 * is thrown after all were tried. A bank something else holds is passed over,
 * so check that none is left before deleting them.
 */
export async function disconnectOrganizationItems(
  env: Bindings,
  requestPlaid: PlaidRequest,
  actor: SystemActor,
  organizationId: string,
  condition: Condition,
) {
  const { results } = await env.DB.prepare(
    `SELECT id, access_token_ciphertext, access_token_iv, institution_name, status
     FROM plaid_items WHERE organization_id = ? AND status <> 'disconnected'
     ORDER BY created_at, id`,
  )
    .bind(organizationId)
    .all<RemovableItem>();
  const failures: unknown[] = [];
  for (const item of results) {
    try {
      const removal = await removeItem(
        env,
        requestPlaid,
        organizationId,
        item,
        { condition, keepUnanswered: true },
      );
      if (removal === "removed")
        await recordPurgeDisconnection(env.DB, actor, organizationId, item);
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length) throw failures[0];
}

async function recordPurgeDisconnection(
  database: D1Database,
  actor: SystemActor,
  organizationId: string,
  item: RemovableItem,
) {
  const now = new Date().toISOString();
  await database.batch([
    disconnectedStatement(database, organizationId, item.id, now),
    systemActivityStatement(
      database,
      actor,
      {
        action: "finance.connection_disconnected",
        details: { dailySync: false },
        occurredAt: now,
        organizationId,
        root: {
          id: item.id,
          label: item.institution_name ?? "Bank connection",
          type: "finance_connection",
        },
        subject: { id: item.id, type: "finance_connection" },
      },
      { bindings: [], sql: "changes() > 0" },
    ),
  ]);
}

/** No answer, or a server error, now or in an attempt this one retries. */
function mayBeRemoved(item: RemovableItem, error: unknown) {
  if (item.status === "disconnecting") return true;
  if (!(error instanceof PlaidApiError)) return true;
  // Missing credentials stop a request before it reaches Plaid.
  return error.status >= 500 && error.code !== "NOT_CONFIGURED";
}

/** Lets the next attempt take over a removal that may have happened. */
async function expireDisconnectionClaim(database: D1Database, id: string) {
  await database
    .prepare(
      `UPDATE plaid_items SET disconnect_lease_until = ?
       WHERE id = ? AND status = 'disconnecting'`,
    )
    .bind(new Date().toISOString(), id)
    .run();
}

async function releaseDisconnectionClaim(
  database: D1Database,
  item: { id: string; status: string },
  error: unknown,
) {
  await database
    .prepare(
      `UPDATE plaid_items SET status = ?, disconnect_lease_until = NULL,
        error_code = CASE WHEN ? THEN ? ELSE error_code END,
        error_message = CASE WHEN ? THEN ? ELSE error_message END
        WHERE id = ? AND status = 'disconnecting'`,
    )
    .bind(
      item.status === "disconnecting" ? "error" : item.status,
      item.status === "disconnecting" ? 1 : 0,
      error instanceof PlaidApiError ? error.code : "DISCONNECT_FAILED",
      item.status === "disconnecting" ? 1 : 0,
      error instanceof PlaidApiError
        ? error.message
        : "Could not disconnect this bank. Try again.",
      item.id,
    )
    .run();
}

/** Waiting jobs must not prevent revoking bank access during an outage. Only a
 * live consumer blocks the claim; the same transaction cancels all other work. */
async function claimDisconnection(
  database: D1Database,
  id: string,
  condition: Condition,
) {
  const now = new Date().toISOString();
  const [claimed] = await database.batch([
    database
      .prepare(`UPDATE plaid_items SET status = 'disconnecting', disconnect_lease_until = ?
      WHERE id = ? AND (status IN ('active', 'error') OR
        (status = 'disconnecting' AND disconnect_lease_until <= ?)) AND NOT EXISTS
        (SELECT 1 FROM job_runs WHERE connection_id = ?
          AND status = 'running' AND lease_until > ?) AND ${condition.sql}`)
      .bind(
        new Date(Date.now() + 20 * 60_000).toISOString(),
        id,
        now,
        id,
        now,
        ...condition.bindings,
      ),
    database
      .prepare(`UPDATE job_runs SET status = 'cancelled', finished_at = ?,
      lease_until = NULL, error_code = 'SYNC_CANCELLED',
      error_message = 'Cancelled by a disconnect request.'
      WHERE connection_id = ? AND status IN ('queued', 'running') AND changes() > 0`)
      .bind(now, id),
  ]);
  return Boolean(claimed?.meta.changes);
}
