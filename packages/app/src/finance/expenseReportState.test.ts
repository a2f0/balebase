import { describe, expect, it } from "bun:test";
import type { ExpenseReport } from "@balebase/validators/finance";
import {
  type ExpenseReportEvent,
  type ExpenseReportState,
  expenseReportTransition,
  initialExpenseReport,
} from "./expenseReportState";

const report: ExpenseReport = { currencies: [], from: null, to: null };
const loading: ExpenseReportState = { status: "loading", request: 2 };
const loaded: ExpenseReportState = { status: "loaded", report };
const failed: ExpenseReportState = { status: "failed", error: "Unavailable." };

describe("expenseReportTransition", () => {
  it.each<[string, ExpenseReportState, ExpenseReportEvent, ExpenseReportState]>(
    [
      [
        "requests the first report",
        initialExpenseReport,
        { type: "requested", request: 2 },
        loading,
      ],
      [
        "drops the last period's totals for a new request",
        loaded,
        { type: "requested", request: 2 },
        loading,
      ],
      [
        "drops the last error for a new request",
        failed,
        { type: "requested", request: 2 },
        loading,
      ],
      [
        "shows the report requested",
        loading,
        { type: "received", request: 2, report },
        loaded,
      ],
      [
        "ignores an earlier request's report",
        loading,
        { type: "received", request: 1, report },
        loading,
      ],
      [
        "shows why the request failed",
        loading,
        { type: "failed", request: 2, error: "Unavailable." },
        failed,
      ],
      [
        "ignores an earlier request's failure",
        loading,
        { type: "failed", request: 1, error: "Unavailable." },
        loading,
      ],
      [
        "shows no totals for dates out of order",
        loaded,
        { type: "invalidDates" },
        { status: "invalid" },
      ],
      [
        "ignores a report that arrives once the dates are out of order",
        { status: "invalid" },
        { type: "received", request: 2, report },
        { status: "invalid" },
      ],
      [
        "waits for a save rather than show totals without it",
        loaded,
        { type: "saveStarted" },
        { status: "waiting" },
      ],
      [
        "ignores a report from before a save",
        { status: "waiting" },
        { type: "received", request: 2, report },
        { status: "waiting" },
      ],
    ],
  )("%s", (_name, state, event, next) => {
    expect(expenseReportTransition(state, event)).toEqual(next);
  });
});
