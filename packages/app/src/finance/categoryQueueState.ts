import { financeLimits } from "@balebase/validators/rules";

/**
 * Category changes on their way to the server (`categoryQueue.ts` sends them).
 *
 * | State     | Event       | Next                                          |
 * | --------- | ----------- | --------------------------------------------- |
 * | `idle`    | `chosen`    | `sending` the choices, if they change anything |
 * | `sending` | `chosen`    | `sending`, with the choices waiting            |
 * | `sending` | `saved`     | `sending` the next ones waiting, or `idle`     |
 * | `sending` | `failed`    | the same, with the request's choices in `failed` |
 * | `sending` | `refused`   | `idle` with nothing kept: access ended         |
 * | any       | `caughtUp`  | unchanged, without saves the shown data has    |
 * | any       | `dismissed` | unchanged, without `failed`                    |
 * | any       | `savedElsewhere` | unchanged, keeping only that save of the transaction |
 * | any       | `discarded` | `idle`, keeping only what saved                |
 * | any       | `cleared`   | `idle` with nothing kept                       |
 *
 * One request is out at a time, so a transaction's changes land in the order
 * they were chosen. Each request carries its own number, so an answer that
 * arrives after its changes were given up changes nothing.
 */
export type CategoryQueueState =
  | (Kept & { status: "idle" })
  | (Kept & {
      status: "sending";
      /** The choices `request` carries, all for one category. */
      batch: readonly CategoryChoice[];
      request: number;
      /** At most one choice per transaction: its latest. */
      waiting: readonly CategoryChoice[];
    });

interface Kept {
  failed: FailedChoices | undefined;
  /** Requests sent so far; the latest one's number. */
  requests: number;
  /** Saved choices, until the data shown was read after they were. */
  saved: ReadonlyMap<string, { request: number; to: string | null }>;
}

export interface CategoryChoice {
  /**
   * The category the server has once every earlier choice has saved. Unknown
   * (undefined) once one fails, as a request can fail after the server saved
   * it, and for a choice made while an older copy showed.
   */
  from: string | null | undefined;
  id: string;
  /** What lists call the transaction, to say which ones failed. */
  title: string;
  to: string | null;
}

/** Choices that did not save, to retry or dismiss. */
export interface FailedChoices {
  choices: readonly CategoryChoice[];
  error: string;
}

export type CategoryQueueEvent =
  | { type: "chosen"; choices: readonly CategoryChoice[] }
  | { type: "saved"; request: number }
  | { type: "failed"; request: number; error: string }
  | { type: "refused"; request: number }
  /**
   * Data read after request `through` was answered is on screen, with every
   * transaction there is in `ids`, unless the page shown reads none.
   */
  | { type: "caughtUp"; through: number; ids?: ReadonlySet<string> | undefined }
  | { type: "dismissed" }
  /** A transaction's own page saved its category, after any kept here. */
  | { type: "savedElsewhere"; id: string; to: string | null }
  | { type: "discarded" }
  | { type: "cleared" };

export const initialCategoryQueue: CategoryQueueState = {
  failed: undefined,
  requests: 0,
  saved: new Map(),
  status: "idle",
};

export function categoryQueueTransition(
  state: CategoryQueueState,
  event: CategoryQueueEvent,
): CategoryQueueState {
  switch (event.type) {
    case "chosen":
      return chosen(state, event.choices);
    case "saved": {
      if (!awaits(state, event.request)) return state;
      const saved = new Map(state.saved);
      for (const { id, to } of state.batch)
        saved.set(id, { request: event.request, to });
      return next({ ...state, saved }, state.waiting);
    }
    case "failed":
      return awaits(state, event.request) ? failed(state, event.error) : state;
    case "refused":
      return awaits(state, event.request) ? cleared(state) : state;
    case "caughtUp": {
      const saved = new Map(
        [...state.saved].filter(([, { request }]) => request > event.through),
      );
      // The server refuses a whole request over one deleted transaction, so
      // retrying would fail for the rest too.
      const gone = (state.failed?.choices ?? []).filter(
        ({ id }) => event.ids && !event.ids.has(id),
      );
      if (saved.size === state.saved.size && !gone.length) return state;
      const failed = withoutChoices(
        state.failed,
        new Set(gone.map(({ id }) => id)),
      );
      return { ...state, failed, saved };
    }
    case "dismissed":
      return state.failed ? { ...state, failed: undefined } : state;
    case "savedElsewhere": {
      // Numbered so that only data read from now on counts as having it.
      const request = answeredRequests(state) + 1;
      return {
        ...state,
        failed: withoutChoices(state.failed, new Set([event.id])),
        requests: request,
        saved: new Map(state.saved).set(event.id, { request, to: event.to }),
      };
    }
    case "discarded":
      return { ...cleared(state), saved: state.saved };
    case "cleared":
      return cleared(state);
    default:
      return unhandled(event);
  }
}

