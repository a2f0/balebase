import { describe, expect, it } from "bun:test";
import type { Issue } from "@balebase/validators/issues";
import { act, type ReactNode } from "react";
import { FinanceTransactionPage } from "../finance/FinanceTransactionPage";
import { apiUrl } from "../shared/config";
import { installDom } from "../testing/dom";
import { Issues } from "./Issues";

const {
  click,
  link,
  mount,
  respond,
  window: dom,
} = installDom({ url: "http://localhost:5173/finance" });
let container: HTMLElement;

const issue: Issue = {
  id: "issue-1",
  title: "Duplicate charge",
  description: "Check bank",
  priority: "high",
  status: "open",
  target: {
    type: "finance_transaction",
    id: "old-txn",
    itemId: null,
    label: "Coffee",
    available: true,
  },
  assignedTo: null,
  createdBy: { id: "user", name: "Sam", email: "sam@example.com" },
  createdAt: "2026-10-01T12:00:00.000Z",
  updatedAt: "2026-10-01T12:00:00.000Z",
  revision: 0,
};
const transaction = {
  id: "old-txn",
  name: "Coffee",
  merchantName: null,
  accountName: "Checking",
  amount: 25,
  currencyCode: "USD",
  transactionDate: "2018-01-01",
  authorizedDate: null,
  categoryDetailed: "FOOD_AND_DRINK_COFFEE",
  pending: false,
  annotation: { labels: [], note: "", reviewed: false },
  linkedEmails: [],
  expenseCategoryId: null,
};
const source = {
  accountMask: "1234",
  accountOfficialName: null,
  accountSubtype: "checking",
  accountType: "depository",
  institutionName: "First Test Bank",
  pendingTransactionId: null,
  plaidTransactionId: "plaid-old-txn",
  updatedAt: "2018-01-02T12:00:00.000Z",
};
async function show(node: ReactNode) {
  ({ container } = await mount(node));
}
async function submit() {
  await act(async () =>
    container.querySelector("form")?.dispatchEvent(
      new dom.Event("submit", {
        bubbles: true,
        cancelable: true,
      }) as unknown as Event,
    ),
  );
}
function baseResponse(url: URL) {
  if (url.pathname.endsWith("/members")) return Response.json({ members: [] });
  if (url.pathname.endsWith("/activity"))
    return Response.json({ events: [], nextCursor: null });
  if (url.pathname === "/api/finance/transactions/old-txn")
    return Response.json({ transaction, categories: [], source });
  throw new Error(`Unexpected request ${url}`);
}

