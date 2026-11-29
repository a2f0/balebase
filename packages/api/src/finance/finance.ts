import {
  type FinanceAccount,
  type FinanceConnection,
  type FinanceTransactionSource,
  financeRoutes,
} from "@balebase/validators/finance";
import { Hono } from "hono";
import type { ApiEnv } from "../auth/apiEnv";
import { listLinkedEmails, toLinkedEmail } from "../inbox/inboundEmailLinks";
import { requirePaidFeature } from "../organizations/paidFeatureAccess";
import { activityBatch, findActivity } from "../shared/activity";
import { cursorPage, encodeCursor } from "../shared/cursorPagination";
import { readBody, respond } from "../shared/respond";
import { respondToUnexpectedError } from "../shared/unexpectedError";
import type { Bindings } from "../types";
import { accountDetail } from "./financeAccountDetail";
import {
  addDefaultCategories,
  assignTransactionCategory,
  assignTransactionsCategory,
  createCategory,
  deleteCategory,
  listCategories,
  listExpenseCategories,
  renameCategory,
} from "./financeCategories";
import {
  connectionActivity,
  connectionDetail,
} from "./financeConnectionDetail";
import {
  deleteConnectionData,
  disconnectConnection,
  exchangePublicToken,
} from "./financeConnections";
import type { FinanceContext } from "./financeContext";
import {
  type InstitutionHealthCache,
  institutionHealth,
} from "./financeInstitutionHealth";
import {
  createLinkToken,
  createUpdateLinkToken,
  reportLinkDiagnostics,
  reportLoginRepair,
} from "./financeLinkTokens";
import { financeListingFilters } from "./financeListingFilters";
import { expenseReport } from "./financeReports";
import { categorizationRules } from "./financeRules";
import {
  connectionSyncStatus,
  startConnectionSync,
  updateSyncSettings,
} from "./financeSyncRoutes";
import { transactionChanges } from "./financeTransactionChanges";
import {
  type TransactionRow,
  toTransaction,
  transactionRowSelect,
} from "./financeTransactionRows";
import { searchTransactions } from "./financeTransactionSearch";
import { PlaidApiError, type PlaidRequest, plaidRequest } from "./plaid";

const transactionPageSize = 250;

interface ConnectionRow {
  account_count: number;
  daily_sync: number;
  sync_status: FinanceConnection["syncStatus"];
  created_at: string;
  error_code: string | null;
  id: string;
  institution_id: string | null;
  institution_name: string | null;
  last_synced_at: string | null;
  status: string;
}

interface AccountRow {
  available_balance: number | null;
  currency_code: string | null;
  current_balance: number | null;
  id: string;
  institution_name: string | null;
  mask: string | null;
  name: string;
  official_name: string | null;
  subtype: string | null;
  type: string;
}

export function createFinanceRouter(requestPlaid: PlaidRequest = plaidRequest) {
  const finance = new Hono<ApiEnv>();
  finance.use("*", requirePaidFeature("finance"));

  finance.get("/", async (context) => financeListing(context));
  finance.post("/link-token", async (context) =>
    createLinkToken(context, requestPlaid),
  );
  finance.post("/link-diagnostics", reportLinkDiagnostics);
  finance.post("/exchange", async (context) =>
    exchangePublicToken(context, requestPlaid),
  );
  finance.post("/connections/:id/link-token", async (context) =>
    createUpdateLinkToken(context, requestPlaid),
  );
  finance.post("/connections/:id/login-repairs", reportLoginRepair);
  finance.post("/connections/:id/sync-jobs", startConnectionSync);
  finance.get("/connections/:id/sync-status", connectionSyncStatus);
  finance.patch("/connections/:id/sync-settings", updateSyncSettings);
  finance.get("/connections/:id", connectionDetail);
  finance.get("/connections/:id/activity", connectionActivity);
  const healthCache: InstitutionHealthCache = new Map();
  finance.get("/connections/:id/institution-health", async (context) =>
    institutionHealth(context, requestPlaid, healthCache),
  );
  finance.delete("/connections/:id", async (context) =>
    disconnectConnection(context, requestPlaid),
  );
  finance.delete("/connections/:id/data", deleteConnectionData);
  finance.get("/accounts/:id", accountDetail);
  finance.get("/transactions", searchTransactions);
  // Before /transactions/:id, which would take "changes" as an ID.
  finance.get("/transactions/changes", transactionChanges);
  finance.get("/transactions/:id", transactionDetail);
  finance.get("/transactions/:id/activity", transactionActivity);
  finance.patch("/transactions/:id/annotation", updateTransactionAnnotation);
  finance.put("/transactions/category", assignTransactionsCategory);
  finance.put("/transactions/:id/category", assignTransactionCategory);
  finance.get("/categories", listCategories);
  finance.post("/categories", createCategory);
  finance.post("/categories/defaults", addDefaultCategories);
  finance.patch("/categories/:id", renameCategory);
  finance.delete("/categories/:id", deleteCategory);
  finance.route("/categorization-rules", categorizationRules);
  finance.get("/reports/expenses", expenseReport);
  finance.onError((error, context) => {
    if (error instanceof PlaidApiError) {
      const status = error.status === 503 ? 503 : 502;
      return context.json({ code: error.code, error: error.message }, status);
    }
    return respondToUnexpectedError(error, context);
  });
  return finance;
}

