import type {
  FinanceAccount,
  FinanceConnection,
  FinanceData,
  FinanceTransaction,
} from "@balebase/validators/finance";

export const financeYear = new Date().getFullYear();

function financeAccount(id: string, name: string): FinanceAccount {
  return {
    availableBalance: null,
    currencyCode: "USD",
    currentBalance: 100,
    id,
    institutionName: "Bank",
    mask: null,
    name,
    officialName: null,
    subtype: "checking",
    type: "depository",
  };
}

export function financeTransaction(
  id: string,
  overrides: Partial<FinanceTransaction> = {},
): FinanceTransaction {
  return {
    accountId: "checking",
    accountName: "Checking",
    amount: 10,
    annotation: { labels: [], note: "", reviewed: false },
    authorizedDate: null,
    categoryDetailed: null,
    categoryPrimary: null,
    currencyCode: "USD",
    expenseCategoryId: null,
    id,
    linkedEmails: [],
    merchantName: null,
    name: id,
    paymentChannel: null,
    pending: false,
    transactionDate: "2026-01-01",
    ...overrides,
  };
}

/** Transaction fixture with the DOM overview defaults (`FOOD_AND_DRINK`, current year). */
export function financeDomTransaction(
  id: string,
  overrides: Partial<FinanceTransaction> = {},
): FinanceTransaction {
  return financeTransaction(id, {
    categoryPrimary: "FOOD_AND_DRINK",
    transactionDate: `${financeYear}-01-01`,
    ...overrides,
  });
}

/** Transactions dated newest first in the order given. */
export function datedTransactions(
  names: string[],
  overrides: Partial<FinanceTransaction> = {},
): FinanceTransaction[] {
  return names.map((name, index) =>
    financeDomTransaction(name, {
      ...overrides,
      transactionDate: new Date(
        Date.UTC(financeYear, 0, 1) - index * 86_400_000,
      )
        .toISOString()
        .slice(0, 10),
    }),
  );
}

export const financeData: FinanceData = {
  accounts: [
    financeAccount("checking", "Checking"),
    financeAccount("savings", "Savings"),
    financeAccount("card", "Card"),
  ],
  categories: [
    {
      id: "meals",
      name: "Meals",
      slug: "meals",
      transactionCount: 0,
      transactionCountsByYear: [],
    },
  ],
  configured: true,
  connections: [],
  nextCursor: null,
  organizationId: "organization",
  userId: "person",
  transactions: [
    financeDomTransaction("Coffee", {
      transactionDate: `${financeYear}-01-02`,
    }),
    financeDomTransaction("Supplies", { accountId: "savings" }),
  ],
};

/** A bank whose login needs repair. */
export const brokenConnection: FinanceConnection = {
  accountCount: 4,
  createdAt: "2026-10-17T17:26:46.998Z",
  dailySync: true,
  errorCode: "ITEM_LOGIN_REQUIRED",
  id: "axos",
  institutionId: "ins_138430",
  institutionName: "Axos Bank - Personal",
  lastSyncedAt: "2026-10-27T00:01:01.686Z",
  status: "error",
  syncStatus: "failed",
};
