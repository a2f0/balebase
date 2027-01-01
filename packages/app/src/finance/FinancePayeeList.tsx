import { Badge, Card, cx } from "@balebase/ui/react";
import type {
  ExpenseCategory,
  FinanceTransaction,
} from "@balebase/validators/finance";
import { financeLimits } from "@balebase/validators/rules";
import { useEffect, useRef, useState } from "react";
import { ListRow, type ListRowItem } from "../shared/ListRow";
import { countLabel, formatCalendarDate } from "../shared/labels";
import type { TransactionView } from "./financeAddress";
import { formatMoney } from "./financeFormat";
import type { Categorize } from "./financeOverviewHandlers";
import type { CreateRule } from "./financeRuleAction";
import {
  PayeeActionForm,
  type PayeeForm,
  uncategorizedValue,
} from "./PayeeActionForm";
import { type PayeeGroup, transactionTitle } from "./payeeGroups";

interface PayeeListActions {
  busy: boolean;
  categories: ExpenseCategory[];
  /** Whether picking a payee's category applies it, with no confirmation. */
  categorizesAtOnce: boolean;
  /** Every transaction the filters match; a payee's are those under its name. */
  matching: FinanceTransaction[];
  onCategorize: Categorize;
  /**
   * Creates a payee's rule as Finance's action (its busy state, messages,
   * and reload outlive this view); resolves whether it saved.
   */
  onCreateRule: CreateRule;
  onNavigate: (path: string) => void;
  /** The address of a payee's transactions. */
  payeePath: (name: string) => string;
}

/**
 * One row per payee, linked to its transactions. Its menu, from the
 * menu button or a right-click, opens a form in the row to give all of the
 * payee's matching transactions a category or to create a rule for it.
 */
export function FinancePayeeList({
  busy,
  categories,
  categorizesAtOnce,
  matching,
  onCategorize,
  onCreateRule,
  onNavigate,
  payeePath,
  payees,
}: PayeeListActions & { payees: PayeeGroup[] }) {
  const [forms, setForms] = useState<ReadonlyMap<string, PayeeForm>>(new Map());
  const setForm = (payee: string, form: PayeeForm | undefined) =>
    setForms((all) => {
      const next = new Map(all);
      if (form) next.set(payee, form);
      else next.delete(payee);
      return next;
    });
  // Categorizing closes the form at once and saves in the background. A rule
  // closes its form once it saves, unless the form changed since.
  async function submit(payee: string, form: PayeeForm) {
    if (form.action === "categorize") {
      setForm(payee, undefined);
      onCategorize(
        matching.filter((row) => transactionTitle(row) === payee),
        form.categoryId === uncategorizedValue ? null : form.categoryId,
      );
      return;
    }
    const saved = await onCreateRule({
      applyToExisting: form.applyToExisting,
      categoryId: form.categoryId,
      matchType: form.matchType,
      payeeName: form.payeeName,
    });
    if (!saved) return;
    setForms((all) => {
      if (all.get(payee) !== form) return all;
      const next = new Map(all);
      next.delete(payee);
      return next;
    });
  }
  return (
    <>
      {payees.length > 0 && (
        <Card className="financeListCard" flush>
          <ul aria-label="Payees" className="rowList financePayees">
            {payees.map((payee) => (
              <PayeeRow
                busy={busy}
                categories={categories}
                categorizesAtOnce={categorizesAtOnce}
                form={forms.get(payee.name)}
                key={payee.name}
                onForm={(form) => setForm(payee.name, form)}
                onNavigate={onNavigate}
                onSubmit={(form) => void submit(payee.name, form)}
                path={payeePath(payee.name)}
                payee={payee}
              />
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

function PayeeRow({
  busy,
  categories,
  categorizesAtOnce,
  form,
  onForm,
  onNavigate,
  onSubmit,
  path,
  payee,
}: {
  busy: boolean;
  categories: ExpenseCategory[];
  categorizesAtOnce: boolean;
  form: PayeeForm | undefined;
  onForm: (form: PayeeForm | undefined) => void;
  onNavigate: (path: string) => void;
  onSubmit: (form: PayeeForm) => void;
  path: string;
  payee: PayeeGroup;
}) {
  // Closing the form removes the focused field: focus returns to the row's
  // menu button, which opened it.
  const actions = useRef<HTMLDivElement>(null);
  const hadForm = useRef(false);
  const open = Boolean(form);
  useEffect(() => {
    if (open) {
      hadForm.current = true;
      return;
    }
    if (!hadForm.current) return;
    hadForm.current = false;
    // Only when focus went with the form, not if it moved on meanwhile.
    const active = document.activeElement;
    if (active && active !== document.body) return;
    actions.current?.querySelector("button")?.focus();
  }, [open]);
  if (form) {
    return (
      <PayeeActionForm
        busy={busy}
        categories={categories}
        categorizesAtOnce={categorizesAtOnce}
        form={form}
        onCancel={() => onForm(undefined)}
        onChange={onForm}
        onSubmit={onSubmit}
        payee={payee}
      />
    );
  }
  const start = (action: PayeeForm["action"]) =>
    onForm({
      action,
      applyToExisting: true,
      categoryId: "",
      matchType: "exact",
      payeeName: payee.name,
    });
  // Both actions give a category, so they wait for one to exist.
  const items: ListRowItem[] = categories.length
    ? [
        {
          disabled: busy,
          icon: "list",
          id: "categorize",
          label: `Categorize ${countLabel(payee.count, "transaction")}…`,
          onSelect: () => start("categorize"),
        },
        // Start with the displayed name, within the API's length limit.
        ruleNameFits(payee.name)
          ? {
              disabled: busy,
              icon: "layers",
              id: "create-rule",
              label: "Create rule…",
              onSelect: () => start("rule"),
            }
          : {
              disabled: true,
              icon: "layers",
              id: "create-rule",
              label: `Create rule… (names over ${financeLimits.payeeName} characters cannot have one)`,
              onSelect: () => undefined,
            },
      ]
    : [];
  return (
    <ListRow
      actionsRef={actions}
      className="financePayee"
      items={items}
      meta={`${countLabel(payee.count, "transaction")} · Latest ${formatCalendarDate(payee.latestDate)}`}
      open={{ href: path, onNavigate }}
      title={payee.name}
      wrap
    >
      {payee.pending > 0 && (
        <Badge tone="warning">{payee.pending} pending</Badge>
      )}
      <span
        className={cx(
          "financeAmount",
          payee.total !== null && payee.total > 0 && "financeAmountCredit",
        )}
      >
        {payee.total === null
          ? "Several currencies"
          : formatMoney(payee.total, payee.currencyCode)}
      </span>
    </ListRow>
  );
}

/** Whether a categorization rule can name `name` (the API's limit). */
export function ruleNameFits(name: string) {
  return name.length <= financeLimits.payeeName;
}

/** Switches the Transactions section between rows and payee totals. */
export function TransactionViewSwitch({
  onChange,
  view,
}: {
  onChange: (view: TransactionView) => void;
  view: TransactionView;
}) {
  return (
    <fieldset className="segmented">
      <legend className="srOnly">Transaction view</legend>
      {(
        [
          ["list", "Transactions"],
          ["payees", "By payee"],
        ] as const
      ).map(([value, label]) => (
        <button
          aria-pressed={view === value}
          key={value}
          onClick={() => onChange(value)}
          type="button"
        >
          {label}
        </button>
      ))}
    </fieldset>
  );
}
