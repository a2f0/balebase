import {
  Icon,
  type IconName,
  Logo,
  promptDialog,
  Select,
  Toast,
} from "@balebase/ui/react";
import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import { AccountControl } from "../account/AccountControl";
import type { AccountSession } from "../account/accountSessions";
import {
  hasRole,
  type WorkspaceOrganization,
} from "../organizations/organizationState";
import { AppLink } from "../shared/AppLink";
import { useAction } from "../shared/useAction";
import { SidebarResizeHandle } from "./SidebarResizeHandle";
import { readSidebarWidth } from "./sidebarWidth";
import {
  adminPlaidUsagePath,
  backgroundCheckPath,
  financeOverviewPath,
} from "./workspacePaths";

export interface WorkspaceUser {
  email: string;
  emailVerified: boolean;
  name: string;
  /** The sidebar's Finance opens on uncategorized expenses (Account). */
  financeOpensUncategorized?: boolean | null | undefined;
  role?: string | null | undefined;
  twoFactorEnabled?: boolean | null | undefined;
}

export type WorkspacePage =
  | "account"
  | "activity"
  | "issues"
  | "forms"
  | "backgroundChecks"
  | "businesses"
  | "contracts"
  | "equipment"
  | "finance"
  | "inbox"
  | "library"
  | "myDocuments"
  | "organization"
  | "projects"
  | "rootGlobalTemplates"
  | "rootJobs"
  | "rootOrganizations"
  | "rootPlaidUsage"
  | "rootUsers";

interface WorkspaceShellProps {
  accountLoadError: string | undefined;
  accounts: AccountSession[];
  activePage: WorkspacePage;
  activeOrganizationId: string | undefined;
  activeSessionToken: string;
  canAccessBackgroundChecks: boolean;
  canAccessFinance: boolean;
  children: ReactNode;
  contentKey: string | undefined;
  onAccountChange: (sessionToken: string) => Promise<void>;
  onAccountSettings: () => void;
  onAddAccount: () => Promise<void>;
  onNavigate: (pathname: string) => void;
  onOrganizationChange: (organizationId: string) => Promise<void>;
  onOrganizationCreate: (name: string) => Promise<void>;
  onRefreshAccounts: () => Promise<void>;
  onSignOut: () => Promise<void>;
  organizations: WorkspaceOrganization[];
  user: WorkspaceUser;
}

interface NavigationItem {
  href: string;
  icon: IconName;
  label: string;
  page: WorkspacePage;
}

export function WorkspaceShell({
  children,
  contentKey,
  ...sidebar
}: WorkspaceShellProps) {
  const session = sidebar.activeSessionToken;
  const [width, setWidth] = useState(() => ({
    session,
    value: readSidebarWidth(),
  }));
  // Another account reads the width afresh, whether switched to (the same
  // stored width) or left signed in after a sign-out cleared it (the default).
  if (width.session !== session)
    setWidth({ session, value: readSidebarWidth() });
  const shellStyle = {
    "--sidebar-width": `${width.value}px`,
  } as CSSProperties;
  return (
    <div className="shell" style={shellStyle}>
      <Sidebar {...sidebar} />
      <SidebarResizeHandle
        onWidthChange={(value) => setWidth({ session, value })}
        width={width.value}
      />
      <main className="shellMain" key={contentKey}>
        {children}
      </main>
    </div>
  );
}

