import { describe, expect, it } from "bun:test";
import type { FinanceData } from "@balebase/validators/finance";
import { act } from "react";
import { balebase } from "../balebase";
import { PageRouteProvider } from "../routing/PageRoute";
import { PageStack } from "../routing/PageStack";
import type { Route } from "../routing/route";
import { apiUrl } from "../shared/config";
import { holdTimers, installDom } from "../testing/dom";
import { IntersectionObserverFixture } from "../testing/intersectionObserver";
import { visits } from "../testing/visits";
import { financeRecordForPath } from "../workspace/workspacePaths";
import { Finance } from "./Finance";
import { syncPollMs } from "./financeConnectionActions";
import { createFinanceDomHarness, isFeed } from "./financeDomFixture";
import {
  financeData as data,
  financeDomTransaction as transaction,
} from "./financeFixture";
import { useDiscardedFinance } from "./useRevokedFinanceCleanup";

const installed = installDom({
  url: "http://localhost:5173/finance",
  globals: () => ({
    IntersectionObserver: IntersectionObserverFixture,
  }),
});
const { respond: respondFetch, window: dom } = installed;
const finance = createFinanceDomHarness(installed);
const {
  button,
  choose,
  click,
  moneyTotals,
  mount,
  mountFinance,
  openRowMenu,
  respond,
  rowNames,
} = finance;

const scope = { organizationId: "organization", userId: "person" };
/** Finance in the workspace at `route`; transaction paths name a record. */
function Workspace({ route }: { route: Route }) {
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
        pageFor={(pathname) => {
          const record = financeRecordForPath(pathname);
          return record
            ? { kept: false, name: pathname }
            : { kept: true, name: "/finance" };
        }}
        render={({ navigate, route: { pathname } }) =>
          financeRecordForPath(pathname) ? (
            <p>Record</p>
          ) : (
            <Finance
              onNavigate={navigate}
              opensByPayee={false}
              opensPeriod="allTime"
              pathname={pathname}
              scope={scope}
            />
          )
        }
      />
    </PageRouteProvider>
  );
}
const section = (route: Route) => <Workspace route={route} />;