async function financeListing(context: FinanceContext) {
  const filters = financeListingFilters(context);
  const include = context.req.query("transactions");
  if (!filters || (include !== undefined && include !== "none"))
    return context.json({ error: "Invalid transaction filters." }, 400);
  // Devices that keep transactions (the sync feed) ask for the rest only.
  const withTransactions = include === undefined;
  const organizationId = context.get("organizationId");
  const [connections, accounts, transactions, categories, linkedEmails] =
    await Promise.all([
      listConnections(context.env.DB, organizationId),
      listAccounts(context.env.DB, organizationId),
      withTransactions ? listTransactions(context.env.DB, filters) : [],
      listExpenseCategories(context.env.DB, organizationId),
      withTransactions
        ? listLinkedEmails(
            context.env.DB,
            organizationId,
            "finance_transaction",
          )
        : [],
    ]);
  const emailsByTransaction = Map.groupBy(
    linkedEmails,
    ({ target_id }) => target_id,
  );
  const page = cursorPage(transactions, transactionPageSize, (row) =>
    encodeCursor(row.transaction_date, row.id),
  );
  return respond(context, financeRoutes.listing, {
    accounts: accounts.map(toAccount),
    categories,
    configured: isConfigured(context.env),
    connections: connections.map(toConnection),
    nextCursor: page.nextCursor,
    organizationId: context.get("organizationId"),
    userId: context.get("authSession").user.id,
    transactions: page.items.map((row) =>
      toTransaction(
        row,
        (emailsByTransaction.get(row.id) ?? []).map(toLinkedEmail),
      ),
    ),
  });
}

async function transactionDetail(context: FinanceContext) {
  const organizationId = context.get("organizationId");
  const id = context.req.param("id") ?? "";
  const [[row], source] = await Promise.all([
    listTransactions(context.env.DB, {
      where:
        "txn.organization_id = ? AND txn.id = ? AND txn.source_status = 'active'",
      bindings: [organizationId, id],
    }),
    findTransactionSource(context.env.DB, organizationId, id),
  ]);
  if (!row || !source)
    return context.json({ error: "Transaction not found." }, 404);
  const [categories, emails] = await Promise.all([
    listExpenseCategories(context.env.DB, organizationId),
    listLinkedEmails(
      context.env.DB,
      organizationId,
      "finance_transaction",
      row.id,
    ),
  ]);
  return respond(context, financeRoutes.transaction, {
    transaction: toTransaction(row, emails.map(toLinkedEmail)),
    categories,
    source,
  });
}

/** Stored Plaid fields that the listing omits, for the transaction page. */
async function findTransactionSource(
  database: D1Database,
  organizationId: string,
  id: string,
) {
  return database
    .prepare(
      `SELECT txn.plaid_transaction_id AS plaidTransactionId,
              txn.pending_transaction_id AS pendingTransactionId,
              txn.updated_at AS updatedAt,
              item.institution_name AS institutionName,
              account.official_name AS accountOfficialName,
              account.mask AS accountMask, account.type AS accountType,
              account.subtype AS accountSubtype
       FROM plaid_transactions AS txn
       JOIN plaid_accounts AS account ON account.id = txn.account_record_id
       JOIN plaid_items AS item ON item.id = txn.plaid_item_record_id
       WHERE txn.organization_id = ? AND txn.id = ?
         AND txn.source_status = 'active'`,
    )
    .bind(organizationId, id)
    .first<FinanceTransactionSource>();
}

async function transactionActivity(context: FinanceContext) {
  const id = context.req.param("id") ?? "";
  const exists = await context.env.DB.prepare(`SELECT id FROM plaid_transactions
    WHERE id = ? AND organization_id = ? AND source_status = 'active'`)
    .bind(id, context.get("organizationId"))
    .first();
  if (!exists) return context.json({ error: "Transaction not found." }, 404);
  const page = await findActivity(
    context.env.DB,
    context.get("organizationId"),
    context.req.query("cursor"),
    { type: "finance_transaction", id },
    true,
  );
  return page
    ? respond(context, financeRoutes.transactionActivity, page)
    : context.json({ error: "Invalid activity cursor." }, 400);
}

