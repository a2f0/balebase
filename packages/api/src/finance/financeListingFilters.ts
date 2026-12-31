import { financeRoutes } from "@balebase/validators/finance";
import { decodeCursor } from "../shared/cursorPagination";
import type { FinanceContext } from "./financeContext";

/** Filters are applied before pagination, including for older imported years. */
export function financeListingFilters(context: FinanceContext) {
  const accountIds = context.req.queries("accountId") ?? [];
  const year = context.req.query("year");
  const report = reportFilters(context);
  const uncategorized = context.req.query("uncategorized");
  const category = context.req.query("category");
  // Transactions shown under the same name: the merchant, else Plaid's name.
  const name = context.req.query("name");
  // Clients before 0.1.52, including installed mobile apps, filter by id.
  const categoryId = context.req.query("categoryId");
  const cursor = parseCursor(context.req.query("cursor"));
  if (
    accountIds.length > 200 ||
    accountIds.some((id) => !id || id.length > 200) ||
    (year !== undefined && !/^[1-9]\d{3}$/.test(year)) ||
    !report ||
    (uncategorized !== undefined && uncategorized !== "true") ||
    (category !== undefined && (!category || category.length > 200)) ||
    (name !== undefined && (!name || name.length > 200)) ||
    (categoryId !== undefined && (!categoryId || categoryId.length > 200)) ||
    cursor === false
  ) {
    return null;
  }
  const conditions = [
    "txn.organization_id = ?",
    "txn.source_status = 'active'",
  ];
  const bindings: (string | number)[] = [context.get("organizationId")];
  if (accountIds.length) {
    conditions.push(
      "txn.account_record_id IN (SELECT value FROM json_each(?))",
    );
    bindings.push(JSON.stringify(accountIds));
  }
  if (year) {
    conditions.push("txn.transaction_date BETWEEN ? AND ?");
    bindings.push(`${year}-01-01`, `${year}-12-31`);
  }
  conditions.push(...report.conditions);
  bindings.push(...report.bindings);
  if (uncategorized) {
    // Match the uncategorized expense bucket in financeReports.ts.
    conditions.push(
      "annotation.expense_category_id IS NULL",
      "txn.pending = 0",
      "txn.amount > 0",
      "COALESCE(txn.category_primary, '') NOT IN ('TRANSFER_OUT', 'LOAN_PAYMENTS')",
    );
  }
  if (category) {
    // An unknown slug matches nothing rather than failing the whole listing.
    conditions.push(
      `annotation.expense_category_id = (
         SELECT id FROM finance_expense_categories
         WHERE organization_id = txn.organization_id AND slug = ?
       )`,
    );
    bindings.push(category);
  }
  if (name) {
    conditions.push("COALESCE(txn.merchant_name, txn.name) = ?");
    bindings.push(name);
  }
  if (categoryId) {
    conditions.push("annotation.expense_category_id = ?");
    bindings.push(categoryId);
  }
  if (cursor) {
    conditions.push("(txn.transaction_date, txn.id) < (?, ?)");
    bindings.push(...cursor);
  }
  return { bindings, where: conditions.join(" AND ") };
}

function parseCursor(value: string | undefined) {
  if (value === undefined) return null;
  const cursor = decodeCursor(value, 512);
  return cursor &&
    /^\d{4}-\d{2}-\d{2}$/.test(cursor[0]) &&
    cursor[1].length <= 200
    ? cursor
    : false;
}

/**
 * The expense report's date range and posted-only rule, so the transactions
 * its totals count can be listed. Undefined when one is invalid.
 */
function reportFilters(context: FinanceContext) {
  const range = financeRoutes.expenseReport.query.safeParse({
    from: context.req.query("from"),
    to: context.req.query("to"),
  });
  const posted = context.req.query("posted");
  if (!range.success || (posted !== undefined && posted !== "true"))
    return undefined;
  const conditions: string[] = [];
  const bindings: string[] = [];
  if (range.data.from) {
    conditions.push("txn.transaction_date >= ?");
    bindings.push(range.data.from);
  }
  if (range.data.to) {
    conditions.push("txn.transaction_date <= ?");
    bindings.push(range.data.to);
  }
  if (posted) conditions.push("txn.pending = 0");
  return { bindings, conditions };
}