describe("Finance cache and access", () => {
  it("shows the saved copy when the server cannot be reached, and recovers", async () => {
    let down = false;
    respond(() =>
      down
        ? Response.json({ error: "Service unavailable." }, { status: 503 })
        : Response.json(data),
    );
    const navigate = await mountFinance();
    down = true;
    // Leaving and returning to the overview reloads it.
    await navigate("/finance/categories");
    await navigate("/finance");
    expect(finance.container.textContent).toContain(
      "Showing transactions saved on this device",
    );
    expect(rowNames()).toEqual(["Coffee", "Supplies"]);
    down = false;
    await click("Retry");
    expect(finance.container.textContent).not.toContain(
      "Showing transactions saved on this device",
    );
    expect(rowNames()).toEqual(["Coffee", "Supplies"]);
  });

  it("shows the first download as loading when arriving from another Finance page", async () => {
    const download = Promise.withResolvers<void>();
    respond(async (url) => {
      if (isFeed(url)) await download.promise;
      return Response.json(data);
    });
    const navigate = await mountFinance("/finance/categories");
    await navigate("/finance");
    expect(finance.container.textContent).toContain("Loading finances");
    expect(finance.container.textContent).not.toContain(
      "No transactions imported yet",
    );
    expect(moneyTotals()).toEqual([]);
    await act(async () => download.resolve());
    expect(rowNames()).toEqual(["Coffee", "Supplies"]);
    expect(moneyTotals()).toEqual(["$0.00", "$20.00"]);
  });

  it("shows the saved copy at once, not an empty history, while a stalled refresh waits", async () => {
    let held: Promise<void> | undefined;
    respond(async (url) => {
      if (isFeed(url)) await held;
      return Response.json(data);
    });
    const navigate = await mountFinance();
    expect(rowNames()).toEqual(["Coffee", "Supplies"]);
    await navigate("/finance/categories");
    const download = Promise.withResolvers<void>();
    held = download.promise;
    // Coming back, the refresh stalls: the saved copy shows meanwhile.
    await navigate("/finance");
    expect(finance.container.textContent).not.toContain(
      "No transactions imported yet",
    );
    expect(rowNames()).toEqual(["Coffee", "Supplies"]);
    await act(async () => download.resolve());
    expect(rowNames()).toEqual(["Coffee", "Supplies"]);
  });

  it("keeps the overview's rows when a Connections action finishes after leaving", async () => {
    const sync = Promise.withResolvers<void>();
    const listing = {
      ...data,
      connections: [
        {
          id: "connection-1",
          institutionId: null,
          institutionName: "Bank",
          accountCount: 1,
          createdAt: "2026-01-01",
          errorCode: null,
          lastSyncedAt: null,
          status: "active",
          dailySync: true,
          syncStatus: null,
        },
      ],
    };
    respond(async (_url, init) => {
      if (init?.method === "POST") {
        await sync.promise;
        return Response.json({
          connection: { id: "connection-1", syncJob: { status: "succeeded" } },
          sync: { added: 0, modified: 0, removed: 0 },
        });
      }
      return Response.json(listing);
    });
    const navigate = await mountFinance("/finance/connections");
    await act(async () => button("Sync now").click());
    await navigate("/finance");
    expect(rowNames()).toEqual(["Coffee", "Supplies"]);
    // The action's closing reload uses the overview's loader, not the
    // summary-only one it started with.
    await act(async () => sync.resolve());
    expect(rowNames()).toEqual(["Coffee", "Supplies"]);
  });

  it("keeps the overview's rows when a rule save finishes after leaving", async () => {
    const save = Promise.withResolvers<void>();
    respond(async (url, init) => {
      if (url.pathname.endsWith("/categorization-rules")) {
        if (init?.method !== "POST") return Response.json({ rules: [] });
        await save.promise;
        return Response.json(
          {
            applied: 0,
            rule: {
              category: { id: "meals", name: "Meals" },
              createdAt: "2026-11-06T12:00:00.000Z",
              id: "rule-1",
              matchType: "exact",
              payeeName: "Coffee",
              owner: null,
              uncategorizedCount: 0,
            },
          },
          { status: 201 },
        );
      }
      return Response.json(data);
    });
    const navigate = await mountFinance("/finance/rules");
    const payee = finance.container.querySelector<HTMLInputElement>(
      'input[placeholder="Shell"]',
    );
    const category = [...finance.container.querySelectorAll("select")].at(-1);
    await act(async () => {
      for (const [field, value] of [
        [payee, "Coffee"],
        [category, "meals"],
      ] as const) {
        const prototype =
          field instanceof dom.HTMLSelectElement
            ? dom.HTMLSelectElement.prototype
            : dom.HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(
          field,
          value,
        );
        field?.dispatchEvent(
          new dom.Event(
            field instanceof dom.HTMLSelectElement ? "change" : "input",
            {
              bubbles: true,
            },
          ) as unknown as Event,
        );
      }
    });
    await act(async () => button("Add rule").click());
    await navigate("/finance");
    expect(rowNames()).toEqual(["Coffee", "Supplies"]);
    // The save's closing reload uses the overview's loader, not the
    // summary-only one Rules had.
    await act(async () => save.resolve());
    await act(async () => Bun.sleep(5));
    expect(rowNames()).toEqual(["Coffee", "Supplies"]);
  });

  it("stops showing transactions another tab cleared", async () => {
    let down = false;
    respond(() =>
      down
        ? Response.json({ error: "Unavailable." }, { status: 503 })
        : Response.json(data),
    );
    const scope = { organizationId: "organization", userId: "person" };
    await mount(
      <Finance
        onNavigate={() => undefined}
        pathname="/finance"
        scope={scope}
      />,
    );
    expect(rowNames()).toEqual(["Coffee", "Supplies"]);
    const otherTab = new BroadcastChannel("balebase-finance-cleared");
    const announce = (cleared: object) =>
      act(async () => {
        otherTab.postMessage({ apiUrl, source: "other-tab", ...cleared });
        await Bun.sleep(5);
      });
    // Another person's, or this person's in another organization: kept.
    await announce({ organizationId: "organization", userId: "someone-else" });
    await announce({ organizationId: "elsewhere", userId: "person" });
    await announce({ except: ["organization"], userId: "person" });
    expect(rowNames()).toEqual(["Coffee", "Supplies"]);
    // This person's here (access ended in the other tab): gone.
    await announce({ organizationId: "organization", userId: "person" });
    otherTab.close();
    expect(rowNames()).toEqual([]);
    expect(finance.container.textContent).toContain(
      "Saved transactions were cleared. Reload Finance.",
    );
    // Nor does this tab's own copy come back while Balebase is down.
    down = true;
    await click("Retry");
    expect(rowNames()).toEqual([]);
    expect(finance.container.textContent).not.toContain(
      "Showing transactions saved on this device",
    );
  });

  it("keeps Finance for Back from a record, unless its transactions were cleared meanwhile", async () => {
    respond(() => Response.json(data));
    const visit = visits("/finance");
    const view = await mount(section(visit.opened));
    await click("By payee");
    await view.render(section(visit.push("/finance/transactions/Coffee")));
    await view.render(section(visit.back()));
    expect(button("By payee").getAttribute("aria-pressed")).toBe("true");

    await view.render(section(visit.push("/finance/transactions/Coffee")));
    // Access ended while the record showed, and its page cleared the copy.
    await act(async () => balebase().financeCache.clearScope(scope));
    await view.render(section(visit.back()));
    expect(button("By payee").getAttribute("aria-pressed")).toBe("false");
  });

  it("keeps the saved copy's rows on Back while Finance's first refresh waits", async () => {
    let held: Promise<void> | undefined;
    respond(async (url) => {
      if (isFeed(url)) await held;
      return Response.json(data);
    });
    const visit = visits("/finance");
    const view = await mount(section(visit.opened));
    await view.render(section(visit.push("/finance/categories")));
    const download = Promise.withResolvers<void>();
    held = download.promise;
    // The saved copy shows while the overview's refresh stalls.
    await view.render(section(visit.push("/finance")));
    expect(rowNames()).toEqual(["Coffee", "Supplies"]);
    await view.render(section(visit.push("/finance/transactions/Coffee")));

    // Shown again, Finance loads again. Its rows stay throughout, even for
    // a moment: the page Back returns to must keep its height.
    const removed: string[] = [];
    const observer = new dom.MutationObserver((records) => {
      for (const { removedNodes } of records)
        for (const node of removedNodes) removed.push(node.textContent ?? "");
    });
    observer.observe(finance.container as never, {
      childList: true,
      subtree: true,
    });
    await view.render(section(visit.back()));
    await act(async () => undefined);
    observer.disconnect();
    expect(removed.filter((text) => text.includes("Coffee"))).toEqual([]);
    expect(rowNames()).toEqual(["Coffee", "Supplies"]);
    await act(async () => download.resolve());
    expect(rowNames()).toEqual(["Coffee", "Supplies"]);
  });

  it("discards a hidden Finance whose own load is refused after it hid", async () => {
    const feed = Promise.withResolvers<void>();
    respond(async (url) => {
      if (!isFeed(url)) return Response.json(data);
      await feed.promise;
      return Response.json(
        { error: "Finance access required." },
        { status: 403 },
      );
    });
    const visit = visits("/finance");
    const view = await mount(section(visit.opened));
    await click("By payee");
    await view.render(section(visit.push("/finance/transactions/Coffee")));
    // Hidden, Finance ignores its load, but the refusal clears the copy
    // this tab keeps in memory (no IndexedDB here).
    await act(async () => {
      feed.resolve();
      await Bun.sleep(5);
    });
    await view.render(section(visit.back()));
    expect(button("By payee").getAttribute("aria-pressed")).toBe("false");
  });

  it("stops showing transactions once the session belongs to another organization", async () => {
    let switched = false;
    respond(() =>
      Response.json(switched ? { ...data, organizationId: "elsewhere" } : data),
    );
    const scope = { organizationId: "organization", userId: "person" };
    const page = (pathname: string) => (
      <Finance onNavigate={() => undefined} pathname={pathname} scope={scope} />
    );
    const view = await mount(page("/finance"));
    expect(rowNames()).toEqual(["Coffee", "Supplies"]);
    // Another tab switched organizations; this one loads again.
    switched = true;
    await view.render(page("/finance/categories"));
    await view.render(page("/finance"));
    await act(async () => undefined);
    expect(rowNames()).toEqual([]);
    expect(finance.container.textContent).toContain(
      "The signed-in account or organization changed",
    );
  });

  it("closes Reports when another tab clears this person's finances", async () => {
    respond((url) =>
      url.pathname.endsWith("/reports/expenses")
        ? Response.json({ currencies: [], from: null, to: null })
        : Response.json(data),
    );
    await mount(
      <Finance
        onNavigate={() => undefined}
        pathname="/finance/reports"
        scope={{ organizationId: "organization", userId: "person" }}
      />,
    );
    expect(finance.container.textContent).toContain(
      "Spending by expense category",
    );
    const otherTab = new BroadcastChannel("balebase-finance-cleared");
    await act(async () => {
      otherTab.postMessage({ apiUrl, source: "other-tab", userId: "person" });
      await Bun.sleep(5);
    });
    otherTab.close();
    expect(finance.container.textContent).not.toContain(
      "Spending by expense category",
    );
  });

  it("keeps a row's new category in the saved copy", async () => {
    let category: string | null = null;
    let down = false;
    let feeds = 0;
    respond((url, init) => {
      if (init?.method === "PUT") {
        category = JSON.parse(String(init.body)).categoryId;
        return Response.json({ expenseCategoryId: category });
      }
      if (down)
        return Response.json(
          { error: "Service unavailable." },
          { status: 503 },
        );
      if (isFeed(url)) feeds++;
      return Response.json({
        ...data,
        transactions: data.transactions.map((row) =>
          row.id === "Coffee" ? { ...row, expenseCategoryId: category } : row,
        ),
      });
    });
    const navigate = await mountFinance();
    const select = finance.container.querySelector<HTMLSelectElement>(
      '[aria-label="Expense category for Coffee"]',
    );
    if (!select) throw new Error("Missing category picker");
    await act(async () => {
      select.value = "meals";
      select.dispatchEvent(
        new dom.Event("change", { bubbles: true }) as unknown as Event,
      );
    });
    // The save is followed by catching up with the change feed.
    expect(feeds).toBe(2);
    down = true;
    await navigate("/finance/categories");
    await navigate("/finance");
    expect(finance.container.textContent).toContain(
      "Showing transactions saved on this device",
    );
    expect(
      finance.container.querySelector<HTMLSelectElement>(
        '[aria-label="Expense category for Coffee"]',
      )?.value,
    ).toBe("meals");
  });

  it("clears what is shown when a save finds access gone, even if Balebase then goes down", async () => {
    let refused = false;
    respond((_url, init) => {
      if (init?.method === "PUT") {
        refused = true;
        return Response.json(
          { error: "Finance access required." },
          { status: 403 },
        );
      }
      // The reload after the refusal cannot reach Balebase.
      return refused
        ? Response.json({ error: "Service unavailable." }, { status: 503 })
        : Response.json(data);
    });
    await mountFinance();
    const select = finance.container.querySelector<HTMLSelectElement>(
      '[aria-label="Expense category for Coffee"]',
    );
    if (!select) throw new Error("Missing category picker");
    await act(async () => {
      select.value = "meals";
      select.dispatchEvent(
        new dom.Event("change", { bubbles: true }) as unknown as Event,
      );
    });
    expect(rowNames()).toEqual([]);
    expect(finance.container.textContent).toContain("Finance access required.");
  });

  it("clears what is shown when an annotation save finds access gone", async () => {
    let refused = false;
    respond((_url, init) => {
      if (init?.method === "PATCH") {
        refused = true;
        return Response.json(
          { error: "Finance access required." },
          { status: 403 },
        );
      }
      return refused
        ? Response.json({ error: "Service unavailable." }, { status: 503 })
        : Response.json(data);
    });
    await mountFinance();
    await openRowMenu("Coffee");
    await choose("Annotate");
    const form = finance.container.querySelector<HTMLFormElement>(
      '[aria-label="Annotation for Coffee"]',
    );
    if (!form) throw new Error("No annotation form");
    await act(async () =>
      form.dispatchEvent(
        new dom.Event("submit", {
          bubbles: true,
          cancelable: true,
        }) as unknown as Event,
      ),
    );
    expect(rowNames()).toEqual([]);
    expect(finance.container.textContent).toContain("Finance access required.");
  });

  async function refusedOn(page: "categories" | "reports") {
    let state: "open" | "refused" | "down" = "open";
    respond((url, init) => {
      if (state === "down")
        return Response.json({ error: "Unavailable." }, { status: 503 });
      const refusedRequest =
        url.pathname.endsWith("/reports/expenses") ||
        (url.pathname.includes("/categories") && init?.method !== "GET");
      if (state === "refused" && refusedRequest)
        return Response.json(
          { error: "Finance access required." },
          { status: 403 },
        );
      return Response.json(data);
    });
    const navigate = await mountFinance();
    expect(rowNames()).toEqual(["Coffee", "Supplies"]);
    if (page === "categories") {
      await navigate("/finance/categories");
      state = "refused";
      await click("Add common categories");
    } else {
      state = "refused";
      await navigate("/finance/reports");
    }
    // Balebase then goes down: nothing saved comes back.
    state = "down";
    await navigate("/finance");
    expect(finance.container.textContent).not.toContain(
      "Showing transactions saved on this device",
    );
    expect(rowNames()).toEqual([]);
  }

  it("keeps nothing when a Categories save finds access gone", () =>
    refusedOn("categories"));

  it("keeps nothing when Reports find access gone", () => refusedOn("reports"));

  it("forgets Finance when a Categories refusal lands after leaving the tab", async () => {
    const refusal = Promise.withResolvers<void>();
    let stalled = false;
    respond(async (url) => {
      if (url.pathname.endsWith("/categories/defaults")) {
        await refusal.promise;
        return Response.json(
          { error: "Finance access required." },
          { status: 403 },
        );
      }
      // The overview's own load never finishes.
      if (stalled) return new Promise<Response>(() => undefined);
      return Response.json(data);
    });
    const navigate = await mountFinance();
    expect(rowNames()).toEqual(["Coffee", "Supplies"]);
    await navigate("/finance/categories");
    await click("Add common categories");
    stalled = true;
    await navigate("/finance");
    await act(async () => {
      refusal.resolve();
      await Bun.sleep(5);
    });
    expect(rowNames()).toEqual([]);
    expect(finance.container.textContent).toContain("Finance access required.");
  });

  it("keeps another organization's Finance when an earlier one's save is refused", async () => {
    const refusal = Promise.withResolvers<void>();
    let organizationId = "organization";
    respond(async (url) => {
      if (url.pathname.endsWith("/categories/defaults")) {
        await refusal.promise;
        return Response.json(
          { error: "Finance access required." },
          { status: 403 },
        );
      }
      return Response.json({
        ...data,
        categories: [
          {
            id: organizationId,
            name: `${organizationId} meals`,
            slug: "meals",
            transactionCount: 0,
            transactionCountsByYear: [],
          },
        ],
        organizationId,
      });
    });
    const page = (organization: string) => (
      <Finance
        onNavigate={() => undefined}
        pathname="/finance/categories"
        scope={{ organizationId: organization, userId: "person" }}
      />
    );
    const view = await mount(page("organization"));
    await click("Add common categories");
    // The session moves to another organization while the save waits.
    organizationId = "other";
    await view.render(page("other"));
    await act(async () => Bun.sleep(5));
    expect(finance.container.textContent).toContain("other meals");
    await act(async () => {
      refusal.resolve();
      await Bun.sleep(5);
    });
    expect(finance.container.textContent).toContain("other meals");
  });

  it("keeps nothing for someone who loses access", async () => {
    let refused = false;
    respond(() =>
      refused
        ? Response.json({ error: "Finance access required." }, { status: 403 })
        : Response.json(data),
    );
    const navigate = await mountFinance();
    expect(rowNames()).toEqual(["Coffee", "Supplies"]);
    refused = true;
    await navigate("/finance/categories");
    await navigate("/finance");
    expect(finance.container.textContent).toContain("Finance access required.");
    expect(rowNames()).toEqual([]);
    expect(finance.container.textContent).not.toContain(
      "Showing transactions saved on this device",
    );
    refused = false;
    // What was kept is gone: the next load starts from the beginning.
    let fromStart = false;
    respondFetch((url) => {
      if (url.pathname.endsWith("/transactions/changes"))
        fromStart = !url.searchParams.has("cursor");
      return url.pathname.endsWith("/transactions/changes")
        ? Response.json({
            cursor: "0",
            more: false,
            organizationId: "organization",
            userId: "person",
            removedIds: [],
            reset: false,
            transactions: data.transactions,
          })
        : Response.json(data);
    });
    await click("Retry");
    expect(fromStart).toBe(true);
  });

  it("shows retry when the first load fails and a useful empty state on success", async () => {
    let failed = true;
    respond(() =>
      failed
        ? Response.json({ error: "Could not load finances." }, { status: 503 })
        : Response.json(data),
    );
    await mountFinance();
    expect(finance.container.textContent).toContain("Could not load finances.");
    expect(rowNames()).toEqual([]);
    failed = false;
    await click("Retry");
    expect(rowNames()).toEqual(["Coffee", "Supplies"]);
    await click("Previous year");
    expect(finance.container.textContent).toContain(
      "No transactions match these filters",
    );
    expect(finance.container.textContent).not.toContain(
      "No transactions imported yet",
    );
    expect(button("Previous year").getAttribute("aria-pressed")).toBe("true");
  });
});

