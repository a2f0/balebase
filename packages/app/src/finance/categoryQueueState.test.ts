import { describe, expect, it } from "bun:test";
import { financeLimits } from "@balebase/validators/rules";
import {
  answeredRequests,
  type CategoryChoice,
  type CategoryQueueEvent,
  type CategoryQueueState,
  categoryQueueTransition,
  hasUnsavedChanges,
  initialCategoryQueue,
  isSaving,
  unsettledCategories,
} from "./categoryQueueState";

function choice(
  id: string,
  to: string | null,
  from: string | null = null,
): CategoryChoice {
  return { from, id, title: id, to };
}

/** One whose transaction may or may not have an earlier, failed choice. */
function unsure(id: string, to: string | null): CategoryChoice {
  return { ...choice(id, to), from: undefined };
}

const coffee = choice("coffee", "meals");
const lunch = choice("lunch", "meals");
const taxi = choice("taxi", "travel");

function idle(overrides: Partial<CategoryQueueState> = {}) {
  return {
    failed: undefined,
    requests: 1,
    saved: new Map(),
    ...overrides,
    status: "idle",
  } as CategoryQueueState;
}

/** Request 1 is out with Coffee's change. */
function sending(
  waiting: CategoryChoice[] = [],
  overrides: Partial<CategoryQueueState> = {},
) {
  return {
    batch: [coffee],
    failed: undefined,
    request: 1,
    requests: 1,
    saved: new Map(),
    ...overrides,
    status: "sending",
    waiting,
  } as CategoryQueueState;
}

const savedCoffee = new Map([["coffee", { request: 1, to: "meals" }]]);
const failedCoffee = {
  choices: [unsure("coffee", "meals")],
  error: "Unavailable.",
};

