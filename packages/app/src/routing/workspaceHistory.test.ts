import { afterEach, describe, expect, it } from "bun:test";
import {
  addNavigationGuard,
  addWorkspaceGuard,
} from "../workspace/navigationGuard";
import type { Route } from "./route";
import { createWorkspaceNavigation } from "./workspaceHistory";

/**
 * Just enough of a browser for the workspace's history handling. Like a real
 * one, `history.go` moves later and then fires popstate.
 */
function fakeBrowser(earlier: string[] = [], origin = "https://app.test") {
  // Earlier entries were not created by the workspace, so they carry no state.
  const entries: { path: string; state: unknown }[] = [
    ...earlier.map((path) => ({ path, state: null })),
    { path: "/", state: null },
  ];
  let index = entries.length - 1;
  const listeners = new Set<(event: PopStateEvent) => void>();
  const current = () => entries[index] as { path: string; state: unknown };
  const browser = {
    addEventListener: (
      _type: string,
      listener: (event: PopStateEvent) => void,
    ) => listeners.add(listener),
    history: {
      get length() {
        return entries.length;
      },
      get state() {
        return current().state;
      },
      go(delta: number) {
        const target = index + delta;
        if (target < 0 || target >= entries.length) return;
        setTimeout(() => {
          index = target;
          for (const listener of listeners) {
            listener({ state: current().state } as PopStateEvent);
          }
        }, 0);
      },
      pushState(state: unknown, _title: string, path: string) {
        entries.splice(index + 1);
        entries.push({ path, state });
        index += 1;
      },
      replaceState(state: unknown, _title: string, path?: string) {
        entries[index] = { path: path ?? current().path, state };
      },
    },
    location: {
      get href() {
        return `${origin}${current().path}`;
      },
      origin,
      get pathname() {
        return new URL(current().path, "https://app.test").pathname;
      },
      get search() {
        return new URL(current().path, "https://app.test").search;
      },
    },
    removeEventListener: (
      _type: string,
      listener: (event: PopStateEvent) => void,
    ) => listeners.delete(listener),
  };
  return browser as unknown as Window;
}

const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));
/**
 * Lets every move that follows from the last one land. Each takes one task, so
 * this counts tasks: a fixed wait can be too short on a busy machine.
 */
async function settle() {
  for (let task = 0; task < 10; task += 1) await nextTask();
}
const removals: (() => void)[] = [];

afterEach(() => {
  for (const remove of removals.splice(0)) remove();
});

