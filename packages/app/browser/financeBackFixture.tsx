import { createRoot } from "react-dom/client";
import { Finance } from "../src/finance/Finance";
import { financePageName } from "../src/finance/financeAddress";
import { PageRouteProvider } from "../src/routing/PageRoute";
import { PageStack } from "../src/routing/PageStack";
import { useWorkspaceNavigation } from "../src/routing/workspaceHistory";
import { financeRecordForPath } from "../src/workspace/workspacePaths";
import { financeResponse } from "./historyScrollFixture";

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
    async (input: RequestInfo | URL) =>
      financeResponse(new URL(String(input)), financeTotal),
    { preconnect: () => {} },
  );
  createRoot(element).render(<Workspace />);
}
