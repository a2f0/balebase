import { Button, Field, Select } from "@balebase/ui/react";
import type { ExpenseCategory } from "@balebase/validators/finance";
import {
  type FinanceRuleMatchType,
  financeLimits,
} from "@balebase/validators/rules";
import { type KeyboardEvent, useEffect, useRef } from "react";
import { countLabel } from "../shared/labels";
import type { PayeeGroup } from "./payeeGroups";
import { RuleMatchTypeField } from "./RuleMatchTypeField";

/**
 * An open payee form and what it holds. It lives with the payee list, not
 * the row: a category change that fails to save, or a reload, can take the
 * row out of the filters' list and bring it back with the form as it was.
 */
export interface PayeeForm {
  action: "categorize" | "rule";
  applyToExisting: boolean;
  /** A category's ID, `uncategorizedValue` (categorize only), or "". */
  categoryId: string;
  matchType: FinanceRuleMatchType;
  payeeName: string;
}

/** The select's value for clearing the category. */
export const uncategorizedValue = "uncategorized";

/**
 * Whether a key can change a closed list, stepping through it, rather than
 * open it. Up and Down step, but open it on Apple devices or with Alt.
 */
function stepsThrough({ altKey, key }: KeyboardEvent) {
  if (key === "ArrowDown" || key === "ArrowUp")
    return !altKey && !navigator.userAgent.includes("Mac");
  // Firefox steps with these on a Mac too; a letter does everywhere.
  return /^(Arrow|End|Home|Page)/.test(key) || /^\S$/u.test(key);
}

/**
 * A payee row's form, in place of the row: gives the payee's matching
 * transactions one category, as soon as it is picked unless the person asked
 * to confirm it, or creates a rule for the payee.
 */
export function PayeeActionForm({
  busy,
  categories,
  categorizesAtOnce,
  form,
  onCancel,
  onChange,
  onSubmit,
  payee,
}: {
  busy: boolean;
  categories: ExpenseCategory[];
  categorizesAtOnce: boolean;
  form: PayeeForm;
  onCancel: () => void;
  onChange: (form: PayeeForm) => void;
  onSubmit: (form: PayeeForm) => void;
  payee: PayeeGroup;
}) {
  const select = useRef<HTMLSelectElement>(null);
  // The menu that opened the form is gone; move focus to its field once it
  // can take it. A failed save can bring the form back while Finance is
  // still busy, so this waits for that too, unless focus went elsewhere. A
  // page shown again with the form open stays at the place it was left.
  const settled = useRef(false);
  useEffect(() => {
    const settling = !busy && !settled.current;
    settled.current = !busy;
    const active = document.activeElement;
    if (!settling || (active && active !== document.body)) return;
    select.current?.focus();
  }, [busy]);
  const rule = form.action === "rule";
  const atOnce = categorizesAtOnce && !rule;
  // A key can change a closed list: a step on the way to a category, not yet
  // a pick of it. From then on, only a click picks without confirming.
  const stepping = useRef(false);
  function pick(categoryId: string) {
    const picked = { ...form, categoryId };
    if (atOnce && categoryId && !stepping.current) onSubmit(picked);
    else onChange(picked);
  }
  return (
    <li className="row">
      <form
        aria-label={
          rule ? `Create a rule for ${payee.name}` : `Categorize ${payee.name}`
        }
        className="financePayeeAction"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit(form);
        }}
      >
        {rule && (
          <>
            <Field label="Payee name">
              <input
                className="input inputSm"
                disabled={busy}
                maxLength={financeLimits.payeeName}
                onChange={(event) =>
                  onChange({ ...form, payeeName: event.target.value })
                }
                required
                value={form.payeeName}
              />
            </Field>
            <RuleMatchTypeField
              busy={busy}
              onChange={(matchType) => onChange({ ...form, matchType })}
              value={form.matchType}
            />
          </>
        )}
        <Field
          label={
            rule
              ? "Category for matching transactions"
              : `Category for ${countLabel(payee.count, "transaction")} from “${payee.name}”`
          }
        >
          <Select
            disabled={busy}
            onChange={(event) => pick(event.target.value)}
            onKeyDown={(event) => {
              if (stepsThrough(event)) stepping.current = true;
            }}
            onPointerDown={() => {
              stepping.current = false;
            }}
            ref={select}
            required
            value={form.categoryId}
          >
            <option value="">Choose a category</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
            {!rule && <option value={uncategorizedValue}>Uncategorized</option>}
          </Select>
        </Field>
        {rule && (
          <label className="check">
            <input
              checked={form.applyToExisting}
              disabled={busy}
              onChange={(event) =>
                onChange({ ...form, applyToExisting: event.target.checked })
              }
              type="checkbox"
            />
            Also categorize existing uncategorized matching transactions
          </label>
        )}
        <div className="rowActions">
          <Button disabled={busy} onClick={onCancel} size="sm" variant="ghost">
            Cancel
          </Button>
          {/* A category stepped to, or picked before confirming was turned
              off, still needs its button: picking it again changes nothing. */}
          {(!atOnce || form.categoryId) && (
            <Button
              busy={busy}
              disabled={!form.categoryId || (rule && !form.payeeName)}
              size="sm"
              type="submit"
              variant="primary"
            >
              {rule ? "Create rule" : "Categorize"}
            </Button>
          )}
        </div>
      </form>
    </li>
  );
}