describe("categoryQueueTransition", () => {
  it.each<[string, CategoryQueueState, CategoryQueueEvent, CategoryQueueState]>(
    [
      [
        "sends the first choice at once",
        initialCategoryQueue,
        { type: "chosen", choices: [coffee] },
        sending(),
      ],
      [
        "has nothing to send for a category already set",
        initialCategoryQueue,
        { type: "chosen", choices: [choice("coffee", null)] },
        idle({ requests: 0 }),
      ],
      [
        "holds later choices while a request is out",
        sending([lunch]),
        { type: "chosen", choices: [taxi] },
        sending([lunch, taxi]),
      ],
      [
        "keeps only a transaction's latest waiting choice",
        sending([lunch]),
        { type: "chosen", choices: [choice("lunch", "travel", "meals")] },
        sending([choice("lunch", "travel")]),
      ],
      [
        "drops a waiting choice put back as the server has it",
        sending([lunch, taxi]),
        { type: "chosen", choices: [choice("lunch", null, "meals")] },
        sending([taxi]),
      ],
      [
        "queues another choice for the transaction being sent",
        sending(),
        { type: "chosen", choices: [choice("coffee", null, "meals")] },
        sending([choice("coffee", null, "meals")]),
      ],
      [
        "is idle once the last request saves",
        sending(),
        { type: "saved", request: 1 },
        idle({ saved: savedCoffee }),
      ],
      [
        "sends what waits for one category together",
        sending([lunch, taxi, choice("dinner", "meals")]),
        { type: "saved", request: 1 },
        {
          batch: [lunch, choice("dinner", "meals")],
          failed: undefined,
          request: 2,
          requests: 2,
          saved: savedCoffee,
          status: "sending",
          waiting: [taxi],
        },
      ],
      [
        "ignores an answer to another request",
        sending([lunch]),
        { type: "saved", request: 7 },
        sending([lunch]),
      ],
      [
        "ignores a failure after the queue was cleared",
        idle(),
        { type: "failed", request: 1, error: "Unavailable." },
        idle(),
      ],
      [
        "keeps a failed request's choices and sends the rest",
        sending([taxi]),
        { type: "failed", request: 1, error: "Unavailable." },
        {
          batch: [taxi],
          failed: failedCoffee,
          request: 2,
          requests: 2,
          saved: new Map(),
          status: "sending",
          waiting: [],
        },
      ],
      [
        "adds to earlier failures",
        sending([], { failed: { choices: [lunch], error: "Earlier." } }),
        { type: "failed", request: 1, error: "Unavailable." },
        idle({
          failed: {
            choices: [lunch, unsure("coffee", "meals")],
            error: "Unavailable.",
          },
        }),
      ],
      [
        "sends a later choice once its earlier one failed",
        sending([choice("coffee", "travel", "meals")]),
        { type: "failed", request: 1, error: "Unavailable." },
        {
          batch: [unsure("coffee", "travel")],
          failed: undefined,
          request: 2,
          requests: 2,
          saved: new Map(),
          status: "sending",
          waiting: [],
        },
      ],
      [
        "still sends an undo when the change undone failed, maybe after saving",
        sending([choice("coffee", null, "meals")]),
        { type: "failed", request: 1, error: "Timed out." },
        {
          batch: [unsure("coffee", null)],
          failed: undefined,
          request: 2,
          requests: 2,
          saved: new Map(),
          status: "sending",
          waiting: [],
        },
      ],
      [
        "keeps nothing once access is refused",
        sending([taxi], { failed: failedCoffee, saved: savedCoffee }),
        { type: "refused", request: 1 },
        idle(),
      ],
      [
        "ignores a refusal of a request given up on",
        sending([taxi], {
          request: 2,
          requests: 2,
        } as Partial<CategoryQueueState>),
        { type: "refused", request: 1 },
        sending([taxi], {
          request: 2,
          requests: 2,
        } as Partial<CategoryQueueState>),
      ],
      [
        "settles a failure by choosing again",
        idle({ failed: { choices: [coffee, lunch], error: "Unavailable." } }),
        { type: "chosen", choices: [coffee] },
        sending([], {
          failed: { choices: [lunch], error: "Unavailable." },
          request: 2,
          requests: 2,
        } as Partial<CategoryQueueState>),
      ],
      [
        "retries a failed undo, as the change undone may have saved",
        idle({
          failed: { choices: [unsure("coffee", null)], error: "Timed out." },
        }),
        { type: "chosen", choices: [unsure("coffee", null)] },
        {
          batch: [unsure("coffee", null)],
          failed: undefined,
          request: 2,
          requests: 2,
          saved: new Map(),
          status: "sending",
          waiting: [],
        },
      ],
      [
        "sends a choice of what is shown where a failed one may have saved",
        idle({ failed: failedCoffee }),
        { type: "chosen", choices: [choice("coffee", null)] },
        {
          batch: [unsure("coffee", null)],
          failed: undefined,
          request: 2,
          requests: 2,
          saved: new Map(),
          status: "sending",
          waiting: [],
        },
      ],
      [
        "lets a category saved elsewhere replace what it kept",
        idle({
          failed: { choices: [coffee, lunch], error: "Unavailable." },
          saved: savedCoffee,
        }),
        { type: "savedElsewhere", id: "coffee", to: "travel" },
        idle({
          failed: { choices: [lunch], error: "Unavailable." },
          requests: 2,
          saved: new Map([["coffee", { request: 2, to: "travel" }]]),
        }),
      ],
      [
        "keeps one saved elsewhere until data is read after this request",
        sending(),
        { type: "savedElsewhere", id: "taxi", to: "travel" },
        sending([], {
          saved: new Map([["taxi", { request: 1, to: "travel" }]]),
        }),
      ],
      [
        "lets go of saves the data shown has",
        idle({
          saved: new Map([...savedCoffee, ["taxi", { request: 2, to: "x" }]]),
        }),
        { type: "caughtUp", through: 1 },
        idle({ saved: new Map([["taxi", { request: 2, to: "x" }]]) }),
      ],
      [
        "drops failures of transactions that are gone, to retry the rest",
        idle({ failed: { choices: [coffee, lunch], error: "Not found." } }),
        { type: "caughtUp", through: 1, ids: new Set(["lunch", "taxi"]) },
        idle({ failed: { choices: [lunch], error: "Not found." } }),
      ],
      [
        "keeps failures when the data shown lists no transactions",
        idle({ failed: failedCoffee }),
        { type: "caughtUp", through: 1 },
        idle({ failed: failedCoffee }),
      ],
      [
        "dismisses failures",
        idle({ failed: failedCoffee }),
        { type: "dismissed" },
        idle(),
      ],
      [
        "keeps what saved when the rest is discarded",
        sending([taxi], { failed: failedCoffee, saved: savedCoffee }),
        { type: "discarded" },
        idle({ saved: savedCoffee }),
      ],
      [
        "clears everything but the request count",
        sending([taxi], { failed: failedCoffee, saved: savedCoffee }),
        { type: "cleared" },
        idle(),
      ],
    ],
  )("%s", (_name, state, event, expected) => {
    expect(categoryQueueTransition(state, event)).toEqual(expected);
  });

  it("sends no more than a request's worth together", () => {
    const many = Array.from(
      { length: financeLimits.bulkCategorize + 1 },
      (_, n) => choice(`row-${n}`, "meals"),
    );
    const state = categoryQueueTransition(initialCategoryQueue, {
      choices: many,
      type: "chosen",
    });
    if (state.status !== "sending") throw new Error("Nothing was sent");
    expect(state.batch).toHaveLength(financeLimits.bulkCategorize);
    expect(state.waiting).toEqual(many.slice(-1));
  });
});

it("shows each transaction's latest choice", () => {
  const state = sending([choice("coffee", null, "meals"), taxi], {
    saved: new Map([["lunch", { request: 0, to: "meals" }]]),
  });
  expect([...unsettledCategories(state)]).toEqual([
    ["lunch", "meals"],
    ["coffee", null],
    ["taxi", "travel"],
  ]);
});

it("knows which changes are unsaved, and whose are being saved", () => {
  expect(hasUnsavedChanges(idle())).toBe(false);
  expect(hasUnsavedChanges(idle({ failed: failedCoffee }))).toBe(true);
  expect(hasUnsavedChanges(sending())).toBe(true);
  expect(isSaving(sending([taxi]), "coffee")).toBe(true);
  expect(isSaving(sending([taxi]), "taxi")).toBe(true);
  expect(isSaving(sending([taxi]), "lunch")).toBe(false);
  expect(isSaving(idle({ failed: failedCoffee }), "coffee")).toBe(false);
});

it("counts a request as answered only once it is", () => {
  expect(answeredRequests(sending())).toBe(0);
  expect(answeredRequests(idle())).toBe(1);
});
