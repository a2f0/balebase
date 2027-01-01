import { beforeEach, describe, expect, it } from "bun:test";
import { DialogHost } from "@balebase/ui/react";
import { act } from "react";
import { balebase } from "../balebase";
import type { Route } from "../routing/route";
import { installDom } from "../testing/dom";
import { IntersectionObserverFixture } from "../testing/intersectionObserver";
import { visits } from "../testing/visits";
import {
  canLeaveWorkspace,
  guardWorkspaceChange,
} from "../workspace/navigationGuard";
import { CategoryQueue, categorySaved } from "./categoryQueue";
import { Finance } from "./Finance";
import { FinanceTransactionPage } from "./FinanceTransactionPage";
import { createFinanceDomHarness, isFeed } from "./financeDomFixture";
import { financeData, financeDomTransaction } from "./financeFixture";
import { FinanceWorkspace } from "./financeWorkspaceFixture";

const installed = installDom({
  url: "http://localhost:5173/finance",
  globals: () => ({ IntersectionObserver: IntersectionObserverFixture }),
});
const { window: dom } = installed;
const finance = createFinanceDomHarness(installed);
const { click, mount, mountFinance, respond } = finance;

const scope = { organizationId: "organization", userId: "person" };
const categories = ["Meals", "Travel"].map((name) => ({
  id: name.toLowerCase(),
  name,
  slug: name.toLowerCase(),
  transactionCount: 0,
  transactionCountsByYear: [],
}));
const rows = ["Coffee", "Lunch", "Supplies", "Taxi"].map((id) =>
  financeDomTransaction(id),
);

interface Save {
  answer: (status?: number) => Promise<void>;
  categoryId: string | null;
  transactionIds: string[];
}

/** A server that keeps what it saves, answering each save when told to. */
let stored: Map<string, string | null>;
let deleted: Set<string>;
let saves: Save[];
let loads: number;
let rules: number;
let feedDown: boolean;
let feedHeld: Promise<void> | undefined;

beforeEach(async () => {
  stored = new Map();
  deleted = new Set();
  saves = [];
  loads = 0;
  rules = 0;
  feedDown = false;
  feedHeld = undefined;
  await balebase().financeCache.clearScope(scope);
  respond(async (url, init) => {
    if (init?.method === "PUT") {
      const { promise, resolve } = Promise.withResolvers<number>();
      const input = JSON.parse(String(init.body));
      // A transaction's own page saves it alone, naming it in the path.
      const body = {
        transactionIds: [url.pathname.split("/").at(-2)],
        ...input,
      };
      saves.push({
        ...body,
        answer: (status = 200) =>
          act(async () => {
            resolve(status);
            await Bun.sleep(1);
          }),
      });
      const status = await promise;
      if (status !== 200)
        return Response.json({ error: "Could not save." }, { status });
      for (const id of body.transactionIds) stored.set(id, body.categoryId);
      return Response.json(body);
    }
    if (init?.method === "POST") {
      rules++;
      return Response.json({ error: "Not now." }, { status: 409 });
    }
    if (url.pathname.endsWith("/issues"))
      return Response.json({ issues: [], nextCursor: null });
    const transactions = rows
      .filter(({ id }) => !deleted.has(id))
      .map((row) => ({
        ...row,
        expenseCategoryId: stored.get(row.id) ?? null,
      }));
    const opened = transactions.find(({ id }) =>
      url.pathname.endsWith(`/transactions/${id}`),
    );
    if (opened)
      return Response.json({ categories, source: {}, transaction: opened });
    const listing = Response.json({ ...financeData, categories, transactions });
    if (isFeed(url)) {
      loads++;
      if (feedDown)
        return Response.json({ error: "Unavailable." }, { status: 503 });
      await feedHeld;
    }
    return listing;
  });
});

function picker(name: string) {
  const select = finance.container.querySelector<HTMLSelectElement>(
    `[aria-label="Expense category for ${name}"]`,
  );
  if (!select) throw new Error(`Missing category picker: ${name}`);
  return select;
}

async function pick(name: string, categoryId: string) {
  await choose(picker(name), categoryId);
}

async function choose(select: HTMLSelectElement, categoryId: string) {
  expect(select.disabled).toBe(false);
  await act(async () => {
    select.value = categoryId;
    select.dispatchEvent(
      new dom.Event("change", { bubbles: true }) as unknown as Event,
    );
  });
}

