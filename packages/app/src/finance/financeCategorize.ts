import {
  type CategoryChange,
  categoryYearCounts,
  errorMessage,
  refused,
} from "@balebase/client-sdk";
import type {
  FinanceData,
  FinanceTransaction,
} from "@balebase/validators/finance";
import { financeLimits } from "@balebase/validators/rules";
import type { Dispatch, SetStateAction } from "react";
import { balebase } from "../balebase";

/**
 * Assigns a transaction's single expense category right away, updating the
 * list and category counts optimistically and restoring them on failure.
 */
export function categorizeTransaction(
  setData: Dispatch<SetStateAction<FinanceData | undefined>>,
  setError: (message: string | undefined) => void,
  setSaving: (saving: boolean) => void,
  refresh: () => Promise<void>,
  onRefused: (cause: unknown) => Promise<void>,
) {
  return async (transaction: FinanceTransaction, categoryId: string | null) => {
    const previous = transaction.expenseCategoryId;
    if (previous === categoryId) return;
    const change = [{ from: previous, id: transaction.id, to: categoryId }];
    setError(undefined);
    setData((current) => withCategories(current, change));
    setSaving(true);
    try {
      await balebase().api.finance.setTransactionCategory(
        transaction.id,
        categoryId,
      );
      // Saved transactions catch up, so the change outlasts going offline.
      await refresh();
    } catch (cause) {
      setData((current) => withCategories(current, reversed(change)));
      setError(errorMessage(cause, "Could not update finances."));
      if (refused(cause)) await onRefused(cause);
    } finally {
      setSaving(false);
    }
  };
}

/**
 * Gives the selected transactions one category, optimistically, saving them
 * a request's worth at a time. A failed request restores its rows and the
 * ones not yet sent; rows already saved keep their new category.
 */
export function categorizeTransactions(
  setData: Dispatch<SetStateAction<FinanceData | undefined>>,
  setError: (message: string | undefined) => void,
  setSaving: (saving: boolean) => void,
  refresh: () => Promise<void>,
  onRefused: (cause: unknown) => Promise<void>,
) {
  return async (
    transactions: FinanceTransaction[],
    categoryId: string | null,
  ) => {
    setSaving(true);
    try {
      return await saveCategories(
        setData,
        setError,
        transactions,
        categoryId,
        onRefused,
      );
    } finally {
      // A load during the save (a filter change, sync polling) replaced the
      // optimistic rows, and a rollback may have landed on it; the server's
      // rows and counts settle both.
      await refresh();
      setSaving(false);
    }
  };
}

async function saveCategories(
  setData: Dispatch<SetStateAction<FinanceData | undefined>>,
  setError: (message: string | undefined) => void,
  transactions: FinanceTransaction[],
  categoryId: string | null,
  onRefused: (cause: unknown) => Promise<void>,
) {
  const changes = transactions
    .filter(({ expenseCategoryId }) => expenseCategoryId !== categoryId)
    .map(({ expenseCategoryId, id }) => ({
      from: expenseCategoryId,
      id,
      to: categoryId,
    }));
  setError(undefined);
  setData((current) => withCategories(current, changes));
  for (
    let start = 0;
    start < changes.length;
    start += financeLimits.bulkCategorize
  ) {
    const batch = changes.slice(start, start + financeLimits.bulkCategorize);
    try {
      await balebase().api.finance.setTransactionsCategory(
        batch.map(({ id }) => id),
        categoryId,
      );
    } catch (cause) {
      const unsaved = reversed(changes.slice(start));
      setData((current) => withCategories(current, unsaved));
      setError(errorMessage(cause, "Could not update finances."));
      if (refused(cause)) await onRefused(cause);
      return false;
    }
  }
  return true;
}

function reversed(changes: CategoryChange[]): CategoryChange[] {
  return changes.map(({ from, id, to }) => ({ from: to, id, to: from }));
}

function withCategories(
  data: FinanceData | undefined,
  changes: CategoryChange[],
): FinanceData | undefined {
  if (!data || !changes.length) return data;
  const byId = new Map(changes.map((change) => [change.id, change]));
  const moved = new Map(
    data.transactions
      .filter((transaction) => byId.has(transaction.id))
      .map((transaction) => [transaction.id, transaction]),
  );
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
    transactions: data.transactions.map((transaction) => {
      const change = byId.get(transaction.id);
      return change
        ? { ...transaction, expenseCategoryId: change.to }
        : transaction;
    }),
  };
}