describe("workspace navigation", () => {
  it("navigates within the native bundle but refuses other opaque origins", () => {
    const browser = fakeBrowser([], "capacitor://localhost");
    const pages: string[] = [];
    const navigation = createWorkspaceNavigation(browser, ({ pathname }) =>
      pages.push(pathname),
    );
    navigation.navigate("/activity");
    expect(pages).toEqual(["/activity"]);
    navigation.navigate("capacitor://attacker.test/library");
    navigation.navigate("custom://localhost/library");
    expect(pages).toEqual(["/activity"]);
    navigation.dispose();
  });

  it("names each entry for good, though Back and a new link reuse its position", async () => {
    const browser = fakeBrowser();
    const entry = () =>
      Reflect.get(Object(browser.history.state), "workspaceEntry");
    const navigation = createWorkspaceNavigation(browser, () => undefined);
    const first = entry();
    expect(first).toBeString();
    navigation.navigate("/finance/transactions/a");
    const record = entry();
    browser.history.go(-1);
    await nextTask();
    expect(entry()).toBe(first);
    navigation.navigate("/finance");
    expect(new Set([first, record, entry()]).size).toBe(3);
    navigation.dispose();
  });

  it("gives each move's route, and keeps the entry it replaces the address of", () => {
    const browser = fakeBrowser();
    const routes: Route[] = [];
    const navigation = createWorkspaceNavigation(browser, (route) =>
      routes.push(route),
    );
    removals.push(addNavigationGuard(async () => false));
    // The page and its unsaved work stay, so no guard is asked.
    navigation.navigate("/?q=roof", { replace: true });
    removals.pop()?.();
    navigation.navigate("/issues?status=open");
    navigation.navigate("/library", { replace: true });
    expect(browser.history.length).toBe(2);
    expect(
      routes.map(({ pathname, position, search, via }) => [
        via,
        position,
        `${pathname}${search}`,
      ]),
    ).toEqual([
      ["replace", 0, "/?q=roof"],
      ["push", 1, "/issues?status=open"],
      ["replace", 1, "/library"],
    ]);
    const [refined, pushed, replaced] = routes;
    expect(pushed?.entry).not.toBe(refined?.entry ?? "");
    expect(replaced?.entry).toBe(pushed?.entry ?? "");
    navigation.dispose();
  });

  it("steps back by the whole address, where a page's query matters", async () => {
    const browser = fakeBrowser();
    const navigation = createWorkspaceNavigation(browser, () => {});
    navigation.navigate("/finance?payee=Shell");
    navigation.navigate("/finance/transactions/t1");
    const asked: string[] = [];
    const listing = (query: string) => (pathname: string, search: string) => {
      asked.push(`${pathname}${search}`);
      return search === query;
    };
    expect(navigation.stepBack(listing(""))).toBe(false);
    expect(navigation.stepBack(listing("?payee=Shell"))).toBe(true);
    await settle();
    expect(asked).toEqual(["/finance?payee=Shell", "/finance?payee=Shell"]);
    expect(browser.location.search).toBe("?payee=Shell");
    navigation.dispose();
  });

  it("steps back only to an entry the caller accepts", async () => {
    const browser = fakeBrowser();
    const pages: string[] = [];
    const navigation = createWorkspaceNavigation(browser, ({ pathname }) =>
      pages.push(pathname),
    );
    const toIssues = () =>
      navigation.stepBack((pathname) => pathname === "/issues");
    // Nothing was opened from anywhere yet.
    expect(toIssues()).toBe(false);
    navigation.navigate("/issues?q=roof");
    navigation.navigate("/issues/1");
    expect(navigation.stepBack((pathname) => pathname === "/library")).toBe(
      false,
    );
    expect(toIssues()).toBe(true);
    await settle();
    expect(browser.location.href).toBe("https://app.test/issues?q=roof");
    expect(pages).toEqual(["/issues", "/issues/1", "/issues"]);
    expect(browser.history.length).toBe(3);
    navigation.dispose();
  });

  it("goes back once for a back link clicked twice", async () => {
    const browser = fakeBrowser();
    const navigation = createWorkspaceNavigation(browser, () => undefined);
    navigation.navigate("/issues");
    navigation.navigate("/issues/1");
    const toIssues = () =>
      navigation.stepBack((pathname) => pathname === "/issues");
    expect([toIssues(), toIssues()]).toEqual([true, true]);
    await settle();
    expect(browser.location.pathname).toBe("/issues");
    // And again from the next record.
    navigation.navigate("/issues/2");
    expect(toIssues()).toBe(true);
    await settle();
    expect(browser.location.pathname).toBe("/issues");
    navigation.dispose();
  });

  it("says when a page was left with its unsaved work given up", async () => {
    const browser = fakeBrowser();
    const abandoned: boolean[] = [];
    const navigation = createWorkspaceNavigation(browser, (route) =>
      abandoned.push(route.abandoned),
    );
    navigation.navigate("/issues");
    removals.push(addNavigationGuard(async () => true));
    navigation.navigate("/library");
    await settle();
    browser.history.go(-1);
    await settle();
    await settle();
    expect(browser.location.pathname).toBe("/issues");
    expect(abandoned).toEqual([false, true, true]);
    navigation.dispose();
  });

  it("remembers the scroll of the entry it leaves, before the next one shows", async () => {
    const browser = fakeBrowser();
    const events: string[] = [];
    const entries = new Map<string, string>();
    const named = (entry: string) => entries.get(entry) ?? "/";
    const navigation = createWorkspaceNavigation(
      browser,
      ({ entry, pathname }) => {
        entries.set(entry, pathname);
        events.push(`show ${pathname}`);
      },
      {
        attach: () => () => undefined,
        leave: (entry) => void events.push(`leave ${named(entry)}`),
      },
    );
    navigation.navigate("/finance");
    navigation.navigate("/finance/reports");
    browser.history.go(-1);
    await settle();
    expect(events).toEqual([
      "leave /",
      "show /finance",
      "leave /finance",
      "show /finance/reports",
      "leave /finance/reports",
      "show /finance",
    ]);
    navigation.dispose();
  });

  it("follows a link approved while a Back is still being undone", async () => {
    const browser = fakeBrowser();
    const pages: string[] = [];
    const navigation = createWorkspaceNavigation(browser, ({ pathname }) =>
      pages.push(pathname),
    );
    navigation.navigate("/activity");
    navigation.navigate("/contracts/templates/t1");

    let answer: (allowed: boolean) => void = () => {};
    removals.push(
      addNavigationGuard(
        () =>
          new Promise<boolean>((resolve) => {
            answer = resolve;
          }),
      ),
    );
    navigation.navigate("/library");
    // Back while the guard asks; once handled, the workspace starts undoing it.
    browser.history.go(-1);
    await nextTask();
    // The link is approved before that undo lands.
    answer(true);
    await settle();

    expect(browser.location.pathname).toBe("/library");
    expect(pages).toEqual(["/activity", "/contracts/templates/t1", "/library"]);
    expect(browser.history.length).toBe(4);
    navigation.dispose();
  });

  it("replays a guarded multi-entry Back onto the entry chosen", async () => {
    const browser = fakeBrowser(["/welcome"]);
    const pages: string[] = [];
    const navigation = createWorkspaceNavigation(browser, ({ pathname }) =>
      pages.push(pathname),
    );
    navigation.navigate("/activity");
    navigation.navigate("/contracts/templates/t1");
    removals.push(addNavigationGuard(async () => true));

    // Back three entries at once, past the workspace's first entry.
    browser.history.go(-3);
    await settle();
    expect(browser.location.pathname).toBe("/welcome");
    expect(pages.at(-1)).toBe("/welcome");

    // The workspace knows where it is: Forward lands on its first entry.
    browser.history.go(1);
    await settle();
    expect(browser.location.pathname).toBe("/");
    expect(pages.at(-1)).toBe("/");
    navigation.dispose();
  });

  /** A guard whose answers the test gives one question at a time. */
  function askedGuard() {
    const answers: ((allowed: boolean) => void)[] = [];
    removals.push(
      addNavigationGuard(
        () => new Promise<boolean>((resolve) => answers.push(resolve)),
      ),
    );
    return (allowed: boolean) => answers.shift()?.(allowed);
  }

  async function onTemplate() {
    const browser = fakeBrowser();
    const pages: string[] = [];
    const navigation = createWorkspaceNavigation(browser, ({ pathname }) =>
      pages.push(pathname),
    );
    navigation.navigate("/activity");
    navigation.navigate("/contracts/templates/t1");
    const answer = askedGuard();
    // Back while unsaved work makes the guard ask...
    browser.history.go(-1);
    await settle();
    // ...and a deletion finishing meanwhile redirects to the list.
    navigation.navigate("/contracts/templates");
    return { answer, browser, navigation, pages };
  }

  it("follows a redirect made while the guard asked, once the person stays", async () => {
    const { answer, browser, navigation, pages } = await onTemplate();
    answer(false);
    await settle();
    // The redirect is a navigation too, so the still-dirty page asks again.
    answer(true);
    await settle();
    expect(browser.location.pathname).toBe("/contracts/templates");
    expect(pages.at(-1)).toBe("/contracts/templates");
    navigation.dispose();
  });

  it("drops that redirect when the person leaves with Back instead", async () => {
    const { answer, browser, navigation, pages } = await onTemplate();
    answer(true);
    await settle();
    await settle();
    expect(browser.location.pathname).toBe("/activity");
    expect(pages.at(-1)).toBe("/activity");
    navigation.dispose();
  });

  it("does not ask about background saves within the workspace", async () => {
    const browser = fakeBrowser();
    removals.push(addWorkspaceGuard(() => false));
    const navigation = createWorkspaceNavigation(browser, () => undefined);
    navigation.navigate("/activity");
    await settle();
    expect(browser.location.pathname).toBe("/activity");
    navigation.dispose();
  });
});
