import type { ExpenseReport } from "@balebase/validators/finance";

/**
 * The state of Reports' totals for one period (`FinanceReports.tsx`).
 *
 * | State     | Event          | Next                                      |
 * | --------- | -------------- | ----------------------------------------- |
 * | any       | `invalidDates` | `invalid`: nothing to total               |
 * | any       | `saveStarted`  | `waiting`: totals would miss the save     |
 * | any       | `requested`    | `loading`, without the last period's totals |
 * | `loading` | `received`     | `loaded` with the report                  |
 * | `loading` | `failed`       | `failed` with the error                   |
 *
 * Each request carries its own tag, so a report or failure for an earlier
 * period (or from before a save) changes nothing when it arrives.
 */
export type ExpenseReportState =
  | { status: "invalid" }
  | { status: "waiting" }
  | { status: "loading"; request: number }
  | { status: "loaded"; report: ExpenseReport }
  | { status: "failed"; error: string };

export type ExpenseReportEvent =
  | { type: "invalidDates" }
  | { type: "saveStarted" }
  | { type: "requested"; request: number }
  | { type: "received"; request: number; report: ExpenseReport }
  | { type: "failed"; request: number; error: string };

export const initialExpenseReport: ExpenseReportState = { status: "waiting" };

export function expenseReportTransition(
  state: ExpenseReportState,
  event: ExpenseReportEvent,
): ExpenseReportState {
  switch (event.type) {
    case "invalidDates":
      return { status: "invalid" };
    case "saveStarted":
      return { status: "waiting" };
    case "requested":
      return { status: "loading", request: event.request };
    case "received":
      return state.status === "loading" && state.request === event.request
        ? { status: "loaded", report: event.report }
        : state;
    case "failed":
      return state.status === "loading" && state.request === event.request
        ? { status: "failed", error: event.error }
        : state;
    default:
      return unhandled(event);
  }
}

function unhandled(event: never): never {
  throw new Error(`Unhandled expense report event: ${JSON.stringify(event)}`);
}
