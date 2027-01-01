import { BackLink } from "../routing/BackLink";
import { type FinanceAddress, listsPayeeOf } from "./financeAddress";
import type { OverviewHandlers } from "./financeOverviewHandlers";

/** The way from one payee's transactions back to the list they are part of. */
export function PayeeBack({
  address,
  children,
  listingPath,
  onNavigate,
}: Pick<OverviewHandlers, "listingPath" | "onNavigate"> & {
  address: FinanceAddress;
  children: string;
}) {
  return (
    <div>
      <BackLink
        href={listingPath({ name: null })}
        isList={(pathname, search) =>
          listsPayeeOf(address, { pathname, search })
        }
        onNavigate={onNavigate}
      >
        {children}
      </BackLink>
    </div>
  );
}
