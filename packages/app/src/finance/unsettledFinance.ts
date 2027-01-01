import { type CategoryChange, categoryYearCounts } from "@balebase/client-sdk";
import type {
  FinanceData,
  FinanceTransaction,
} from "@balebase/validators/finance";

/**
 * `data` with the categories its transactions will have once the changes on
 * their way are saved and read back, and its categories' counts to match.
 * Transactions that already have theirs are left alone.
 */
export function withUnsettledCategories(
  data: FinanceData | undefined,
  categories: ReadonlyMap<string, string | null>,
): FinanceData | undefined {
  if (!data || !categories.size) return data;
  const moved = new Map<string, FinanceTransaction>();
  const changes: CategoryChange[] = [];
  for (const transaction of data.transactions) {
    const { expenseCategoryId: from, id } = transaction;
    const to = categories.get(id);
    if (to === undefined || to === from) continue;
    moved.set(id, transaction);
    changes.push({ from, id, to });
  }
  if (!changes.length) return data;
  const counts = new Map<string | null, number>();
  for (const { from, to } of changes) {
    counts.set(to, (counts.get(to) ?? 0) + 1);
    counts.set(from, (counts.get(from) ?? 0) - 1);
  }
  return {
    ...data,
    categories: data.categories.map((category) => {
      const change = counts.get(category.id) ?? 0;
      return change
        ? {
            ...category,
            transactionCount: category.transactionCount + change,
            transactionCountsByYear: categoryYearCounts(
              category.id,
              category.transactionCountsByYear,
              changes,
              moved,
            ),
          }
        : category;
    }),
    transactions: data.transactions.map((transaction) =>
      moved.has(transaction.id)
        ? {
            ...transaction,
            expenseCategoryId: categories.get(transaction.id) ?? null,
          }
        : transaction,
    ),
  };
}