const shown = () => rows.map(({ id }) => picker(id).value);
const sent = () =>
  saves.map(({ categoryId, transactionIds }) => [categoryId, transactionIds]);
const save = (index: number) => {
  const found = saves[index];
  if (!found) throw new Error(`No save ${index}`);
  return found;
};

/** Whether closing the tab now would warn. */
function warnsOnClose() {
  const event = new dom.Event("beforeunload", { cancelable: true });
  dom.dispatchEvent(event);
  return event.defaultPrevented;
}

const scoped = (
  <Finance
    onNavigate={() => undefined}
    pathname="/finance"
    scope={scope}
    search=""
  />
);

describe("Categorizing in the background", () => {
  it("takes more changes while one saves, then reads Finance again once", async () => {
    await mountFinance();
    const before = loads;
    await pick("Coffee", "meals");
    await pick("Lunch", "meals");
    await pick("Taxi", "travel");
    await pick("Supplies", "meals");
    expect(shown()).toEqual(["meals", "meals", "meals", "travel"]);
    expect(sent()).toEqual([["meals", ["Coffee"]]]);

    await save(0).answer();
    await save(1).answer();
    expect(loads).toBe(before);
    await save(2).answer();
    expect(sent()).toEqual([
      ["meals", ["Coffee"]],
      ["meals", ["Lunch", "Supplies"]],
      ["travel", ["Taxi"]],
    ]);
    expect(loads).toBe(before + 1);
    expect(shown()).toEqual(["meals", "meals", "meals", "travel"]);
  });

  it("sends only a row's latest choice, after the one being saved", async () => {
    await mountFinance();
    await pick("Coffee", "meals");
    await pick("Coffee", "");
    await pick("Coffee", "travel");
    await save(0).answer();
    await save(1).answer();
    expect(sent()).toEqual([
      ["meals", ["Coffee"]],
      ["travel", ["Coffee"]],
    ]);
    expect(stored.get("Coffee")).toBe("travel");
    expect(picker("Coffee").value).toBe("travel");
  });

  it("keeps a saved row's category while Finance is read again", async () => {
    await mountFinance();
    const held = Promise.withResolvers<void>();
    feedHeld = held.promise;
    await pick("Coffee", "meals");
    await save(0).answer();
    expect(picker("Coffee").value).toBe("meals");
    // Chosen during the reload, which does not have it.
    await pick("Lunch", "travel");
    await act(async () => held.resolve());
    expect(shown()).toEqual(["meals", "travel", "", ""]);
    await save(1).answer();
    expect(shown()).toEqual(["meals", "travel", "", ""]);
  });

  it("puts back only the rows whose save failed", async () => {
    await mountFinance();
    await pick("Coffee", "meals");
    await pick("Taxi", "travel");
    await save(0).answer(500);
    await save(1).answer();
    expect(shown()).toEqual(["", "", "", "travel"]);
    expect(finance.container.textContent).toContain(
      "Could not save.Category not saved for Coffee.",
    );
    // Choosing again settles it.
    await pick("Coffee", "travel");
    expect(finance.container.textContent).not.toContain("Could not save.");
    await save(2).answer();
    expect(shown()).toEqual(["travel", "", "", "travel"]);
  });

  it("goes on after leaving Finance, warning on close until it is done", async () => {
    const view = await mount(scoped);
    expect(warnsOnClose()).toBe(false);
    await pick("Coffee", "meals");
    await pick("Taxi", "travel");
    await view.render(<p>Inbox</p>);
    expect(warnsOnClose()).toBe(true);
    await save(0).answer();
    // Back before the second change saved, which still shows.
    await view.render(scoped);
    expect(shown()).toEqual(["meals", "", "", "travel"]);
    await save(1).answer();
    expect(warnsOnClose()).toBe(false);
    expect(Object.fromEntries(stored)).toEqual({
      Coffee: "meals",
      Taxi: "travel",
    });
  });

  it("finishes before the organization changes or a record opens", async () => {
    await mount(scoped);
    await pick("Coffee", "meals");
    const done: string[] = [];
    const changed = guardWorkspaceChange(async () => {
      done.push("organization");
    })();
    const coffee = categorySaved(scope, "Coffee").then(() =>
      done.push("Coffee"),
    );
    // A record whose category is not changing opens at once.
    await categorySaved(scope, "Taxi");
    await act(async () => Bun.sleep(5));
    expect(done).toEqual([]);
    const held = Promise.withResolvers<void>();
    feedHeld = held.promise;
    await save(0).answer();
    await coffee;
    // The reload that follows still belongs to this organization.
    expect(done).toEqual(["Coffee"]);
    await act(async () => held.resolve());
    await changed;
    expect(done).toEqual(["Coffee", "organization"]);
  });

  it("holds an organization change begun during the reload after a save", async () => {
    await mount(scoped);
    await pick("Coffee", "meals");
    const held = Promise.withResolvers<void>();
    feedHeld = held.promise;
    await save(0).answer();
    let left = false;
    const changing = guardWorkspaceChange(async () => {
      left = true;
    })();
    await act(async () => Bun.sleep(5));
    expect(left).toBe(false);
    // Everything saved, so closing the tab loses nothing.
    expect(warnsOnClose()).toBe(false);
    await act(async () => held.resolve());
    await changing;
    expect(left).toBe(true);
  });

  it("keeps a saved row's category when reading Finance again fails", async () => {
    await mountFinance();
    feedDown = true;
    await pick("Coffee", "meals");
    await save(0).answer();
    expect(picker("Coffee").value).toBe("meals");
    feedDown = false;
    await pick("Lunch", "travel");
    await save(1).answer();
    expect(shown()).toEqual(["meals", "travel", "", ""]);
  });

  it("holds a note, but not categories, while newer data loads", async () => {
    await mountFinance();
    await finance.openRowMenu("Lunch");
    await finance.choose("Annotate");
    const saveNote = () => finance.button("Save annotation").disabled;
    expect(saveNote()).toBe(false);
    const held = Promise.withResolvers<void>();
    feedHeld = held.promise;
    await pick("Coffee", "meals");
    await save(0).answer();
    expect(saveNote()).toBe(true);
    expect(picker("Taxi").disabled).toBe(false);
    await act(async () => held.resolve());
    expect(saveNote()).toBe(false);
  });

  it("sends a category that only an older copy seems to have", async () => {
    const queue = new CategoryQueue();
    queue.choose(rows.slice(0, 1), null);
    expect(saves).toHaveLength(0);
    queue.choose(rows.slice(0, 1), null, false);
    expect(sent()).toEqual([[null, ["Coffee"]]]);
    await save(0).answer();
  });

  it("tells whether what it was sending saved", async () => {
    const queue = new CategoryQueue();
    queue.choose(rows.slice(0, 1), "meals");
    const first = queue.finished();
    await save(0).answer();
    expect(await first).toBe(true);
    queue.choose(rows.slice(1, 2), "meals");
    const second = queue.finished();
    queue.clear();
    expect(await second).toBe(false);
    // Nothing was waiting to be told of the changes given up before.
    expect(await queue.finished()).toBe(true);
  });

  it("names failed rows, and retries those still there", async () => {
    await mountFinance();
    await pick("Coffee", "meals");
    await pick("Lunch", "travel");
    await pick("Supplies", "travel");
    await pick("Taxi", "travel");
    await save(0).answer(500);
    await save(1).answer(500);
    expect(finance.container.textContent).toContain(
      "Category not saved for Coffee, Lunch, and 2 more.",
    );
    // Deleted with its bank's data; the next read no longer has it.
    deleted.add("Coffee");
    await pick("Taxi", "meals");
    await save(2).answer();
    expect(finance.container.textContent).toContain(
      "Category not saved for Lunch and Supplies.",
    );
    await click("Retry");
    await save(3).answer();
    expect(sent().slice(2)).toEqual([
      ["meals", ["Taxi"]],
      ["travel", ["Lunch", "Supplies"]],
    ]);
  });

  for (const answer of ["Keep editing", "Discard changes"]) {
    it(`asks before leaving changes that will not save in time: ${answer}`, async () => {
      await mount(<DialogHost />);
      const queue = new CategoryQueue(1);
      queue.choose(rows.slice(0, 1), "meals");
      queue.choose(rows.slice(3), "travel");
      let left = false;
      const changing = guardWorkspaceChange(async () => {
        left = true;
      })();
      await act(async () => Bun.sleep(10));
      const button = [...document.querySelectorAll("button")].find(
        ({ textContent }) => textContent === answer,
      );
      if (!button) throw new Error(`Missing ${answer}`);
      await act(async () => button.click());
      await act(async () => changing);
      expect(left).toBe(answer === "Discard changes");
      await save(0).answer();
      // Kept, the rest still saves; discarded, it is never sent.
      expect(saves).toHaveLength(left ? 1 : 2);
      await saves[1]?.answer();
      expect(warnsOnClose()).toBe(false);
    });
  }

  it("still warns about a change that failed after leaving Finance", async () => {
    const view = await mount(scoped);
    await pick("Coffee", "meals");
    await view.render(<p>Inbox</p>);
    await save(0).answer(500);
    expect(warnsOnClose()).toBe(true);
    await view.render(scoped);
    await click("Dismiss");
    expect(warnsOnClose()).toBe(false);
  });

  it("ends a queue only its page could return to along with the page", async () => {
    const view = await mount(
      <Finance onNavigate={() => undefined} pathname="/finance" search="" />,
    );
    await pick("Coffee", "meals");
    await save(0).answer(500);
    expect(warnsOnClose()).toBe(true);
    await view.render(<p>Inbox</p>);
    expect(warnsOnClose()).toBe(false);
    expect(await canLeaveWorkspace()).toBe(true);
  });

  it("ignores a refusal of a save given up on", async () => {
    await mount(scoped);
    await pick("Coffee", "meals");
    await act(async () => balebase().financeCache.clearScope(scope));
    await pick("Taxi", "travel");
    await save(0).answer(403);
    expect(shown()).toEqual(["", "", "", "travel"]);
    await save(1).answer();
    expect(stored.get("Taxi")).toBe("travel");
  });

  it("drops what waits once this person's finances are cleared", async () => {
    await mount(scoped);
    await pick("Coffee", "meals");
    await pick("Taxi", "travel");
    await act(async () => balebase().financeCache.clearScope(scope));
    await save(0).answer();
    expect(sent()).toEqual([["meals", ["Coffee"]]]);
    expect(warnsOnClose()).toBe(false);
  });

  it("shows a category saved later on the transaction's own page", async () => {
    const visit = visits("/finance");
    const at = (route: Route) => (
      <FinanceWorkspace
        record={
          <FinanceTransactionPage
            id="Coffee"
            onNavigate={() => undefined}
            scope={scope}
          />
        }
        route={route}
        scope={scope}
      />
    );
    const view = await mount(at(visit.opened));
    await pick("Coffee", "meals");
    await view.render(at(visit.push("/finance/transactions/Coffee")));
    await save(0).answer();
    await act(async () => Bun.sleep(5));
    const pickers = finance.container.querySelectorAll<HTMLSelectElement>(
      '[aria-label="Expense category for Coffee"]',
    );
    // The page's own, after the list hidden beneath it.
    const own = pickers[pickers.length - 1];
    if (!own) throw new Error("Missing the page's category picker");
    expect(own.value).toBe("meals");
    await choose(own, "travel");
    await save(1).answer();
    await act(async () => Bun.sleep(5));
    expect(stored.get("Coffee")).toBe("travel");

    // Back on the list, before and after it is read again.
    const held = Promise.withResolvers<void>();
    feedHeld = held.promise;
    await view.render(at(visit.back()));
    expect(picker("Coffee").value).toBe("travel");
    await act(async () => held.resolve());
    expect(picker("Coffee").value).toBe("travel");
  });

  for (const status of [200, 500]) {
    const outcome = status === 200 ? "have saved" : "did not fail";
    it(`creates a rule only if earlier changes ${outcome}`, async () => {
      await mountFinance();
      await pick("Coffee", "meals");
      await click("By payee");
      await finance.openRowMenu("Taxi");
      await finance.choose("Create rule…");
      const form = finance.container.querySelector("form.financePayeeAction");
      const select = form?.querySelector<HTMLSelectElement>(
        "select:has(option[value='meals'])",
      );
      if (!select) throw new Error("Missing rule category");
      await choose(select, "meals");
      await click("Create rule");
      expect(rules).toBe(0);
      await save(0).answer(status);
      expect(rules).toBe(status === 200 ? 1 : 0);
      expect(
        finance.container.textContent?.includes(
          "Not done: some category changes were not saved.",
        ),
      ).toBe(status !== 200);
    });
  }
});