describe("Finance sync polling", () => {
  it("clears what is shown when sync polling finds access gone", async () => {
    using polls = holdTimers(syncPollMs);
    respond((url) =>
      url.pathname.endsWith("/sync-status")
        ? Response.json({ error: "Finance access required." }, { status: 403 })
        : Response.json({
            ...data,
            connections: [
              {
                id: "connection-1",
                institutionId: null,
                institutionName: "Bank",
                accountCount: 1,
                createdAt: "2026-01-01",
                errorCode: null,
                lastSyncedAt: null,
                status: "active",
                dailySync: true,
                syncStatus: "running",
              },
            ],
          }),
    );
    await mountFinance();
    expect(rowNames()).toEqual(["Coffee", "Supplies"]);
    await polls.fire();
    expect(rowNames()).toEqual([]);
    expect(finance.container.textContent).toContain("Finance access required.");
  });

  it("polls a running bank sync and catches up once it finishes", async () => {
    using polls = holdTimers(syncPollMs);
    let feedRequests = 0;
    let statusRequests = 0;
    let finished = false;
    const listing: FinanceData = {
      ...data,
      connections: [
        {
          id: "connection-1",
          institutionId: null,
          institutionName: "Bank",
          accountCount: 1,
          createdAt: "2026-01-01",
          errorCode: null,
          lastSyncedAt: null,
          status: "active",
          dailySync: true,
          syncStatus: "running",
        },
      ],
    };
    respond((url) => {
      if (url.pathname.endsWith("/sync-status")) {
        statusRequests++;
        return Response.json({
          connection: {
            syncJob: { status: finished ? "succeeded" : "running" },
          },
        });
      }
      if (isFeed(url)) feedRequests++;
      return Response.json(
        finished
          ? {
              ...listing,
              connections: [],
              transactions: [...data.transactions, transaction("New expense")],
            }
          : listing,
      );
    });
    await mountFinance();
    expect(feedRequests).toBe(1);
    await polls.fire();
    expect(statusRequests).toBe(1);
    expect(feedRequests).toBe(1);
    expect(rowNames()).toEqual(["Coffee", "Supplies"]);
    finished = true;
    await polls.fire();
    expect(feedRequests).toBe(2);
    expect(rowNames()).toEqual(["Coffee", "Supplies", "New expense"]);
  });
});
