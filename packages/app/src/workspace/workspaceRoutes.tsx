import type { CacheScope } from "@balebase/client-sdk";
import type { ReactNode } from "react";
import { AccountSettings } from "../account/AccountSettings";
import { Activity } from "../activity/Activity";
import { AdminGlobalTemplates } from "../admin/AdminGlobalTemplates";
import { AdminJobs } from "../admin/AdminJobs";
import { AdminOrganizations } from "../admin/AdminOrganizations";
import { AdminPlaidUsage } from "../admin/AdminPlaidUsage";
import { AdminUsers } from "../admin/AdminUsers";
import { BackgroundChecks } from "../backgroundChecks/BackgroundChecks";
import { Businesses } from "../businesses/Businesses";
import { Contracts } from "../contracts/Contracts";
import { MyDocuments } from "../employeeForms/MyDocuments";
import { Equipment } from "../equipment/Equipment";
import { FinanceAccountPage } from "../finance/FinanceAccountPage";
import { FinanceConnectionPage } from "../finance/FinanceConnectionPage";
import { FinanceSection } from "../finance/FinanceSection";
import { FinanceTransactionPage } from "../finance/FinanceTransactionPage";
import { financePeriodOf } from "../finance/financePeriod";
import { Forms } from "../forms/Forms";
import { Inbox } from "../inbox/Inbox";
import { Issues } from "../issues/Issues";
import { OrganizationInvitation } from "../organizations/OrganizationInvitation";
import { OrganizationSettings } from "../organizations/OrganizationSettings";
import {
  canManageOrganization,
  type WorkspaceOrganization,
} from "../organizations/organizationState";
import type { useOrganizationAccess } from "../organizations/useOrganizationAccess";
import { Projects } from "../projects/Projects";
import type { WorkspacePage } from "./WorkspaceShell";
import {
  adminJobPath,
  adminOrganizationPath,
  adminPlaidUsagePath,
  adminUserPath,
  globalTemplatesPath,
  isWithin,
  recordIdForPath,
} from "./workspacePaths";

/** What a workspace page can use from the signed-in shell around it. */
interface RouteContext {
  access: ReturnType<typeof useOrganizationAccess>;
  addAccount: () => void;
  library: ReactNode;
  navigate: (pathname: string) => void;
  onSecurityChanged: () => Promise<unknown>;
  pathname: string;
  user: {
    id: string;
    defaultOrganizationId?: string | null | undefined;
    financeOpensByPayee?: boolean | null | undefined;
    financeOpensPeriod?: string | null | undefined;
    financeOpensUncategorized?: boolean | null | undefined;
    twoFactorEnabled?: boolean | null | undefined;
  };
  workspace: {
    activeOrganizationId: string | undefined;
    organizations: WorkspaceOrganization[];
    refresh: () => Promise<void>;
  };
}

interface WorkspaceRoute {
  matches: (pathname: string) => boolean;
  /** The sidebar entry marked current. */
  page: WorkspacePage;
  render: (context: RouteContext) => ReactNode;
}

const within = (base: string) => (pathname: string) => isWithin(pathname, base);
const exactly =
  (...paths: string[]) =>
  (pathname: string) =>
    paths.includes(pathname);

