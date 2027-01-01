import type {
  FinanceConnection,
  FinanceTransaction,
  FinanceTransactionAnnotation,
} from "@balebase/validators/finance";
import type { CreateRule } from "./financeRuleAction";

export type Categorize = (
  transactions: FinanceTransaction[],
  categoryId: string | null,
) => void;

/** What Finance's pages act with, and how its overview starts. */
export interface OverviewHandlers {
  busy: boolean;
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
  onNavigate: (pathname: string) => void;
  /** Changes the period filter in place, from a page other than the list. */
  onPeriodChange: (year: number | null) => void;
  /** A request was refused: access ended, so nothing shown or saved stays. */
  onRefused: (cause: unknown) => Promise<void>;
  onRepair: (connection: FinanceConnection) => Promise<void>;
  onSync: (id: string) => Promise<void>;
  /** Transactions open grouped by payee (the person's Account choice). */
  opensByPayee?: boolean | undefined;
}