describe("workspace issues, mounted", () => {
  it("filters issues and navigates from a result", async () => {
    const queries: URLSearchParams[] = [];
    const paths: string[] = [];
    respond((url) => {
      queries.push(url.searchParams);
      return Response.json({ issues: [issue], nextCursor: null });
    });
    await show(
      <Issues
        pathname="/issues"
        canAccessFinance
        onNavigate={(path) => paths.push(path)}
      />,
    );
    expect(container.textContent).toContain("Duplicate charge");
    expect(queries[0]?.get("status")).toBe("open");
    const status = container.querySelector("select");
    await act(async () => {
      if (status) {
        status.value = "resolved";
        status.dispatchEvent(
          new dom.Event("change", { bubbles: true }) as unknown as Event,
        );
      }
    });
    expect(queries.at(-1)?.get("status")).toBe("resolved");
    await act(async () =>
      container
        .querySelector<HTMLAnchorElement>('a[href="/issues/issue-1"]')
        ?.click(),
    );
    expect(paths).toEqual(["/issues/issue-1"]);
  });

  it("raises an issue for the selected transaction and keeps input after a failed save", async () => {
    const writes: unknown[] = [];
    const paths: string[] = [];
    let fail = true;
    respond((url, init) => {
      if (init?.method === "POST") {
        writes.push(JSON.parse(String(init.body)));
        return fail
          ? Response.json({ error: "Try again" }, { status: 503 })
          : Response.json({ issueId: "new-issue" });
      }
      return baseResponse(url);
    });
    await show(
      <Issues
        pathname="/issues/new/transactions/old-txn"
        canAccessFinance
        onNavigate={(path) => paths.push(path)}
      />,
    );
    expect(container.textContent).toContain("Coffee");
    // Native setter and input event exercise React's controlled input handling.
    const input = container.querySelector("input");
    await act(async () => {
      if (input) {
        Object.getOwnPropertyDescriptor(
          dom.HTMLInputElement.prototype,
          "value",
        )?.set?.call(input, "Duplicate charge");
        input.dispatchEvent(
          new dom.Event("input", { bubbles: true }) as unknown as Event,
        );
      }
    });
    await submit();
    expect(container.textContent).toContain("Try again");
    expect(input?.value).toBe("Duplicate charge");
    expect(paths).toEqual([]);
    fail = false;
    await submit();
    expect(writes.at(-1)).toMatchObject({
      title: "Duplicate charge",
      target: { type: "finance_transaction", id: "old-txn" },
    });
    expect(paths).toEqual(["/issues/new-issue"]);
  });

  it("resolves, reopens, and opens the exact source transaction; stale saves offer reload", async () => {
    let current = { ...issue };
    let stale = false;
    let unavailable = false;
    const writes: Record<string, unknown>[] = [];
    const paths: string[] = [];
    respond((url, init) => {
      if (url.pathname === "/api/issues/issue-1") {
        if (unavailable)
          return Response.json({ error: "Unavailable." }, { status: 503 });
        if (init?.method === "PATCH") {
          const body = JSON.parse(String(init.body));
          writes.push(body);
          if (stale)
            return Response.json(
              { error: "This issue changed. Reload before saving." },
              { status: 409 },
            );
          current = { ...current, ...body, revision: current.revision + 1 };
        }
        return Response.json({ issue: current });
      }
      return baseResponse(url);
    });
    await show(
      <Issues
        pathname="/issues/issue-1"
        canAccessFinance
        onNavigate={(path) => paths.push(path)}
      />,
    );
    const draft = container.querySelector("textarea");
    await act(async () => {
      if (draft) {
        Object.getOwnPropertyDescriptor(
          dom.HTMLTextAreaElement.prototype,
          "value",
        )?.set?.call(draft, "Unsaved investigation");
        draft.dispatchEvent(
          new dom.Event("input", { bubbles: true }) as unknown as Event,
        );
      }
    });
    await click("Resolve issue");
    expect(container.querySelector("textarea")?.value).toBe(
      "Unsaved investigation",
    );
    expect(writes[0]).toMatchObject({
      status: "resolved",
      expectedRevision: 0,
    });
    expect(container.textContent).toContain("Resolved issue");
    expect(
      container.querySelector(".pageHeader .badgeSuccess")?.textContent,
    ).toBe("Resolved");
    await click("Reopen issue");
    expect(writes[1]).toMatchObject({ status: "open", expectedRevision: 1 });
    expect(
      container.querySelector(".pageHeader .badgeWarning")?.textContent,
    ).toBe("Open");
    await click(link("Issues"));
    expect(paths).toEqual(["/issues"]);
    paths.length = 0;
    await click("Open transaction");
    expect(paths).toEqual(["/finance/transactions/old-txn"]);
    stale = true;
    await submit();
    expect(container.textContent).toContain("Reload issue");
    expect(container.querySelectorAll('[role="alert"]').length).toBe(1);
    // A failed reload keeps the unsaved edits.
    unavailable = true;
    await click("Reload issue");
    expect(container.querySelector("textarea")?.value).toBe(
      "Unsaved investigation",
    );
    expect(container.textContent).toContain("Reload issue");
    unavailable = false;
    stale = false;
    current = {
      ...current,
      title: "New remote title",
      description: "Saved by another member",
      revision: current.revision + 1,
    };
    await click("Reload issue");
    expect(container.querySelector("textarea")?.value).toBe(
      "Saved by another member",
    );
    expect(container.querySelector("input")?.value).toBe("New remote title");
    expect(container.querySelectorAll('[role="alert"]').length).toBe(0);
  });

  it("shows transaction issues and history outside the overview's filters", async () => {
    const paths: string[] = [];
    const requests: string[] = [];
    respond((url) => {
      requests.push(url.pathname + url.search);
      if (url.pathname === "/api/issues")
        return Response.json({ issues: [issue], nextCursor: null });
      return baseResponse(url);
    });
    await show(
      <FinanceTransactionPage
        id="old-txn"
        onNavigate={(path) => paths.push(path)}
      />,
    );
    expect(container.textContent).toContain("Duplicate charge");
    expect(
      container
        .querySelector(".financeTransaction")
        ?.closest(".financeListCard"),
    ).not.toBeNull();
    const sourceData = container.querySelector(".keyValue")?.textContent;
    expect(sourceData).toContain("Plaid transaction IDplaid-old-txn");
    expect(sourceData).toContain("Detailed categoryFOOD_AND_DRINK_COFFEE");
    expect(sourceData).toContain("Authorized dateNot provided");
    expect(sourceData).toContain("Account typedepository / checking");
    expect(requests).toContain("/api/finance/transactions/old-txn/activity");
    expect(requests.some((url) => url.includes("targetId=old-txn"))).toBe(true);
    await click("Raise issue");
    expect(paths).toEqual(["/issues/new/transactions/old-txn"]);
  });

  it("opens source data from the transaction name without navigating or reloading", async () => {
    const paths: string[] = [];
    const requests: string[] = [];
    respond((url) => {
      requests.push(url.pathname + url.search);
      if (url.pathname === "/api/issues")
        return Response.json({ issues: [issue], nextCursor: null });
      return baseResponse(url);
    });
    await show(
      <FinanceTransactionPage
        id="old-txn"
        onNavigate={(path) => paths.push(path)}
      />,
    );
    const selectedTab = () =>
      container.querySelector('[role="tab"][aria-selected="true"]')
        ?.textContent;
    const visiblePanel = () =>
      container.querySelector('[role="tabpanel"]:not([hidden])');
    expect(selectedTab()).toBe("Issues");
    const initialRequests = [...requests];

    await click(container.querySelector(".financeTransactionName"));
    expect(selectedTab()).toBe("Source data");
    expect(visiblePanel()?.textContent).toContain("plaid-old-txn");
    expect(visiblePanel()?.textContent).not.toContain("Duplicate charge");
    expect(container.querySelector(".financeTransactionName")?.tagName).toBe(
      "BUTTON",
    );
    expect(paths).toEqual([]);
    expect(requests).toEqual(initialRequests);

    await click(container.querySelector(".financeTransactionName"));
    expect(selectedTab()).toBe("Source data");
    await click("Activity");
    expect(selectedTab()).toBe("Activity");
    await click(container.querySelector(".financeTransactionName"));
    expect(selectedTab()).toBe("Source data");
    expect(paths).toEqual([]);
    expect(requests).toEqual(initialRequests);

    // The row's other actions still navigate rather than selecting a tab.
    await click("Actions for Coffee");
    const raiseIssue = [...document.querySelectorAll('[role="menuitem"]')].find(
      (item) => item.textContent?.includes("Raise issue"),
    );
    await click(raiseIssue);
    expect(paths).toEqual(["/issues/new/transactions/old-txn"]);
  });

  it("clears a transaction's page when a save finds access gone", async () => {
    respond((url, init) => {
      if (init?.method === "PUT")
        return Response.json(
          { error: "Finance access required." },
          { status: 403 },
        );
      if (url.pathname === "/api/finance/transactions/old-txn")
        return Response.json({
          categories: [
            { id: "meals", name: "Meals", slug: "meals", transactionCount: 0 },
          ],
          source,
          transaction,
        });
      if (url.pathname === "/api/issues")
        return Response.json({ issues: [], nextCursor: null });
      return baseResponse(url);
    });
    await show(
      <FinanceTransactionPage
        id="old-txn"
        onNavigate={() => undefined}
        scope={{ organizationId: "org", userId: "person" }}
      />,
    );
    expect(container.textContent).toContain("FOOD_AND_DRINK_COFFEE");
    const select = container.querySelector<HTMLSelectElement>(
      '[aria-label="Expense category for Coffee"]',
    );
    if (!select) throw new Error("Missing category picker");
    await act(async () => {
      select.value = "meals";
      select.dispatchEvent(
        new dom.Event("change", { bubbles: true }) as unknown as Event,
      );
    });
    expect(container.textContent).not.toContain("FOOD_AND_DRINK_COFFEE");
    expect(container.textContent).toContain("Finance access required.");
  });

  it("clears a transaction's page when its activity finds access gone", async () => {
    respond((url) => {
      if (url.pathname === "/api/finance/transactions/old-txn/activity")
        return Response.json(
          { error: "Finance access required." },
          { status: 403 },
        );
      if (url.pathname === "/api/issues")
        return Response.json({ issues: [], nextCursor: null });
      return baseResponse(url);
    });
    await show(
      <FinanceTransactionPage
        id="old-txn"
        onNavigate={() => undefined}
        scope={{ organizationId: "org", userId: "person" }}
      />,
    );
    await act(async () => undefined);
    expect(container.textContent).not.toContain("FOOD_AND_DRINK_COFFEE");
    expect(container.textContent).toContain("Finance access required.");
  });

  it("clears a transaction's page when another tab signs out", async () => {
    respond((url) =>
      url.pathname === "/api/issues"
        ? Response.json({ issues: [], nextCursor: null })
        : baseResponse(url),
    );
    await show(
      <FinanceTransactionPage
        id="old-txn"
        onNavigate={() => undefined}
        scope={{ organizationId: "org", userId: "person" }}
      />,
    );
    expect(container.textContent).toContain("FOOD_AND_DRINK_COFFEE");
    const otherTab = new BroadcastChannel("balebase-finance-cleared");
    await act(async () => {
      otherTab.postMessage({ apiUrl, source: "other-tab", userId: "person" });
      await Bun.sleep(5);
    });
    otherTab.close();
    expect(container.textContent).not.toContain("FOOD_AND_DRINK_COFFEE");
  });

  it("loads a transaction once while the shell re-renders its scope", async () => {
    let loads = 0;
    respond((url) => {
      if (url.pathname === "/api/finance/transactions/old-txn") loads++;
      if (url.pathname === "/api/issues")
        return Response.json({ issues: [], nextCursor: null });
      return baseResponse(url);
    });
    // Routes build the scope anew on every render, equal by value.
    const page = () => (
      <FinanceTransactionPage
        id="old-txn"
        onNavigate={() => undefined}
        scope={{ organizationId: "org", userId: "person" }}
      />
    );
    const view = await mount(page());
    await view.render(page());
    await view.render(page());
    expect(loads).toBe(1);
  });
});

