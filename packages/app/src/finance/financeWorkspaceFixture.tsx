import type { CacheScope } from "@balebase/client-sdk";
import type { ReactNode } from "react";
import { PageRouteProvider } from "../routing/PageRoute";
import { PageStack } from "../routing/PageStack";
import type { Route } from "../routing/route";
import { financeRecordForPath } from "../workspace/workspacePaths";
import { Finance } from "./Finance";
import { useDiscardedFinance } from "./useRevokedFinanceCleanup";

/** Finance in the workspace at `route`; `record` shows at a record's path. */
export function FinanceWorkspace({
  record,
  route,
  scope,
}: {
  record: ReactNode;
  route: Route;
  scope: CacheScope;
}) {
  const discardWhen = useDiscardedFinance(scope.userId, scope.organizationId);
  return (
    <PageRouteProvider
      value={{
        isShown: () => true,
        navigate: () => undefined,
        route,
        stepBack: () => false,
      }}
    >
      <PageStack
        access=""
        discardWhen={discardWhen}
        pageFor={(pathname) =>
          financeRecordForPath(pathname)
            ? { kept: false, name: pathname }
            : { kept: true, name: "/finance" }
        }
        render={({ navigate, route: { pathname, search } }) =>
          financeRecordForPath(pathname) ? (
            record
          ) : (
            <Finance
              onNavigate={navigate}
              opensByPayee={false}
              opensPeriod="allTime"
              pathname={pathname}
              scope={scope}
              search={search}
            />
          )
        }
      />
    </PageRouteProvider>
  );
}