async function updateTransactionAnnotation(context: FinanceContext) {
  const transactionId = context.req.param("id") ?? "";
  const annotation = await readBody(
    context,
    financeRoutes.updateTransactionAnnotation,
    "A valid annotation is required.",
  );
  if (annotation instanceof Response) return annotation;
  const organizationId = context.get("organizationId");
  const transaction = await context.env.DB.prepare(
    `SELECT id FROM plaid_transactions
       WHERE id = ? AND organization_id = ?`,
  )
    .bind(transactionId, organizationId)
    .first<{ id: string }>();
  if (!transaction) {
    return context.json({ error: "Transaction not found." }, 404);
  }
  const now = new Date().toISOString();
  const userId = context.get("authSession").user.id;
  const statement = context.env.DB.prepare(
    `INSERT INTO finance_transaction_annotations
       (transaction_id, organization_id, note, labels,
        reviewed, created_by, updated_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(transaction_id) DO UPDATE SET
         note = excluded.note,
         labels = excluded.labels,
         reviewed = excluded.reviewed,
         updated_by = excluded.updated_by,
         updated_at = excluded.updated_at`,
  ).bind(
    transactionId,
    organizationId,
    annotation.note,
    JSON.stringify(annotation.labels),
    annotation.reviewed ? 1 : 0,
    userId,
    userId,
    now,
    now,
  );
  await activityBatch(context.env.DB, context.get("apiKey"), [statement]);
  return respond(context, financeRoutes.updateTransactionAnnotation, {
    annotation,
  });
}

async function listConnections(database: D1Database, organizationId: string) {
  const result = await database
    .prepare(
      `SELECT item.id, item.institution_id, item.institution_name, item.status,
              item.error_code, item.last_synced_at, item.created_at, item.daily_sync,
              (SELECT status FROM job_runs WHERE connection_id = item.id
                ORDER BY created_at DESC, rowid DESC LIMIT 1) AS sync_status,
              COUNT(account.id) AS account_count
       FROM plaid_items AS item
       LEFT JOIN plaid_accounts AS account
         ON account.plaid_item_record_id = item.id
       WHERE item.organization_id = ?
       GROUP BY item.id ORDER BY item.created_at DESC`,
    )
    .bind(organizationId)
    .all<ConnectionRow>();
  return result.results;
}

async function listAccounts(database: D1Database, organizationId: string) {
  const result = await database
    .prepare(
      `SELECT account.id, account.name, account.official_name, account.mask,
              account.type, account.subtype, account.current_balance,
              account.available_balance, account.currency_code,
              item.institution_name
       FROM plaid_accounts AS account
       JOIN plaid_items AS item ON item.id = account.plaid_item_record_id
       WHERE account.organization_id = ? ORDER BY account.name ASC`,
    )
    .bind(organizationId)
    .all<AccountRow>();
  return result.results;
}

async function listTransactions(
  database: D1Database,
  filters: NonNullable<ReturnType<typeof financeListingFilters>>,
) {
  const result = await database
    .prepare(
      `${transactionRowSelect}
       WHERE ${filters.where}
       ORDER BY txn.transaction_date DESC, txn.id DESC
       LIMIT ${transactionPageSize + 1}`,
    )
    .bind(...filters.bindings)
    .all<TransactionRow>();
  return result.results;
}

function toConnection(row: ConnectionRow): FinanceConnection {
  return {
    accountCount: row.account_count,
    dailySync: Boolean(row.daily_sync),
    syncStatus: row.sync_status,
    createdAt: row.created_at,
    errorCode: row.error_code,
    id: row.id,
    institutionId: row.institution_id,
    institutionName: row.institution_name,
    lastSyncedAt: row.last_synced_at,
    status: row.status,
  };
}

function toAccount(row: AccountRow): FinanceAccount {
  return {
    availableBalance: row.available_balance,
    currencyCode: row.currency_code,
    currentBalance: row.current_balance,
    id: row.id,
    institutionName: row.institution_name,
    mask: row.mask,
    name: row.name,
    officialName: row.official_name,
    subtype: row.subtype,
    type: row.type,
  };
}

function isConfigured(env: Bindings) {
  return Boolean(
    env.PLAID_CLIENT_ID && env.PLAID_SECRET && env.PLAID_TOKEN_ENCRYPTION_KEY,
  );
}

export const finance = createFinanceRouter();
