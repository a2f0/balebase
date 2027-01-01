import { errorMessage } from "@balebase/client-sdk";
import { Card, Field, Select, Toast } from "@balebase/ui/react";
import { type FinancePeriod, financePeriods } from "@balebase/validators/rules";
import { useEffect, useReducer, useRef } from "react";
import { balebase } from "../balebase";
import { financePeriodLabels, financePeriodOf } from "../finance/financePeriod";
import {
  financeSettingTransition,
  initialFinanceSetting,
  shownFinanceSetting,
} from "./financeSettingState";

/**
 * How Finance starts and categorizes. The sidebar's Finance can open on
 * uncategorized expenses rather than every transaction, its transactions
 * grouped by payee rather than as a list, and on a period: the current or
 * previous calendar year, or all time. They combine. Picking a payee's
 * category can apply it at once, or ask to confirm it. Each is saved to the
 * account, so it follows the person to every device.
 */
export function FinanceSettings({
  categorizesAtOnce,
  opensByPayee,
  opensPeriod,
  opensUncategorized,
  onSessionChanged,
}: {
  categorizesAtOnce: boolean;
  opensByPayee: boolean;
  opensPeriod: FinancePeriod;
  opensUncategorized: boolean;
  /** Reloads the session, which carries the saved choices. */
  onSessionChanged: () => Promise<unknown>;
}) {
  return (
    <Card
      description="Choose what opens when you select Finance in the sidebar, and how you categorize."
      title="Finance"
    >
      <div className="stack">
        <SettingSwitch
          label="Open Finance on uncategorized expenses"
          onSessionChanged={onSessionChanged}
          save={(value) =>
            balebase().api.accountSettings.updateFinanceStart(value)
          }
          saved={opensUncategorized}
        />
        <SettingSwitch
          label="Open Finance on transactions grouped by payee"
          onSessionChanged={onSessionChanged}
          save={(value) =>
            balebase().api.accountSettings.updateFinanceView(value)
          }
          saved={opensByPayee}
        />
        <PeriodSetting
          onSessionChanged={onSessionChanged}
          saved={opensPeriod}
        />
        <SettingSwitch
          label="Categorize a payee’s transactions without confirming"
          onSessionChanged={onSessionChanged}
          save={(value) =>
            balebase().api.accountSettings.updateFinanceCategorize(value)
          }
          saved={categorizesAtOnce}
        />
      </div>
    </Card>
  );
}

function SettingSwitch({
  label,
  onSessionChanged,
  save,
  saved,
}: {
  label: string;
  onSessionChanged: () => Promise<unknown>;
  save: (value: boolean) => Promise<unknown>;
  saved: boolean;
}) {
  const setting = useSettingSave(save, saved, onSessionChanged);
  return (
    <>
      <label className="check">
        <input
          aria-checked={setting.shown}
          checked={setting.shown}
          disabled={setting.saving}
          onChange={(event) => void setting.change(event.target.checked)}
          role="switch"
          type="checkbox"
        />
        {label}
      </label>
      {setting.failure && <Toast tone="danger">{setting.failure}</Toast>}
    </>
  );
}

/** The period Finance's transactions open on, chosen from a list. */
function PeriodSetting({
  onSessionChanged,
  saved,
}: {
  onSessionChanged: () => Promise<unknown>;
  saved: FinancePeriod;
}) {
  const setting = useSettingSave(
    (period: FinancePeriod) =>
      balebase().api.accountSettings.updateFinancePeriod(period),
    saved,
    onSessionChanged,
  );
  return (
    <>
      <Field label="Open Finance on transactions from">
        <Select
          disabled={setting.saving}
          onChange={(event) =>
            void setting.change(financePeriodOf(event.target.value))
          }
          value={setting.shown}
        >
          {financePeriods.map((period) => (
            <option key={period} value={period}>
              {financePeriodLabels[period]}
            </option>
          ))}
        </Select>
      </Field>
      {setting.failure && <Toast tone="danger">{setting.failure}</Toast>}
    </>
  );
}

/**
 * One account choice's save. It shows the saved choice, or the choice being
 * saved while it saves, through its own save machine (`financeSettingState.ts`),
 * so the choices save independently.
 */
function useSettingSave<Value>(
  save: (value: Value) => Promise<unknown>,
  saved: Value,
  onSessionChanged: () => Promise<unknown>,
) {
  const [state, dispatch] = useReducer(
    financeSettingTransition<Value>,
    initialFinanceSetting,
  );
  // A save outlived by this page (another account opened) must not reload
  // the session: that reload belongs to the account it started under.
  const active = useRef(true);
  const requests = useRef(0);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  async function change(value: Value) {
    const request = ++requests.current;
    dispatch({ request, type: "saveStarted", value });
    try {
      await save(value);
      if (!active.current) return;
      await onSessionChanged();
      dispatch({ request, type: "saveFinished" });
    } catch (cause) {
      const message = errorMessage(
        cause,
        "Could not save your Finance setting.",
      );
      if (active.current) dispatch({ message, request, type: "saveFailed" });
    }
  }
  return {
    change,
    failure: state.status === "failed" ? state.message : undefined,
    saving: state.status === "saving",
    shown: shownFinanceSetting(state, saved),
  };
}
