import { describe, expect, it } from "bun:test";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { MyDocuments } from "../employeeForms/MyDocuments";
import { FinanceAccountPage } from "../finance/FinanceAccountPage";
import { FinanceConnectionPage } from "../finance/FinanceConnectionPage";
import { FinanceSection } from "../finance/FinanceSection";
import { FinanceTransactionPage } from "../finance/FinanceTransactionPage";
import { Forms } from "../forms/Forms";
import { Issues } from "../issues/Issues";
import { workspaceRoute } from "./workspaceRoutes";

type RouteContext = Parameters<ReturnType<typeof workspaceRoute>["render"]>[0];

const navigate = (_pathname: string) => undefined;
const library = "library";

function rendered(pathname: string) {
  const context = {
    access: { can: () => false },
    library,
    navigate,
    pathname,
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
};

function asElement(node: ReactNode, pathname: string) {
  if (!isValidElement(node)) throw new Error(`${pathname} rendered no element`);
  return node as ReactElement<PageProps>;
}

function element(pathname: string) {
  return asElement(rendered(pathname), pathname);
}

/** The Finance section a path shows, with the record page it names. */
function finance(pathname: string) {
  const node = element(pathname) as ReactElement<
    PageProps & { record: ReactNode }
  >;
  expect(node.type).toBe(FinanceSection);
  expect(node.props.pathname).toBe(pathname);
  // Saved transactions belong to this person in the active organization.
  expect(node.props.scope).toEqual({
    organizationId: "org-2",
    userId: "user-1",
  });
  return node.props.record;
}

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
      const node = asElement(finance(pathname), pathname);
      expect(node.type).toBe(page);
      expect(node.props.id).toBe(id);
      expect(node.props.onNavigate).toBe(navigate);
      expect(node.props.scope).toEqual({
        organizationId: "org-2",
        userId: "user-1",
      });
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
      expect(finance(pathname)).toBeUndefined();
    }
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
