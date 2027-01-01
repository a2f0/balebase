import {
  Badge,
  Button,
  ContextMenu,
  cx,
  Field,
  Icon,
  MenuButton,
  Select,
} from "@balebase/ui/react";
import type {
  ExpenseCategory,
  FinanceTransaction,
  FinanceTransactionAnnotation,
} from "@balebase/validators/finance";
import type { LinkedEmail } from "@balebase/validators/inbox";
import { financeLimits } from "@balebase/validators/rules";
import {
  type ComponentProps,
  type FormEvent,
  type ReactNode,
  useState,
} from "react";
import { AppLink } from "../shared/AppLink";
import { formatCalendarDate, formatLabel } from "../shared/labels";
import {
  financeTransactionPath,
  inboxEmailPath,
  transactionIssuePath,
} from "../workspace/workspacePaths";
import { ruleNameFits } from "./FinancePayeeList";
import { TransactionSelectCheckbox } from "./FinanceTransactionSelection";
import { formatMoney } from "./financeFormat";
import type { Categorize } from "./financeOverviewHandlers";
import { transactionTitle } from "./payeeGroups";

export interface AnnotationHandlers {
  busy: boolean;
  categories: ExpenseCategory[];
  onNavigate: (pathname: string) => void;
  onAnnotate: (
    transaction: FinanceTransaction,
    input: FinanceTransactionAnnotation,
  ) => Promise<void>;
  onCategorize: Categorize;
  onSelectAnnotation: (transactionId: string) => void;
  /** Newer data is loading: a note waits for it, so it replaces none unseen. */
  refreshing?: boolean | undefined;
  /** The address of a payee's transactions; absent outside a list. */
  payeePath?: ((name: string) => string) | undefined;
  /** The payee whose transactions are listed, whose rows need no way there. */
  payeeShown?: string | null | undefined;
  /** The address to add a payee's rule at; absent outside a list. */
  rulePath?: ((name: string) => string) | undefined;
  selectedTransactionId: string | undefined;
}

interface TransactionRowProps extends AnnotationHandlers {
  /** Opens the row in place; otherwise its name links to the transaction. */
  onOpen?: (() => void) | undefined;
  /** The row's checkbox, in lists that select rows for bulk changes. */
  select?: RowSelect | undefined;
  transaction: FinanceTransaction;
}

/**
 * A transaction row. Its menu, from the menu button or a right-click anywhere
 * on the row, annotates it, raises an issue, or lists its name's transactions.
 */
export function FinanceTransactionRow(props: TransactionRowProps) {
  const title = transactionTitle(props.transaction);
  const label = `Actions for ${title}`;
  return (
    <ContextMenu items={transactionMenuItems(props)} label={label}>
      {(target, menuButton) => (
        <TransactionRowContent
          {...props}
          menuButton={<MenuButton {...menuButton} label={label} />}
          target={target}
        />
      )}
    </ContextMenu>
  );
}

function transactionMenuItems({
  categories,
  onNavigate,
  onSelectAnnotation,
  payeePath,
  payeeShown,
  rulePath,
  selectedTransactionId,
  transaction,
}: AnnotationHandlers & { transaction: FinanceTransaction }) {
  const title = transactionTitle(transaction);
  const items: ComponentProps<typeof ContextMenu>["items"][number][] = [
    {
      icon: "edit",
      id: "annotate",
      label: hasAnnotation(transaction) ? "Edit note" : "Annotate",
      onSelect: () => {
        // Selecting it again keeps an open form open; Close closes it.
        if (selectedTransactionId !== transaction.id) {
          onSelectAnnotation(transaction.id);
        }
      },
    },
    {
      icon: "issues",
      id: "raise-issue",
      label: "Raise issue",
      onSelect: () => onNavigate(transactionIssuePath(transaction.id)),
    },
  ];
  if (payeePath && payeeShown !== title) {
    items.push({
      icon: "search",
      id: "same-name",
      label: `Show only “${title}”`,
      onSelect: () => onNavigate(payeePath(title)),
    });
  }
  // A rule names a category: with none yet, the overview offers setting
  // categories up instead (and a payee sent to Rules would be lost there).
  // A name longer than a rule can match gets none.
  if (rulePath && categories.length > 0 && ruleNameFits(title)) {
    items.push({
      icon: "layers",
      id: "create-rule",
      label: `Create rule for “${title}”`,
      onSelect: () => onNavigate(rulePath(title)),
    });
  }
  return items;
}

interface RowSelect {
  checked: boolean;
  onToggle: (range: boolean) => void;
}

