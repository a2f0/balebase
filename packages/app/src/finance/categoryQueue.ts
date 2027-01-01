import {
  type CacheScope,
  clears,
  errorMessage,
  refused,
} from "@balebase/client-sdk";
import type { FinanceTransaction } from "@balebase/validators/finance";
import { useMemo, useSyncExternalStore } from "react";
import { balebase } from "../balebase";
import { addWorkspaceGuard } from "../workspace/navigationGuard";
import {
  confirmDiscardChanges,
  warnBeforeClosing,
} from "../workspace/unsavedChanges";
import {
  type CategoryQueueEvent,
  type CategoryQueueState,
  categoryQueueTransition,
  initialCategoryQueue,
} from "./categoryQueueState";
import { transactionTitle } from "./payeeGroups";
import { useCacheScope } from "./useCacheScope";

/** How long signing out or switching organization waits for saves to finish. */
const leaveWaitMs = 5_000;

/** The Finance page that reads the queue, or the last one that did. */
interface QueueOwner {
  /** Access ended: nothing shown or saved on the device stays. */
  onRefused: (cause: unknown) => Promise<void>;
  /** Reads Finance again, so what it shows and saves has the changes. */
  reload: () => Promise<void>;
}

/**
 * Saves category changes in the background, one request at a time, in the
 * order chosen; `categoryQueueState.ts` has the transitions. It outlives the
 * page that made them, so leaving Finance does not interrupt it. Until it is
 * empty, closing the tab warns, and signing out or switching organization
 * waits: the API saves to whichever organization the session is in.
 */
export class CategoryQueue {
  readonly #listeners = new Set<() => void>();
  #owner: QueueOwner | undefined;
  #release: (() => void) | undefined;
  #state = initialCategoryQueue;

  readonly getState = (): CategoryQueueState => this.#state;

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  connect(owner: QueueOwner) {
    this.#owner = owner;
  }

  /** Gives transactions, as shown now, one category; null clears it. */
  choose(transactions: FinanceTransaction[], categoryId: string | null) {
    this.#dispatch({
      choices: transactions.map((transaction) => ({
        from: transaction.expenseCategoryId,
        id: transaction.id,
        title: transactionTitle(transaction),
        to: categoryId,
      })),
      type: "chosen",
    });
  }

  retry() {
    const choices = this.#state.failed?.choices ?? [];
    this.#dispatch({ choices, type: "chosen" });
  }

  dismiss() {
    this.#dispatch({ type: "dismissed" });
  }

  /** Data read once request `through` was answered is on screen. */
  caughtUp(through: number) {
    this.#dispatch({ through, type: "caughtUp" });
  }

  clear() {
    this.#dispatch({ type: "cleared" });
  }

  /** Resolves once nothing is being sent or waiting. */
  finished() {
    return new Promise<void>((resolve) => {
      if (this.#state.status === "idle") return resolve();
      const stop = this.subscribe(() => {
        if (this.#state.status !== "idle") return;
        stop();
        resolve();
      });
    });
  }

  #dispatch(event: CategoryQueueEvent) {
    const before = this.#state;
    const state = categoryQueueTransition(before, event);
    if (state === before) return;
    this.#state = state;
    if (state.status === "sending") this.#release ??= this.#hold();
    else {
      this.#release?.();
      this.#release = undefined;
    }
    for (const listener of [...this.#listeners]) listener();
    if (state.status === "sending") {
      if (state.requests !== before.requests) void this.#send(state);
    } else if (before.status === "sending" && event.type !== "cleared") {
      void this.#owner?.reload();
    }
  }

  async #send({
    batch,
    request,
  }: Extract<CategoryQueueState, { status: "sending" }>) {
    const outcome = await balebase()
      .api.finance.setTransactionsCategory(
        batch.map(({ id }) => id),
        batch[0]?.to ?? null,
      )
      .then(
        () => undefined,
        (cause: unknown) => ({ cause }),
      );
    if (!outcome) return this.#dispatch({ request, type: "saved" });
    if (refused(outcome.cause)) {
      this.clear();
      await this.#owner?.onRefused(outcome.cause);
      return;
    }
    this.#dispatch({
      error: errorMessage(outcome.cause, "Could not update finances."),
      request,
      type: "failed",
    });
  }

  #hold() {
    const stopWarning = warnBeforeClosing();
    const removeGuard = addWorkspaceGuard(() => this.#mayLeave());
    return () => {
      stopWarning();
      removeGuard();
    };
  }

  async #mayLeave() {
    await Promise.race([
      this.finished(),
      new Promise((resolve) => setTimeout(resolve, leaveWaitMs)),
    ]);
    if (this.#state.status === "idle") return true;
    const leave = await confirmDiscardChanges(
      "Some category changes have not been saved yet.",
    );
    if (leave) this.clear();
    return leave;
  }
}

/** One queue per person and organization, for as long as the app is open. */
const queues = new Map<string, CategoryQueue>();

function queueKey({ organizationId, userId }: CacheScope) {
  return JSON.stringify([userId, organizationId]);
}

function categoryQueueFor(scope: CacheScope) {
  const key = queueKey(scope);
  const existing = queues.get(key);
  if (existing) return existing;
  const queue = new CategoryQueue();
  queues.set(key, queue);
  // Access ended or the person signed out, in any tab.
  balebase().financeCache.onCleared((cleared) => {
    if (clears(cleared, scope)) queue.clear();
  });
  return queue;
}

/** Resolves once `scope`'s category changes have been sent and answered. */
export async function categoryChangesSent(scope: CacheScope | undefined) {
  if (scope) await queues.get(queueKey(scope))?.finished();
}

/** The queue for `scope` and its state; the page's own without a scope. */
export function useCategoryQueue(givenScope: CacheScope | undefined) {
  const scope = useCacheScope(givenScope);
  const queue = useMemo(
    () => (scope ? categoryQueueFor(scope) : new CategoryQueue()),
    [scope],
  );
  const state = useSyncExternalStore(
    queue.subscribe,
    queue.getState,
    queue.getState,
  );
  return { queue, state };
}
