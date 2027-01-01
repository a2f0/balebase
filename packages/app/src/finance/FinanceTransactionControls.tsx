import { Icon, Select } from "@balebase/ui/react";
import { TransactionViewSwitch } from "./FinancePayeeList";
import type { TransactionListing, TransactionView } from "./financeAddress";
import type { TransactionSort } from "./financeTransactions";
import type { PayeeSort } from "./payeeGroups";

/**
 * How the list is searched, grouped, and ordered. One payee's transactions
 * are only searched: they share a payee to group or order by.
 */
export function FinanceTransactionControls({
  onSearchChange,
  onSortChange,
  onViewChange,
  onePayee,
  search,
  sort,
  view,
}: Pick<TransactionListing, "search" | "sort" | "view"> & {
  onePayee: boolean;
  onSearchChange: (search: string) => void;
  onSortChange: (sort: TransactionSort | PayeeSort) => void;
  onViewChange: (view: TransactionView) => void;
}) {
  const sortLabel = view === "payees" ? "Sort payees" : "Sort transactions";
  return (
    <div className="financeTransactionControls">
      {!onePayee && (
        <TransactionViewSwitch onChange={onViewChange} view={view} />
      )}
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
      {!onePayee && (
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
      )}
    </div>
  );
}
