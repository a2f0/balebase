import { afterEach, describe, expect, it } from "bun:test";
import {
  addNavigationGuard,
  addWorkspaceGuard,
  canLeaveWorkspace,
  createWorkspaceNavigation,
  guardWorkspaceChange,
} from "./navigationGuard";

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
      replaceState(state: unknown) {
        entries[index] = { ...current(), state };
      },
    },
    location: {
      get href() {
        return `${origin}${current().path}`;
      },
      origin,
      get pathname() {
        return current().path;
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
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
/** Waits for a move of several steps, however slowly a busy machine takes it. */
async function until(arrived: () => boolean) {
  for (let turn = 0; turn < 200 && !arrived(); turn++) await settle();
}
const removals: (() => void)[] = [];

afterEach(() => {
  for (const remove of removals.splice(0)) remove();
});

describe("workspace navigation", () => {
  it("navigates within the native bundle but refuses other opaque origins", () => {
    const browser = fakeBrowser([], "capacitor://localhost");
    const pages: string[] = [];
    const navigation = createWorkspaceNavigation(browser, (path) =>
      pages.push(path),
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

  it("follows a link approved while a Back is still being undone", async () => {
    const browser = fakeBrowser();
    const pages: string[] = [];
    const navigation = createWorkspaceNavigation(browser, (path) =>
      pages.push(path),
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
    const navigation = createWorkspaceNavigation(browser, (path) =>
      pages.push(path),
    );
    navigation.navigate("/activity");
    navigation.navigate("/contracts/templates/t1");
    removals.push(addNavigationGuard(async () => true));

    // Back three entries at once, past the workspace's first entry.
    browser.history.go(-3);
    await until(() => pages.at(-1) === "/welcome");
    expect(browser.location.pathname).toBe("/welcome");
    expect(pages.at(-1)).toBe("/welcome");

    // The workspace knows where it is: Forward lands on its first entry.
    browser.history.go(1);
    await until(() => pages.at(-1) === "/");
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
    const navigation = createWorkspaceNavigation(browser, (path) =>
      pages.push(path),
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
});

describe("changing account or organization", () => {
  /** Runs a change past both kinds of guard; returns what happened. */
  async function change(workspaceAnswer: boolean, editorAnswer: boolean) {
    const order: string[] = [];
    removals.push(
      addNavigationGuard(() => {
        order.push("editor");
        return editorAnswer;
      }),
      addWorkspaceGuard(async () => {
        await settle();
        order.push("saves");
        return workspaceAnswer;
      }),
    );
    await guardWorkspaceChange(async () => {
      order.push("changed");
    })();
    return order;
  }

  it("waits for background saves, then asks about what an editor holds", async () => {
    expect(await change(true, true)).toEqual(["saves", "editor", "changed"]);
  });

  it("stays when saves are to be kept", async () => {
    expect(await change(false, true)).toEqual(["saves"]);
  });

  it("stays when an editor's work is to be kept", async () => {
    expect(await change(true, false)).toEqual(["saves", "editor"]);
  });

  it("asks once for changes that overlap", async () => {
    let asked = 0;
    removals.push(
      addWorkspaceGuard(async () => {
        asked++;
        await settle();
        return true;
      }),
    );
    expect(
      await Promise.all([canLeaveWorkspace(), canLeaveWorkspace()]),
    ).toEqual([true, true]);
    expect(asked).toBe(1);
    await canLeaveWorkspace();
    expect(asked).toBe(2);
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