/** The category each transaction will have, where the data shown may differ. */
export function unsettledCategories(
  state: CategoryQueueState,
): ReadonlyMap<string, string | null> {
  const categories = new Map<string, string | null>();
  for (const [id, { to }] of state.saved) categories.set(id, to);
  if (state.status === "sending")
    for (const { id, to } of [...state.batch, ...state.waiting])
      categories.set(id, to);
  return categories;
}

/** The last request answered: what data read from now on includes. */
export function answeredRequests(state: CategoryQueueState) {
  return state.status === "sending" ? state.request - 1 : state.requests;
}

/** Whether changes are not saved yet, or could not be. */
export function hasUnsavedChanges(state: CategoryQueueState) {
  return state.status === "sending" || state.failed !== undefined;
}

/** Whether a transaction's change is being sent, or waits to be. */
export function isSaving(state: CategoryQueueState, id: string) {
  return (
    state.status === "sending" &&
    [...state.batch, ...state.waiting].some((choice) => choice.id === id)
  );
}

type Sending = Extract<CategoryQueueState, { status: "sending" }>;

function awaits(state: CategoryQueueState, request: number): state is Sending {
  return state.status === "sending" && state.request === request;
}

function cleared({ requests }: CategoryQueueState): CategoryQueueState {
  return { ...initialCategoryQueue, requests };
}

function withoutChoices(
  failed: FailedChoices | undefined,
  ids: ReadonlySet<string>,
): FailedChoices | undefined {
  const choices = failed?.choices.filter(({ id }) => !ids.has(id)) ?? [];
  return failed && choices.length ? { ...failed, choices } : undefined;
}

function chosen(
  state: CategoryQueueState,
  choices: readonly CategoryChoice[],
): CategoryQueueState {
  // Choosing again, or retrying, settles an earlier failure.
  const ids = new Set(choices.map(({ id }) => id));
  const kept = { ...state, failed: withoutChoices(state.failed, ids) };
  const waiting = new Map(
    state.status === "sending"
      ? state.waiting.map((choice) => [choice.id, choice])
      : [],
  );
  const replaced = new Map([
    ...(state.failed?.choices ?? []).map(
      (choice) => [choice.id, choice] as const,
    ),
    ...waiting,
  ]);
  for (const choice of choices) {
    const { from } = replaced.get(choice.id) ?? choice;
    // Back where the server has it: nothing to send.
    if (choice.to === from) waiting.delete(choice.id);
    else waiting.set(choice.id, { ...choice, from });
  }
  return kept.status === "sending"
    ? { ...kept, waiting: [...waiting.values()] }
    : next(kept, [...waiting.values()]);
}

function failed(state: Sending, error: string): CategoryQueueState {
  // From unknown, a choice is always sent, even one that undoes the failed
  // one: the server leaves rows already in a category alone.
  const unsure = (choice: CategoryChoice) => ({ ...choice, from: undefined });
  const sent = new Set(state.batch.map(({ id }) => id));
  const waiting = state.waiting.map((choice) =>
    sent.has(choice.id) ? unsure(choice) : choice,
  );
  const replaced = new Set(state.waiting.map(({ id }) => id));
  const choices = [
    ...(state.failed?.choices ?? []),
    ...state.batch.filter(({ id }) => !replaced.has(id)).map(unsure),
  ];
  return next(
    { ...state, failed: choices.length ? { choices, error } : undefined },
    waiting,
  );
}

/**
 * Sends the waiting choices for the first one's category together, up to a
 * request's worth; with none waiting, the queue is idle.
 */
function next(
  { failed, requests, saved }: Kept,
  waiting: readonly CategoryChoice[],
): CategoryQueueState {
  const [first] = waiting;
  if (!first) return { failed, requests, saved, status: "idle" };
  const batch = waiting
    .filter(({ to }) => to === first.to)
    .slice(0, financeLimits.bulkCategorize);
  const sent = new Set(batch);
  const request = requests + 1;
  return {
    batch,
    failed,
    request,
    requests: request,
    saved,
    status: "sending",
    waiting: waiting.filter((choice) => !sent.has(choice)),
  };
}

function unhandled(event: never): never {
  throw new Error(`Unhandled category queue event: ${JSON.stringify(event)}`);
}
