import {
  type CacheScope,
  clears,
  errorMessage,
  refused,
} from "@balebase/client-sdk";
import type { FinanceTransaction } from "@balebase/validators/finance";
import { useEffect, useMemo, useSyncExternalStore } from "react";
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
  hasUnsavedChanges,
  initialCategoryQueue,
  isSaving,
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
 * page that made them, so leaving Finance does not interrupt it. While
 * changes are unsaved, closing the tab warns, and signing out or switching
 * organization waits, then asks: the API saves to whichever organization the
 * session is in.
 */
export class CategoryQueue {
  readonly #leaveWaitMs: number;
  readonly #listeners = new Set<() => void>();
  #owner: QueueOwner | undefined;
  #reload: Promise<void> | undefined;
  #removeGuard: (() => void) | undefined;
  #state = initialCategoryQueue;
  #stopWarning: (() => void) | undefined;
  /** How many times changes were given up before they saved. */
  #timesDropped = 0;

  constructor(leaveWait = leaveWaitMs) {
    this.#leaveWaitMs = leaveWait;
  }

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

  /**
   * Gives transactions, as shown now, one category; null clears it. While
   * what shows may be out of date (`current` false), even rows that seem to
   * have the category are sent.
   */
  choose(
    transactions: FinanceTransaction[],
    categoryId: string | null,
    current = true,
  ) {
    this.#dispatch({
      choices: transactions.map((transaction) => ({
        from: current ? transaction.expenseCategoryId : undefined,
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

  /**
   * Data read once request `through` was answered is on screen; `ids` are all
   * its transactions, if it has them.
   */
  caughtUp(through: number, ids?: ReadonlySet<string>) {
    this.#dispatch({ ids, through, type: "caughtUp" });
  }

  /** A transaction's category was saved without the queue, and is newer. */
  savedElsewhere(id: string, to: string | null) {
    this.#dispatch({ id, to, type: "savedElsewhere" });
  }

  clear() {
    this.#dispatch({ type: "cleared" });
  }

  /**
   * Resolves once nothing (or not transaction `id`) is being saved: whether
   * every change did save, none failing or given up.
   */
  finished(id?: string) {
    const dropped = this.#timesDropped;
    const done = () =>
      id === undefined
        ? this.#state.status === "idle"
        : !isSaving(this.#state, id);
    const saved = () => !this.#state.failed && this.#timesDropped === dropped;
    return new Promise<boolean>((resolve) => {
      if (done()) return resolve(saved());
      const stop = this.subscribe(() => {
        if (!done()) return;
        stop();
        resolve(saved());
      });
    });
  }

  /** Waits for every change to save, for work that depends on them. */
  readonly allSaved = async () => {
    if (!(await this.finished()))
      throw new Error("Not done: some category changes were not saved.");
  };

  /** Applies `event`; returns whether it changed anything. */
  #dispatch(event: CategoryQueueEvent) {
    const before = this.#state;
    const state = categoryQueueTransition(before, event);
    if (state === before) return false;
    this.#state = state;
    if (givesUp(event)) this.#timesDropped++;
    for (const listener of [...this.#listeners]) listener();
    if (state.status === "sending") {
      if (state.requests !== before.requests) void this.#send(state);
    } else if (event.type === "saved" || event.type === "failed") {
      this.#startReload();
    }
    this.#holdPage();
    return true;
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
    if (!outcome) {
      this.#dispatch({ request, type: "saved" });
      return;
    }
    if (refused(outcome.cause)) {
      // One given up on already, as on switching organization, was refused
      // for another session: it says nothing about access here.
      if (this.#dispatch({ request, type: "refused" }))
        await this.#owner?.onRefused(outcome.cause);
      return;
    }
    this.#dispatch({
      error: errorMessage(outcome.cause, "Could not update finances."),
      request,
      type: "failed",
    });
  }

  #startReload() {
    const reload = this.#owner?.reload().finally(() => {
      // A later one may have started since.
      if (this.#reload === reload) {
        this.#reload = undefined;
        this.#holdPage();
      }
    });
    this.#reload = reload;
  }

  /**
   * Warns on closing the tab while changes are unsaved, and guards the
   * session until the reload after them too: answered in the next
   * organization, it would read as access to this one ending.
   */
  #holdPage() {
    const unsaved = hasUnsavedChanges(this.#state);
    if (unsaved) this.#stopWarning ??= warnBeforeClosing();
    else {
      this.#stopWarning?.();
      this.#stopWarning = undefined;
    }
    if (unsaved || this.#reload)
      this.#removeGuard ??= addWorkspaceGuard(() => this.#mayLeave());
    else {
      this.#removeGuard?.();
      this.#removeGuard = undefined;
    }
  }

  async #mayLeave() {
    await Promise.race([
      this.finished().then(() => this.#reload),
      new Promise((resolve) => setTimeout(resolve, this.#leaveWaitMs)),
    ]);
    if (!hasUnsavedChanges(this.#state)) return true;
    const leave = await confirmDiscardChanges(
      "Some category changes have not been saved.",
    );
    if (leave) this.#dispatch({ type: "discarded" });
    return leave;
  }
}

/** Whether an event ends the queue's work without saving what was left. */
function givesUp({ type }: CategoryQueueEvent) {
  return type === "cleared" || type === "discarded" || type === "refused";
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

/** Resolves once a transaction's category is not being changed in `scope`. */
export async function categorySaved(scope: CacheScope | undefined, id: string) {
  if (scope) await queues.get(queueKey(scope))?.finished(id);
}

/** Lets a category saved on a transaction's own page replace any kept here. */
export function categorySavedElsewhere(
  scope: CacheScope | undefined,
  id: string,
  to: string | null,
) {
  if (scope) queues.get(queueKey(scope))?.savedElsewhere(id, to);
}

/** The queue for `scope` and its state; the page's own without a scope. */
export function useCategoryQueue(givenScope: CacheScope | undefined) {
  const scope = useCacheScope(givenScope);
  const queue = useMemo(
    () => (scope ? categoryQueueFor(scope) : new CategoryQueue()),
    [scope],
  );
  // Nothing returns to a page's own queue, so what it held would go on
  // warning, and asking, with no way to retry or dismiss it.
  useEffect(() => (scope ? undefined : () => queue.clear()), [queue, scope]);
  const state = useSyncExternalStore(
    queue.subscribe,
    queue.getState,
    queue.getState,
  );
  return { queue, state };
}
