import { describe, expect, it } from "bun:test";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { MyDocuments } from "../employeeForms/MyDocuments";
import { Finance } from "../finance/Finance";
import { FinanceAccountPage } from "../finance/FinanceAccountPage";
import { FinanceConnectionPage } from "../finance/FinanceConnectionPage";
import { FinanceTransactionPage } from "../finance/FinanceTransactionPage";
import { Forms } from "../forms/Forms";
import { Issues } from "../issues/Issues";
import { workspacePage, workspaceRoute } from "./workspaceRoutes";

type RouteContext = Parameters<ReturnType<typeof workspaceRoute>["render"]>[0];

const navigate = (_pathname: string) => undefined;
const library = "library";

function rendered(pathname: string) {
  const context = {
    access: { can: () => false },
    library,
    navigate,
    pathname,
    search: "?year=2026",
    user: { id: "user-1" },
    workspace: {
      activeOrganizationId: "org-2",
      organizations: [{ id: "org-1" }, { id: "org-2" }],
    },
  } as unknown as RouteContext;
  return workspaceRoute(pathname).render(context);
}

type PageProps = {
  id?: string;
  onNavigate?: unknown;
  organization?: unknown;
  pathname?: string;
  scope?: unknown;
  search?: string;
};

function asElement(node: ReactNode, pathname: string) {
  if (!isValidElement(node)) throw new Error(`${pathname} rendered no element`);
  return node as ReactElement<PageProps>;
}

function element(pathname: string) {
  return asElement(rendered(pathname), pathname);
}

/** Saved transactions belong to this person in the active organization. */
const scope = { organizationId: "org-2", userId: "user-1" };

describe("workspace routes", () => {
  it("marks the sidebar entry for each section and the pages beneath it", () => {
    const pages = {
      "/": "library",
      "/account": "account",
      "/account/security": "account",
      "/activity": "activity",
      "/forms": "forms",
      "/forms/runs/run-1": "forms",
      "/businesses/business-1": "businesses",
      "/contracts/templates/template-1": "contracts",
      "/equipment": "equipment",
      "/finance/accounts/account-1": "finance",
      "/inbox": "inbox",
      "/invite": "organization",
      "/issues/new": "issues",
      "/library/folder-1": "library",
      "/me/screening/check-1": "myDocuments",
      "/organization/people/member-1": "organization",
      "/projects": "projects",
      "/projects/project-1": "projects",
      "/root/global-templates/form-1": "rootGlobalTemplates",
      "/root/jobs": "rootJobs",
      "/root/organizations/org-1": "rootOrganizations",
      "/root/plaid-usage": "rootPlaidUsage",
      "/root/users": "rootUsers",
    };
    for (const [pathname, page] of Object.entries(pages)) {
      expect([pathname, workspaceRoute(pathname).page]).toEqual([
        pathname,
        page,
      ]);
    }
  });

  it("opens the library for lookalike and unknown paths", () => {
    for (const pathname of [
      "/activity/old",
      "/equipments",
      "/inbox/archived",
      "/media",
      "/root/other",
      "/unknown",
    ]) {
      expect(workspaceRoute(pathname).page).toBe("library");
    }
  });

  it("opens each finance record page with its decoded ID", () => {
    const pages = [
      ["/finance/accounts/a%2Fb", FinanceAccountPage, "a/b"],
      ["/finance/connections/c%20d", FinanceConnectionPage, "c d"],
      ["/finance/transactions/t-1/", FinanceTransactionPage, "t-1"],
    ] as const;
    for (const [pathname, page, id] of pages) {
      const node = element(pathname);
      expect(node.type).toBe(page);
      expect(node.props.id).toBe(id);
      expect(node.props.onNavigate).toBe(navigate);
      expect(node.props.scope).toEqual(scope);
      // Keyed so each record starts from its own state.
      expect(node.key).toBe(pathname);
    }
  });

  it("shows Finance's own page for finance paths that name no record", () => {
    for (const pathname of [
      "/finance",
      "/finance/reports",
      "/finance/accounts",
      "/finance/accounts/a/b",
    ]) {
      const node = element(pathname);
      expect(node.type).toBe(Finance);
      expect(node.props.pathname).toBe(pathname);
      expect(node.props.scope).toEqual(scope);
      expect(node.props.search).toBe("?year=2026");
    }
  });

  it("keeps each section's lists for Back, and opens records afresh", () => {
    const pages: [string, boolean, string?][] = [
      ["/", true],
      ["/library/folders/folder-1", true],
      ["/library/files/file-1", false],
      ["/issues", true],
      ["/issues/issue-1", false],
      ["/issues/new", false],
      ["/contracts/templates", true],
      ["/contracts/templates/template-1", false],
      ["/finance", true],
      ["/finance/reports", true, "/finance"],
      ["/finance/expenses/category/travel", true, "/finance"],
      ["/finance/transactions/t-1", false],
      ["/organization", false],
      ["/organization/people", true, "/organization"],
      ["/organization/people/member-1", false],
      ["/account/security", false, "/account"],
      ["/root/users", true],
      ["/root/users/user-1", false],
    ];
    for (const [pathname, kept, name = pathname] of pages)
      expect([pathname, workspacePage(pathname)]).toEqual([
        pathname,
        { kept, name },
      ]);
    // A payee's transactions are a page over the list they are part of.
    for (const [pathname, name] of [
      ["/finance", "/finance?payee=Shell"],
      ["/finance/expenses/category/travel", "/finance?payee=Shell"],
      ["/finance/reports/category/travel", "/finance?payee=Shell"],
      // There it starts a rule.
      ["/finance/rules", "/finance"],
    ] as const)
      expect([
        pathname,
        workspacePage(pathname, "?payee=Shell&year=2026"),
      ]).toEqual([pathname, { kept: true, name }]);
    // The same page, with or without a slash at the end.
    expect(workspacePage("/issues/")).toEqual(workspacePage("/issues"));
  });

  it("passes the path and shell context to the page it renders", () => {
    const issues = element("/issues/issue-1");
    expect(issues.type).toBe(Issues);
    expect(issues.props).toMatchObject({
      canAccessFinance: false,
      onNavigate: navigate,
      pathname: "/issues/issue-1",
    });
    expect(element("/forms/runs/run-1").type).toBe(Forms);
    expect(element("/me").props.organization).toEqual({ id: "org-2" });
    expect(element("/me").type).toBe(MyDocuments);
  });

  it("shows the library node for the library and unknown paths", () => {
    for (const pathname of ["/", "/library/folder-1", "/offline", "/unknown"]) {
      expect(rendered(pathname)).toBe(library);
    }
  });
});
