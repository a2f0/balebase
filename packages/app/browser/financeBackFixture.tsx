import type { ExpenseReport } from "@balebase/validators/finance";
import { createRoot } from "react-dom/client";
import { Finance } from "../src/finance/Finance";
import { financePageName } from "../src/finance/financeAddress";
import { PageRouteProvider } from "../src/routing/PageRoute";
import { PageStack } from "../src/routing/PageStack";
import { useWorkspaceNavigation } from "../src/routing/workspaceHistory";
import { financeRecordForPath } from "../src/workspace/workspacePaths";
import { financeResponse } from "./historyScrollFixture";

/** A report with one category to open. */
const report: ExpenseReport = {
  currencies: [
    {
      categories: [
        { id: null, name: "Uncategorized", total: 7, transactionCount: 1 },
      ],
      currency: "USD",
      excludedTransfers: { total: 0, transactionCount: 0 },
      total: 7,
      transactionCount: 1,
    },
  ],
  from: null,
  to: null,
};

/** Transactions Finance holds here: three of the overview's pages. */
const financeTotal = 750;

/**
 * Finance in the workspace's page stack, with a short page for each
 * transaction in place of its record page.
 */
function Workspace() {
  const navigation = useWorkspaceNavigation(() => undefined);
  return (
    <PageRouteProvider value={navigation}>
      <PageStack
        access=""
        discardWhen={() => undefined}
        pageFor={(pathname, search) =>
          financeRecordForPath(pathname)
            ? { kept: false, name: pathname }
            : { kept: true, name: financePageName({ pathname, search }) }
        }
        render={({ navigate, route: { pathname, search } }) => {
          const record = financeRecordForPath(pathname);
          if (record) return <p className="record">{record.id}</p>;
          return (
            <Finance
              onNavigate={navigate}
              opensByPayee={false}
              opensPeriod="allTime"
              pathname={pathname}
              search={search}
            />
          );
        }}
      />
    </PageRouteProvider>
  );
}

export function mount(element: HTMLElement) {
  window.fetch = Object.assign(
    async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      return url.pathname.endsWith("/reports/expenses")
        ? Response.json(report)
        : financeResponse(url, financeTotal);
    },
    { preconnect: () => {} },
  );
  createRoot(element).render(<Workspace />);
}