it("gives a workspace issue a Photos tab that says when it has none", async () => {
  const workspaceIssue: Issue = {
    ...issue,
    target: {
      type: "workspace",
      id: "workspace",
      itemId: null,
      label: "Workspace",
      available: true,
    },
  };
  respond((url) => {
    if (url.pathname === "/api/issues/issue-1")
      return Response.json({ issue: workspaceIssue });
    if (url.pathname === "/api/offline/issues/issue-1/images")
      return Response.json({ images: [] });
    return baseResponse(url);
  });
  await show(
    <Issues
      pathname="/issues/issue-1"
      canAccessFinance
      onNavigate={() => undefined}
    />,
  );
  const tabs = [
    ...container.querySelectorAll('[aria-label="Issue sections"] [role="tab"]'),
  ];
  expect(tabs.map((tab) => tab.textContent)).toEqual([
    "Details",
    "Photos",
    "Activity",
  ]);
  await click(tabs[1]);
  const panel = document.getElementById(
    tabs[1]?.getAttribute("aria-controls") ?? "",
  );
  expect(panel?.hidden).toBe(false);
  expect(panel?.textContent).toContain("No photos");
});

it("handles malformed issue links without a render exception", async () => {
  const requests: string[] = [];
  respond((url) => {
    requests.push(url.pathname);
    return Response.json({ error: "Issue not found." }, { status: 404 });
  });
  await show(
    <Issues
      pathname="/issues/%E0"
      canAccessFinance
      onNavigate={() => undefined}
    />,
  );
  expect(container.textContent).toContain("Issue not found.");
  expect(requests).toEqual(["/api/issues/%25E0"]);
});