function Sidebar({
  accountLoadError,
  accounts,
  activePage,
  activeOrganizationId,
  activeSessionToken,
  canAccessBackgroundChecks,
  canAccessFinance,
  onAccountChange,
  onAccountSettings,
  onAddAccount,
  onNavigate,
  onOrganizationChange,
  onOrganizationCreate,
  onRefreshAccounts,
  onSignOut,
  organizations,
  user,
}: Omit<WorkspaceShellProps, "children" | "contentKey">) {
  const [open, setOpen] = useState(false);
  const sidebar = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  useNavigationDismissal(open, sidebar, toggle, () => setOpen(false));
  const navigate = (pathname: string) => {
    setOpen(false);
    onNavigate(pathname);
  };
  const groups = navigationFor({
    backgroundChecks: canAccessBackgroundChecks,
    financeHref: canAccessFinance && financeStartPath(user),
    isAdmin: hasRole(user.role, "admin"),
  });
  return (
    <aside className="sidebar onDark" data-open={open} ref={sidebar}>
      <div className="sidebarInner">
        <div className="sidebarTop">
          <AppLink
            aria-label="Balebase home"
            className="sidebarBrand"
            href="/"
            onNavigate={navigate}
          >
            <Logo />
          </AppLink>
          <button
            aria-controls="workspace-navigation"
            aria-expanded={open}
            aria-label={open ? "Close navigation" : "Open navigation"}
            className="button buttonGhost buttonIconOnly sidebarToggle"
            onClick={() => setOpen(!open)}
            ref={toggle}
            type="button"
          >
            <Icon name={open ? "close" : "menu"} size={20} />
          </button>
        </div>
        <div className="sidebarPanel" id="workspace-navigation">
          <OrganizationSwitcher
            activeOrganizationId={activeOrganizationId}
            onOrganizationChange={onOrganizationChange}
            onOrganizationCreate={onOrganizationCreate}
            organizations={organizations}
          />
          <nav aria-label="Workspace" className="sidebarNav">
            {groups.map((group) => (
              <div className="navGroup" key={group.label ?? "main"}>
                {group.label && <p className="navGroupLabel">{group.label}</p>}
                {group.items.map((item) => (
                  <AppLink
                    aria-current={activePage === item.page ? "page" : undefined}
                    className="navItem"
                    href={item.href}
                    key={item.href}
                    onNavigate={navigate}
                  >
                    <Icon name={item.icon} size={18} />
                    {item.label}
                  </AppLink>
                ))}
              </div>
            ))}
          </nav>
          <div className="sidebarFooter">
            <AccountControl
              accounts={accounts}
              activeSessionToken={activeSessionToken}
              loadError={accountLoadError}
              onAddAccount={onAddAccount}
              onRefreshAccounts={onRefreshAccounts}
              onSettings={() => {
                setOpen(false);
                onAccountSettings();
              }}
              onSignOut={onSignOut}
              onSwitchAccount={onAccountChange}
              user={user}
            />
          </div>
        </div>
      </div>
    </aside>
  );
}

/**
 * The phone navigation panel closes on Escape (unless a menu inside it owns
 * the key) and when focus moves into the page, so it never covers the
 * focused control.
 */
function useNavigationDismissal(
  open: boolean,
  sidebar: RefObject<HTMLElement | null>,
  toggle: RefObject<HTMLButtonElement | null>,
  close: () => void,
) {
  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // An open menu (or its trigger) handles its own Escape first.
      if (
        event.target instanceof Element &&
        event.target.closest(
          '[role="menu"], [aria-haspopup="menu"][aria-expanded="true"]',
        )
      ) {
        return;
      }
      close();
      toggle.current?.focus();
    };
    const closeWhenFocusLeaves = (event: FocusEvent) => {
      if (
        event.target instanceof Node &&
        !sidebar.current?.contains(event.target)
      ) {
        close();
      }
    };
    document.addEventListener("keydown", closeOnEscape);
    document.addEventListener("focusin", closeWhenFocusLeaves);
    return () => {
      document.removeEventListener("keydown", closeOnEscape);
      document.removeEventListener("focusin", closeWhenFocusLeaves);
    };
  }, [close, open, sidebar, toggle]);
}

/** Where the sidebar's Finance opens, by the person's Account choice. */
function financeStartPath(user: WorkspaceUser) {
  return user.financeOpensUncategorized
    ? financeOverviewPath({ categorySlug: null, uncategorized: true })
    : "/finance";
}

/**
 * The sidebar's sections. `financeHref` is where Finance opens, or false
 * without Finance access; `backgroundChecks` is whether the person's groups
 * grant Background checks.
 */
