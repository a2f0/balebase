import type {
  FinanceConnection,
  FinanceTransaction,
  FinanceTransactionAnnotation,
} from "@balebase/validators/finance";
import type { Navigate } from "../routing/route";
import type { ListingChange, TransactionListing } from "./financeAddress";
import type { CreateRule } from "./financeRuleAction";
import type { ListPaging } from "./useListPaging";

export type Categorize = (
  transactions: FinanceTransaction[],
  categoryId: string | null,
) => void;

/** What Finance's pages list and act with. */
export interface OverviewHandlers {
  busy: boolean;
  /** Another Finance page's address, with the year and accounts kept. */
  carriedPath: (path: string) => string;
  /** Whether picking a payee's category applies it, with no confirmation. */
  categorizesAtOnce: boolean;
  /** Waits for category changes to save; throws if some did not. */
  categoriesSaved: () => Promise<void>;
  onCreateRule: CreateRule;
  onAnnotate: (
    transaction: FinanceTransaction,
    input: FinanceTransactionAnnotation,
  ) => Promise<void>;
  /** Gives transactions one category (null clears it), in the background. */
  onCategorize: Categorize;
  onConnect: () => Promise<void>;
  onDeleteData: (connection: FinanceConnection) => Promise<void>;
  onDisconnect: (connection: FinanceConnection) => Promise<void>;
  onNavigate: Navigate;
  /** What the address asks the page's list for. */
  listing: TransactionListing;
  /** The address of the same page with a change made to its list. */
  listingPath: (change: ListingChange) => string;
  /** Refines the list (or the page's period) in place. */
  onListingChange: (change: ListingChange) => void;
  /** A request was refused: access ended, so nothing shown or saved stays. */
  onRefused: (cause: unknown) => Promise<void>;
  onRepair: (connection: FinanceConnection) => Promise<void>;
  onSync: (id: string) => Promise<void>;
  paging: ListPaging;
}
