import { describe, expect, it } from "bun:test";
import {
  type FinanceSettingEvent,
  type FinanceSettingState,
  financeSettingTransition,
  initialFinanceSetting,
  shownFinanceSetting,
} from "./financeSettingState";

const saving = (
  request: number,
  value: boolean,
): FinanceSettingState<boolean> => ({
  request,
  status: "saving",
  value,
});

describe("Finance setting state", () => {
  it.each<
    [
      string,
      FinanceSettingState<boolean>,
      FinanceSettingEvent<boolean>,
      FinanceSettingState<boolean>,
    ]
  >([
    [
      "starts a save",
      initialFinanceSetting,
      { request: 1, type: "saveStarted", value: true },
      saving(1, true),
    ],
    [
      "starts again after a failure",
      { message: "x", status: "failed" },
      { request: 2, type: "saveStarted", value: false },
      saving(2, false),
    ],
    [
      "ignores a second start while saving",
      saving(1, true),
      { request: 2, type: "saveStarted", value: false },
      saving(1, true),
    ],
    [
      "finishes its own save",
      saving(1, true),
      { request: 1, type: "saveFinished" },
      initialFinanceSetting,
    ],
    [
      "fails its own save",
      saving(1, true),
      { message: "No", request: 1, type: "saveFailed" },
      { message: "No", status: "failed" },
    ],
    [
      "ignores another save's finish",
      saving(2, true),
      { request: 1, type: "saveFinished" },
      saving(2, true),
    ],
    [
      "ignores another save's failure",
      saving(2, true),
      { message: "No", request: 1, type: "saveFailed" },
      saving(2, true),
    ],
    [
      "ignores a finish when idle",
      initialFinanceSetting,
      { request: 1, type: "saveFinished" },
      initialFinanceSetting,
    ],
  ])("%s", (_name, state, event, next) => {
    expect(financeSettingTransition(state, event)).toEqual(next);
  });

  it("shows the value being saved, else the saved one", () => {
    expect(shownFinanceSetting(saving(1, true), false)).toBe(true);
    expect(shownFinanceSetting(initialFinanceSetting, false)).toBe(false);
    expect(shownFinanceSetting({ message: "x", status: "failed" }, true)).toBe(
      true,
    );
  });
});