function navigationFor({
  backgroundChecks,
  financeHref,
  isAdmin,
}: {
  backgroundChecks: boolean;
  financeHref: string | false;
  isAdmin: boolean;
}) {
  const workspace: NavigationItem[] = [
    { href: "/", icon: "library", label: "Library", page: "library" },
    {
      href: "/me",
      icon: "document",
      label: "My documents",
      page: "myDocuments",
    },
    { href: "/forms", icon: "forms", label: "Forms", page: "forms" },
    {
      href: "/projects",
      icon: "layers",
      label: "Projects",
      page: "projects",
    },
    { href: "/issues", icon: "issues", label: "Issues", page: "issues" },
    { href: "/activity", icon: "history", label: "Activity", page: "activity" },
    { href: "/inbox", icon: "inbox", label: "Inbox", page: "inbox" },
  ];
  const records: NavigationItem[] = [];
  if (backgroundChecks) {
    records.push({
      href: backgroundCheckPath(),
      icon: "userSearch",
      label: "Background checks",
      page: "backgroundChecks",
    });
  }
  records.push(
    {
      href: "/businesses",
      icon: "businesses",
      label: "Businesses",
      page: "businesses",
    },
    {
      href: "/contracts",
      icon: "contract",
      label: "Contracts",
      page: "contracts",
    },
    {
      href: "/equipment",
      icon: "equipment",
      label: "Equipment",
      page: "equipment",
    },
  );
  if (financeHref) {
    records.push({
      href: financeHref,
      icon: "finance",
      label: "Finance",
      page: "finance",
    });
  }
  const admin: NavigationItem[] = [
    {
      href: "/organization",
      icon: "organization",
      label: "Organization",
      page: "organization",
    },
  ];
  const groups = [
    { items: workspace, label: undefined },
    { items: records, label: "Records" },
    { items: admin, label: "Admin" },
  ];
  if (isAdmin) {
    groups.push({
      items: [
        {
          href: "/root/users",
          icon: "shield",
          label: "Users",
          page: "rootUsers",
        },
        {
          href: "/root/organizations",
          icon: "organization",
          label: "Organizations",
          page: "rootOrganizations",
        },
        {
          href: "/root/global-templates",
          icon: "forms",
          label: "Global templates",
          page: "rootGlobalTemplates",
        },
        {
          href: "/root/jobs",
          icon: "refresh",
          label: "Jobs",
          page: "rootJobs",
        },
        {
          href: adminPlaidUsagePath(),
          icon: "finance",
          label: "Plaid usage",
          page: "rootPlaidUsage",
        },
      ],
      label: "Root Admin",
    });
  }
  return groups;
}

function OrganizationSwitcher({
  activeOrganizationId,
  onOrganizationChange,
  onOrganizationCreate,
  organizations,
}: {
  activeOrganizationId: string | undefined;
  onOrganizationChange: (organizationId: string) => Promise<void>;
  onOrganizationCreate: (name: string) => Promise<void>;
  organizations: WorkspaceOrganization[];
}) {
  const { busy, error, run } = useAction("Could not switch organizations.");
  if (organizations.length === 0 || !activeOrganizationId) {
    return (
      <div className="organizationSwitcher">
        <span className="organizationSwitcherLabel">Organization</span>
        <button
          className="button buttonSm buttonBlock organizationCreateButton"
          disabled={busy}
          onClick={() => void select("create")}
          type="button"
        >
          <Icon name="add" size={16} />
          {busy ? "Creating…" : "Create organization"}
        </button>
        {error && <Toast tone="danger">{error}</Toast>}
      </div>
    );
  }

  async function select(organizationId: string) {
    if (organizationId === "create") {
      const name = (await askOrganizationName())?.trim();
      if (!name) return;
      await run(() => onOrganizationCreate(name));
      return;
    }
    if (organizationId === activeOrganizationId) return;
    await run(() => onOrganizationChange(organizationId));
  }

  return (
    <div className="organizationSwitcher">
      <label className="field">
        <span className="organizationSwitcherLabel">Organization</span>
        <Select
          aria-label="Active organization"
          className="inputSm"
          disabled={busy}
          onChange={(event) => void select(event.target.value)}
          value={activeOrganizationId}
        >
          {organizations.map((organization) => (
            <option key={organization.id} value={organization.id}>
              {organization.name}
            </option>
          ))}
          <option value="create">Create organization…</option>
        </Select>
      </label>
      {error && <Toast tone="danger">{error}</Toast>}
    </div>
  );
}

function askOrganizationName() {
  return promptDialog({
    confirmLabel: "Create organization",
    label: "Organization name",
    maxLength: 100,
    required: true,
    title: "Create an organization",
  });
}
