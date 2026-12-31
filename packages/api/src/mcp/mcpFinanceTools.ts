import { financeRoutes } from "@balebase/validators/finance";
import { activityCursor, type McpTool } from "./mcpToolSchema";

const categoryName = {
  name: "Category name, unique in the organization; repeated spaces collapse.",
};
const transactionId = {
  id: "Transaction id from get_finance_overview or search_finance_transactions.",
};
const categoryId = { id: "Category id from list_expense_categories." };
const connectionId = { id: "Connection id from get_finance_overview." };
const ruleId = { id: "Rule id from list_categorization_rules." };
const ruleFields = {
  categoryId: "Category id from list_expense_categories.",
  matchType:
    "How payeeName matches a transaction's shown name (merchant, else description): exact, or literal text it starts with or contains. Case and spaces matter; there are no wildcards.",
  payeeName:
    "Payee text to match, exactly as transactions show it. Each payee text can have one rule.",
};

export const financeTools: McpTool[] = [
  {
    description:
      "Gets connected bank institutions, accounts and balances, expense categories, and the 250 newest transactions with notes, labels, categories, and linked emails. Filters narrow the transactions and combine; pass nextCursor, keeping the same filters, for the next 250. To list what a get_expense_report total counts, send its from and to, posted, and either category or uncategorized.",
    descriptions: {
      accountId: "Account id, or a list of them; omit for every account.",
      category: "Expense category slug from list_expense_categories.",
      cursor: "The nextCursor from the previous page; omit for the newest.",
      from: "First transaction date, YYYY-MM-DD; omit for no lower bound.",
      name: "Exact transaction name (merchant, else description), such as Shell.",
      posted: '"true" to leave out pending transactions, as reports do.',
      to: "Last transaction date, YYYY-MM-DD; omit for no upper bound.",
      transactions:
        '"none" for connections, accounts, and categories without transactions.',
      uncategorized: '"true" for uncategorized spending only.',
      year: "Four-digit year of the transaction date, such as 2026.",
    },
    name: "get_finance_overview",
    // Clients before 0.1.52 filter by category id; category replaces it.
    omit: ["categoryId"],
    route: financeRoutes.listing,
    title: "Get finance overview",
  },
  {
    description:
      "Finds up to 25 recent transactions whose name or merchant contains the query, or whose amount matches it (for example 42.50 or $1,200).",
    descriptions: { q: "Search text or amount; empty returns the newest." },
    name: "search_finance_transactions",
    route: financeRoutes.searchTransactions,
    title: "Search finance transactions",
  },
  {
    description:
      "Lists expense categories with their URL slugs and how many transactions each has.",
    name: "list_expense_categories",
    route: financeRoutes.listCategories,
    title: "List expense categories",
  },
  {
    description:
      "Totals posted spending by category and currency for an inclusive date range. Refunds reduce their category; uncategorized transfers and loan payments are reported separately. get_finance_overview lists the transactions behind a total.",
    descriptions: {
      from: "First day, YYYY-MM-DD; omit for no lower bound.",
      to: "Last day, YYYY-MM-DD; omit for no upper bound.",
    },
    name: "get_expense_report",
    route: financeRoutes.expenseReport,
    title: "Get expense report",
  },
  {
    description:
      "Gets one bank connection: its status and last error, who connected it, sync and disconnect times, daily sync, imported history, and accounts.",
    descriptions: connectionId,
    name: "get_finance_connection",
    route: financeRoutes.connection,
    title: "Get finance connection",
  },
  {
    description:
      "Gets one bank account: its balances, connection, imported history, and ten newest transactions.",
    descriptions: { id: "Account id from get_finance_overview." },
    name: "get_finance_account",
    route: financeRoutes.account,
    title: "Get finance account",
  },
  {
    description: "Turns a bank connection's automatic daily sync on or off.",
    descriptions: {
      ...connectionId,
      dailySync: "Whether to sync the connection every day.",
    },
    name: "update_finance_sync_settings",
    route: financeRoutes.updateSyncSettings,
    title: "Update finance sync settings",
  },
  {
    description:
      "Queues a durable background sync from Plaid for one bank connection and returns its job. Use get_finance_sync_status to check completion; leaving the session does not stop it.",
    descriptions: connectionId,
    name: "sync_finance_connection",
    openWorld: true,
    route: financeRoutes.startSync,
    title: "Sync finance connection",
  },
  {
    description:
      "Gets the latest background sync job and connection status without loading transactions.",
    descriptions: connectionId,
    name: "get_finance_sync_status",
    route: financeRoutes.syncStatus,
    title: "Get finance sync status",
  },
  {
    description:
      "Gets Plaid's live health for a connection's bank across all Plaid users, with logins (including repairs) and transaction updates reported separately as percentages of recent requests. Null fields mean unknown, not healthy. Answers are reused for up to five minutes.",
    descriptions: connectionId,
    name: "get_finance_institution_health",
    openWorld: true,
    route: financeRoutes.institutionHealth,
    title: "Get finance institution health",
  },
  {
    description:
      "Lists one bank connection's history, newest first, 50 events per page: who connected it, requested syncs, changed daily sync, or disconnected it. Works for disconnected connections. Pass nextCursor to page.",
    descriptions: { ...connectionId, ...activityCursor },
    name: "list_finance_connection_activity",
    route: financeRoutes.connectionActivity,
    title: "List finance connection activity",
  },
  {
    description:
      "Replaces a transaction's note, labels, and reviewed flag. Send the current values for anything that should stay.",
    descriptions: {
      ...transactionId,
      labels: "Labels; this replaces the current labels.",
      note: "Note; this replaces the current note.",
      reviewed: "Whether the transaction has been reviewed.",
    },
    name: "annotate_finance_transaction",
    route: financeRoutes.updateTransactionAnnotation,
    title: "Annotate finance transaction",
  },
  {
    description: "Assigns a transaction to an expense category.",
    descriptions: {
      ...transactionId,
      categoryId: "Category id, or null to uncategorize.",
    },
    name: "categorize_finance_transaction",
    route: financeRoutes.setTransactionCategory,
    title: "Categorize finance transaction",
  },
  {
    description:
      "Assigns up to 250 transactions to one expense category in one change; any unknown transaction id rejects the whole request.",
    descriptions: {
      categoryId: "Category id, or null to uncategorize.",
      transactionIds:
        "Transaction ids from get_finance_overview or search_finance_transactions.",
    },
    name: "categorize_finance_transactions",
    route: financeRoutes.setTransactionsCategory,
    title: "Categorize finance transactions",
  },
  {
    description: "Creates an expense category.",
    descriptions: categoryName,
    name: "create_expense_category",
    route: financeRoutes.createCategory,
    title: "Create expense category",
  },
  {
    description:
      "Adds the common set of expense categories, skipping names that already exist.",
    name: "add_default_expense_categories",
    route: financeRoutes.addDefaultCategories,
    title: "Add default expense categories",
  },
  {
    description: "Renames an expense category.",
    descriptions: { ...categoryId, ...categoryName },
    name: "rename_expense_category",
    route: financeRoutes.renameCategory,
    title: "Rename expense category",
  },
  {
    description:
      "Deletes an expense category; its transactions become uncategorized.",
    descriptions: categoryId,
    destructive: true,
    name: "delete_expense_category",
    route: financeRoutes.deleteCategory,
    title: "Delete expense category",
  },
  {
    description:
      "Lists the rules that categorize matching payees' transactions as they are imported, with who created each and how many existing uncategorized transactions it matches.",
    name: "list_categorization_rules",
    route: financeRoutes.listCategorizationRules,
    title: "List categorization rules",
  },
  {
    description:
      "Creates a rule that gives matching payees' newly imported transactions an expense category. Rules only fill uncategorized transactions; they never change a category someone chose.",
    descriptions: {
      applyToExisting:
        "Whether to also categorize the existing uncategorized transactions it matches now.",
      ...ruleFields,
    },
    name: "create_categorization_rule",
    route: financeRoutes.createCategorizationRule,
    title: "Create categorization rule",
  },
  {
    description:
      "Categorizes every existing uncategorized transaction a rule matches and returns how many it filled. list_categorization_rules shows the count beforehand.",
    descriptions: ruleId,
    name: "apply_categorization_rule",
    route: financeRoutes.applyCategorizationRule,
    title: "Apply categorization rule",
  },
  {
    description:
      "Replaces a rule's payee text, match type, and category. It categorizes nothing itself, and transactions the rule already filled keep their category.",
    descriptions: { ...ruleId, ...ruleFields },
    name: "update_categorization_rule",
    route: financeRoutes.updateCategorizationRule,
    title: "Update categorization rule",
  },
  {
    description:
      "Deletes a categorization rule; transactions it categorized keep their category.",
    descriptions: ruleId,
    destructive: true,
    name: "delete_categorization_rule",
    route: financeRoutes.deleteCategorizationRule,
    title: "Delete categorization rule",
  },
];