const routes: WorkspaceRoute[] = [
  {
    matches: within("/issues"),
    page: "issues",
    render: ({ access, navigate, pathname }) => (
      <Issues
        canAccessFinance={access.can("finance")}
        onNavigate={navigate}
        pathname={pathname}
      />
    ),
  },
  {
    matches: exactly("/activity"),
    page: "activity",
    render: ({ access, navigate }) => (
      <Activity
        canAccessFinance={access.can("finance")}
        canManage={canManageOrganization(access.memberRole)}
        onNavigate={navigate}
      />
    ),
  },
  {
    matches: within("/projects"),
    page: "projects",
    render: ({ navigate, pathname }) => (
      <Projects onNavigate={navigate} pathname={pathname} />
    ),
  },
  {
    matches: within("/forms"),
    page: "forms",
    render: ({ access, navigate, pathname }) => (
      <Forms
        canPublish={canManageOrganization(access.memberRole)}
        onNavigate={navigate}
        pathname={pathname}
      />
    ),
  },
  {
    matches: within("/me"),
    page: "myDocuments",
    render: ({ navigate, pathname, workspace }) => (
      <MyDocuments
        onNavigate={navigate}
        organization={workspace.organizations.find(
          ({ id }) => id === workspace.activeOrganizationId,
        )}
        pathname={pathname}
      />
    ),
  },
  {
    matches: within("/finance"),
    page: "finance",
    render: ({ navigate, pathname, user, workspace }) => {
      const scope = workspace.activeOrganizationId
        ? { organizationId: workspace.activeOrganizationId, userId: user.id }
        : undefined;
      return (
        <FinanceSection
          navigate={navigate}
          opensByPayee={Boolean(user.financeOpensByPayee)}
          opensPeriod={financePeriodOf(user.financeOpensPeriod)}
          pathname={pathname}
          record={financeRecordPage(pathname, navigate, scope)}
          scope={scope}
        />
      );
    },
  },
  {
    // App blocks this path without Background checks access.
    matches: within("/background-checks"),
    page: "backgroundChecks",
    render: ({ access, navigate, pathname }) => (
      <BackgroundChecks
        canManage={canManageOrganization(access.memberRole)}
        onNavigate={navigate}
        pathname={pathname}
      />
    ),
  },
  {
    matches: within("/businesses"),
    page: "businesses",
    render: ({ navigate, pathname }) => (
      <Businesses onNavigate={navigate} pathname={pathname} />
    ),
  },
  {
    matches: within("/contracts"),
    page: "contracts",
    render: ({ access, navigate, pathname }) => (
      <Contracts
        canPublish={canManageOrganization(access.memberRole)}
        onNavigate={navigate}
        pathname={pathname}
      />
    ),
  },
  {
    matches: within("/equipment"),
    page: "equipment",
    render: ({ navigate, pathname }) => (
      <Equipment onNavigate={navigate} pathname={pathname} />
    ),
  },
  {
    matches: exactly("/inbox"),
    page: "inbox",
    render: ({ access, navigate, workspace }) => (
      <Inbox
        key={workspace.activeOrganizationId}
        canManage={canManageOrganization(access.memberRole)}
        canAccessFinance={access.can("finance")}
        onNavigate={navigate}
      />
    ),
  },
  {
    matches: within(adminJobPath()),
    page: "rootJobs",
    render: ({ navigate, pathname }) => (
      <AdminJobs onNavigate={navigate} pathname={pathname} />
    ),
  },
  {
    matches: within(adminUserPath()),
    page: "rootUsers",
    render: ({ navigate, pathname, user }) => (
      <AdminUsers
        currentUserId={user.id}
        onNavigate={navigate}
        pathname={pathname}
      />
    ),
  },
  {
    matches: within(globalTemplatesPath()),
    page: "rootGlobalTemplates",
    render: ({ navigate, pathname }) => (
      <AdminGlobalTemplates onNavigate={navigate} pathname={pathname} />
    ),
  },
  {
    matches: within(adminOrganizationPath()),
    page: "rootOrganizations",
    render: ({ navigate, pathname }) => (
      <AdminOrganizations onNavigate={navigate} pathname={pathname} />
    ),
  },
  {
    matches: exactly(adminPlaidUsagePath()),
    page: "rootPlaidUsage",
    render: ({ navigate }) => <AdminPlaidUsage onNavigate={navigate} />,
  },
  {
    matches: exactly("/account", "/account/security"),
    page: "account",
    render: ({ navigate, onSecurityChanged, pathname, user, workspace }) => (
      <AccountSettings
        defaultOrganizationId={user.defaultOrganizationId}
        financeOpensByPayee={Boolean(user.financeOpensByPayee)}
        financeOpensPeriod={financePeriodOf(user.financeOpensPeriod)}
        financeOpensUncategorized={Boolean(user.financeOpensUncategorized)}
        onNavigate={navigate}
        onSessionChanged={onSecurityChanged}
        organizations={workspace.organizations}
        pathname={pathname}
        twoFactorEnabled={Boolean(user.twoFactorEnabled)}
      />
    ),
  },
  {
    matches: within("/organization"),
    page: "organization",
    render: ({ access, navigate, pathname, workspace }) => (
      <OrganizationSettings
        activeOrganizationId={workspace.activeOrganizationId}
        accessError={access.loadError}
        memberRole={access.memberRole}
        onAccessChanged={access.refresh}
        onNavigate={navigate}
        onWorkspaceChanged={workspace.refresh}
        organizations={workspace.organizations}
        ownerCount={access.ownerCount}
        pathname={pathname}
      />
    ),
  },
  {
    matches: exactly("/invite"),
    page: "organization",
    render: ({ addAccount, navigate, workspace }) => (
      <OrganizationInvitation
        invitationId={new URLSearchParams(window.location.search).get("id")}
        onAccepted={workspace.refresh}
        onNavigate={() => navigate("/organization")}
        onUseAnotherAccount={addAccount}
      />
    ),
  },
];

const libraryRoute: WorkspaceRoute = {
  matches: () => true,
  page: "library",
  render: ({ library }) => library,
};

/** The page that shows a workspace path; any other path opens the library. */
export function workspaceRoute(pathname: string) {
  return routes.find((route) => route.matches(pathname)) ?? libraryRoute;
}

/** The Finance record page a path names, if it names one. */
function financeRecordPage(
  pathname: string,
  navigate: (path: string) => void,
  scope: CacheScope | undefined,
) {
  const accountId = recordIdForPath(pathname, "/finance/accounts");
  if (accountId)
    return (
      <FinanceAccountPage
        key={pathname}
        id={accountId}
        onNavigate={navigate}
        scope={scope}
      />
    );
  const connectionId = recordIdForPath(pathname, "/finance/connections");
  if (connectionId)
    return (
      <FinanceConnectionPage
        key={pathname}
        id={connectionId}
        onNavigate={navigate}
        scope={scope}
      />
    );
  const transactionId = recordIdForPath(pathname, "/finance/transactions");
  if (transactionId)
    return (
      <FinanceTransactionPage
        key={pathname}
        id={transactionId}
        onNavigate={navigate}
        scope={scope}
      />
    );
  return undefined;
}