function TransactionRowContent({
  busy,
  categories,
  menuButton,
  onAnnotate,
  onCategorize,
  onNavigate,
  onOpen,
  onSelectAnnotation,
  refreshing,
  select,
  selectedTransactionId,
  target,
  transaction,
}: TransactionRowProps & {
  menuButton: ReactNode;
  target: Parameters<ComponentProps<typeof ContextMenu>["children"]>[0];
}) {
  const expanded = selectedTransactionId === transaction.id;
  const title = transactionTitle(transaction);
  return (
    <li className="row financeTransaction" {...target}>
      {select && (
        <TransactionSelectCheckbox
          checked={select.checked}
          disabled={busy}
          label={`Select ${title}`}
          onToggle={select.onToggle}
        />
      )}
      <time
        className="financeTransactionDate"
        dateTime={transaction.transactionDate}
      >
        {formatCalendarDate(transaction.transactionDate, {
          day: "numeric",
          month: "short",
        })}
      </time>
      <div className="rowMain financeTransactionMain">
        <TransactionName
          onNavigate={onNavigate}
          onOpen={onOpen}
          transaction={transaction}
        />
        <span className="rowMeta financeTransactionMeta">
          {transactionMeta(transaction)}
        </span>
        <LinkedEmailChips
          emails={transaction.linkedEmails}
          onNavigate={onNavigate}
        />
      </div>
      <div className="financeTransactionCategory">
        {categories.length > 0 && (
          <Select
            disabled={busy}
            aria-label={`Expense category for ${title}`}
            className={cx(
              "inputSm",
              !transaction.expenseCategoryId && "financeCategoryUnset",
            )}
            onChange={(event) =>
              onCategorize([transaction], event.target.value || null)
            }
            value={transaction.expenseCategoryId ?? ""}
          >
            <option value="">Uncategorized</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </Select>
        )}
      </div>
      <div className="cluster financeTransactionStatus">
        {transaction.pending && <Badge tone="warning">Pending</Badge>}
        {transaction.annotation.reviewed && (
          <Badge tone="success">Reviewed</Badge>
        )}
      </div>
      <span
        className={cx(
          "financeAmount",
          transaction.amount < 0 && "financeAmountCredit",
        )}
      >
        {formatMoney(-transaction.amount, transaction.currencyCode)}
      </span>
      <div className="financeTransactionActions">{menuButton}</div>
      {expanded && (
        <TransactionAnnotationForm
          busy={busy || Boolean(refreshing)}
          id={`annotation-${transaction.id}`}
          key={transaction.id}
          onClose={() => onSelectAnnotation(transaction.id)}
          onSave={(input) => onAnnotate(transaction, input)}
          transaction={transaction}
        />
      )}
    </li>
  );
}

function TransactionName({
  onNavigate,
  onOpen,
  transaction,
}: Pick<TransactionRowProps, "onNavigate" | "onOpen" | "transaction">) {
  const className = "rowTitle financeTransactionName";
  const title = transactionTitle(transaction);
  return onOpen ? (
    <Button className={className} onClick={onOpen} variant="link">
      {title}
    </Button>
  ) : (
    <AppLink
      className={className}
      href={financeTransactionPath(transaction.id)}
      onNavigate={onNavigate}
    >
      {title}
    </AppLink>
  );
}

/** Inbox emails, such as receipts, linked to a transaction. */
function LinkedEmailChips({
  emails,
  onNavigate,
}: {
  emails: LinkedEmail[];
  onNavigate: (pathname: string) => void;
}) {
  if (!emails.length) return null;
  return (
    <span className="financeTransactionEmails">
      {emails.map((email) => {
        const path = inboxEmailPath(email.id, email.status);
        return (
          <AppLink
            className="financeEmailChip"
            href={path}
            key={email.linkId}
            onNavigate={onNavigate}
          >
            <Icon name="mail" size={14} />
            <span className="truncate">{email.subject || "(no subject)"}</span>
          </AppLink>
        );
      })}
    </span>
  );
}

function TransactionAnnotationForm({
  busy,
  id,
  onClose,
  onSave,
  transaction,
}: {
  busy: boolean;
  id: string;
  onClose: () => void;
  onSave: (input: FinanceTransactionAnnotation) => Promise<void>;
  transaction: FinanceTransaction;
}) {
  const [labels, setLabels] = useState(
    transaction.annotation.labels.join(", "),
  );
  const [note, setNote] = useState(transaction.annotation.note);
  const [reviewed, setReviewed] = useState(transaction.annotation.reviewed);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      await onSave({
        labels: labels
          .split(",")
          .map((label) => label.trim())
          .filter(Boolean),
        note,
        reviewed,
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      aria-label={`Annotation for ${transaction.merchantName ?? transaction.name}`}
      className="financeAnnotation"
      id={id}
      onSubmit={(event) => void submit(event)}
    >
      <div className="financeAnnotationHeader">
        <p className="eyebrow">Transaction annotation</p>
        <Button icon="close" onClick={onClose} size="sm" variant="ghost">
          Close
        </Button>
      </div>
      <div className="formGrid">
        <Field label="Labels">
          <input
            className="input"
            onChange={(event) => setLabels(event.target.value)}
            placeholder="tax, travel, follow up"
            value={labels}
          />
        </Field>
        <Field label="Note">
          <textarea
            className="textarea"
            maxLength={financeLimits.annotationNote}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Add context to this transaction…"
            rows={3}
            value={note}
          />
        </Field>
      </div>
      <div className="financeAnnotationFooter">
        <label className="check">
          <input
            checked={reviewed}
            onChange={(event) => setReviewed(event.target.checked)}
            type="checkbox"
          />
          Reviewed
        </label>
        <Button busy={saving} disabled={busy} type="submit" variant="primary">
          {saving ? "Saving…" : "Save annotation"}
        </Button>
      </div>
    </form>
  );
}

/** The account, plus the bank's own category as context when it has one. */
function transactionMeta(transaction: FinanceTransaction) {
  return transaction.categoryPrimary
    ? `${transaction.accountName} · ${formatLabel(transaction.categoryPrimary)}`
    : transaction.accountName;
}

function hasAnnotation(transaction: FinanceTransaction) {
  const annotation = transaction.annotation;
  return Boolean(
    annotation.note || annotation.labels.length || annotation.reviewed,
  );
}
