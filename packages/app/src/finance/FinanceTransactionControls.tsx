import { Icon, Select } from "@balebase/ui/react";
import {
  type TransactionView,
  TransactionViewSwitch,
} from "./FinancePayeeList";
import type { TransactionSort } from "./financeTransactions";
import type { PayeeSort } from "./payeeGroups";

/** Local browsing preferences, independent of the saved transaction filters. */
export function FinanceTransactionControls({
  onSearchChange,
  onSortChange,
  onViewChange,
  search,
  sort,
  view,
}: {
  onSearchChange: (search: string) => void;
  onSortChange: (sort: TransactionSort | PayeeSort) => void;
  onViewChange: (view: TransactionView) => void;
  search: string;
  sort: TransactionSort | PayeeSort;
  view: TransactionView;
}) {
  const sortLabel = view === "payees" ? "Sort payees" : "Sort transactions";
  return (
    <div className="financeTransactionControls">
      <TransactionViewSwitch onChange={onViewChange} view={view} />
      <div className="financeTransactionSearch">
        <Icon className="financeSearchIcon" name="search" size={16} />
        <input
          aria-label="Search transactions"
          className="input"
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder="Search transactions, payees, or descriptions…"
          type="search"
          value={search}
        />
      </div>
      <div className="financeTransactionSort">
        <Select
          aria-label={sortLabel}
          onChange={(event) =>
            onSortChange(event.target.value as TransactionSort | PayeeSort)
          }
          value={sort}
        >
          {view === "payees" ? (
            <option value="count">Most transactions</option>
          ) : (
            <option value="newest">Newest first</option>
          )}
          <option value="payee">Payee: A to Z</option>
          <option value="-payee">Payee: Z to A</option>
          {view === "payees" && (
            <>
              <option value="total">Total: low to high</option>
              <option value="-total">Total: high to low</option>
            </>
          )}
        </Select>
      </div>
    </div>
  );
}
