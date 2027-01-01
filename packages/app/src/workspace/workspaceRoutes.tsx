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
import { Finance } from "../finance/Finance";
import { FinanceAccountPage } from "../finance/FinanceAccountPage";
import { FinanceConnectionPage } from "../finance/FinanceConnectionPage";
import { FinanceTransactionPage } from "../finance/FinanceTransactionPage";
import { financePageName } from "../finance/financeAddress";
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
import type { PageKind } from "../routing/pageStackState";
import type { Navigate } from "../routing/route";
import type { WorkspacePage } from "./WorkspaceShell";
import {
  adminJobPath,
  adminOrganizationPath,
  adminPlaidUsagePath,
  adminUserPath,
  backgroundCheckPath,
  businessPath,
  contractPath,
  contractTemplatePath,
  equipmentPath,
  financeRecordForPath,
  globalTemplatesPath,
  isOrganizationRecord,
  isWithin,
  libraryFileIdForPath,
  myDocumentsPath,
  organizationAccessPath,
  organizationPeoplePath,
  projectPath,
} from "./workspacePaths";

/** What a workspace page can use from the signed-in shell around it. */
interface RouteContext {
  access: ReturnType<typeof useOrganizationAccess>;
  addAccount: () => void;
  library: ReactNode;
  navigate: Navigate;
  onOrganizationDeleted: () => Promise<void>;
  onSecurityChanged: () => Promise<unknown>;
  pathname: string;
  search: string;
  user: {
    id: string;
    defaultOrganizationId?: string | null | undefined;
    financeCategorizesAtOnce?: boolean | null | undefined;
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
  /**
   * The section's pages that list records or folders. Each is kept as it was
   * left while another page shows, so Back returns to the same place in it
   * (see `PageStack`); a record's page opens afresh.
   */
  lists?: (pathname: string) => boolean;
  matches: (pathname: string) => boolean;
  /** The sidebar entry marked current. */
  page: WorkspacePage;
  /** Names the page, when several addresses show one that changes. */
  pageAt?: (pathname: string, search: string) => string;
  render: (context: RouteContext) => ReactNode;
}

const within = (base: string) => (pathname: string) => isWithin(pathname, base);
const exactly =
  (...paths: string[]) =>
  (pathname: string) =>
    paths.includes(pathname);

const financeRecordPages = {
  account: FinanceAccountPage,
  connection: FinanceConnectionPage,
  transaction: FinanceTransactionPage,
};

const routes: WorkspaceRoute[] = [
  {
    lists: exactly("/issues"),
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
    lists: exactly("/activity"),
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
    lists: exactly(projectPath()),
    matches: within("/projects"),
    page: "projects",
    render: ({ navigate, pathname }) => (
      <Projects onNavigate={navigate} pathname={pathname} />
    ),
  },
  {
    lists: exactly("/forms"),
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
    lists: exactly(myDocumentsPath()),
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
    lists: (pathname) => !financeRecordForPath(pathname),
    matches: within("/finance"),
    page: "finance",
    // Finance's own pages share its data; a payee's opens over its list.
    pageAt: (pathname, search) =>
      financeRecordForPath(pathname)
        ? pathname
        : financePageName({ pathname, search }),
    render: ({ navigate, pathname, search, user, workspace }) => {
      const scope = workspace.activeOrganizationId
        ? { organizationId: workspace.activeOrganizationId, userId: user.id }
        : undefined;
      const record = financeRecordForPath(pathname);
      if (record) {
        const RecordPage = financeRecordPages[record.type];
        return (
          <RecordPage
            id={record.id}
            key={pathname}
            onNavigate={navigate}
            scope={scope}
          />
        );
      }
      return (
        <Finance
          categorizesAtOnce={user.financeCategorizesAtOnce ?? true}
          onNavigate={navigate}
          opensByPayee={Boolean(user.financeOpensByPayee)}
          opensPeriod={financePeriodOf(user.financeOpensPeriod)}
          pathname={pathname}
          scope={scope}
          search={search}
        />
      );
    },
  },
  {
    lists: exactly(backgroundCheckPath()),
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
    lists: exactly(businessPath()),
    matches: within("/businesses"),
    page: "businesses",
    render: ({ navigate, pathname }) => (
      <Businesses onNavigate={navigate} pathname={pathname} />
    ),
  },
  {
    lists: exactly(contractPath(), contractTemplatePath()),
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
    lists: exactly(equipmentPath()),
    matches: within("/equipment"),
    page: "equipment",
    render: ({ navigate, pathname }) => (
      <Equipment onNavigate={navigate} pathname={pathname} />
    ),
  },
  {
    lists: exactly("/inbox"),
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
    lists: exactly(adminJobPath()),
    matches: within(adminJobPath()),
    page: "rootJobs",
    render: ({ navigate, pathname }) => (
      <AdminJobs onNavigate={navigate} pathname={pathname} />
    ),
  },
  {
    lists: exactly(adminUserPath()),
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
    lists: exactly(globalTemplatesPath()),
    matches: within(globalTemplatesPath()),
    page: "rootGlobalTemplates",
    render: ({ navigate, pathname }) => (
      <AdminGlobalTemplates onNavigate={navigate} pathname={pathname} />
    ),
  },
  {
    lists: exactly(adminOrganizationPath()),
    matches: within(adminOrganizationPath()),
    page: "rootOrganizations",
    render: ({ navigate, pathname }) => (
      <AdminOrganizations onNavigate={navigate} pathname={pathname} />
    ),
  },
  {
    lists: exactly(adminPlaidUsagePath()),
    matches: exactly(adminPlaidUsagePath()),
    page: "rootPlaidUsage",
    render: ({ navigate }) => <AdminPlaidUsage onNavigate={navigate} />,
  },
  {
    matches: exactly("/account", "/account/security"),
    page: "account",
    pageAt: () => "/account",
    render: ({ navigate, onSecurityChanged, pathname, user, workspace }) => (
      <AccountSettings
        defaultOrganizationId={user.defaultOrganizationId}
        financeCategorizesAtOnce={user.financeCategorizesAtOnce ?? true}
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
    lists: exactly(organizationPeoplePath(), organizationAccessPath),
    matches: within("/organization"),
    page: "organization",
    // The settings tabs share a header, which keeps the focused tab.
    pageAt: (pathname) =>
      isOrganizationRecord(pathname) ? pathname : "/organization",
    render: ({
      access,
      navigate,
      onOrganizationDeleted,
      pathname,
      workspace,
    }) => (
      <OrganizationSettings
        activeOrganizationId={workspace.activeOrganizationId}
        accessError={access.loadError}
        memberRole={access.memberRole}
        onAccessChanged={access.refresh}
        onNavigate={navigate}
        onDeleted={onOrganizationDeleted}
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
  lists: (pathname) => !libraryFileIdForPath(pathname),
  matches: () => true,
  page: "library",
  render: ({ library }) => library,
};

/** The page that shows a workspace path; any other path opens the library. */
export function workspaceRoute(pathname: string) {
  return routes.find((route) => route.matches(pathname)) ?? libraryRoute;
}

/** The page for an address: its name, and whether it is kept for Back. */
export function workspacePage(pathname: string, search = ""): PageKind {
  const { lists, pageAt } = workspaceRoute(pathname);
  const path = pathname.replace(/(?<=.)\/+$/, "");
  return { kept: lists?.(path) ?? false, name: pageAt?.(path, search) ?? path };
}
