import { describe, expect, it } from "bun:test";
import { createScrollMemory } from "./scrollMemory";

/** A window `height` tall at most, which grows as a page loads. */
function fakeWindow(height: number, stored = new Map<string, string>()) {
  const page = { height, top: 0 };
  const listeners = new Map<string, Set<() => void>>();
  const observers = new Set<() => void>();
  const timers = new Set<() => void>();
  const listenersOf = (type: string) => {
    const existing = listeners.get(type) ?? new Set();
    listeners.set(type, existing);
    return existing;
  };
  class ResizeObserver {
    readonly #changed: () => void;
    constructor(changed: () => void) {
      this.#changed = changed;
    }
    observe() {
      observers.add(this.#changed);
    }
    disconnect() {
      observers.delete(this.#changed);
    }
  }
  const browser = {
    addEventListener: (type: string, listener: () => void) =>
      listenersOf(type).add(listener),
    clearTimeout: (timer: () => void) => timers.delete(timer),
    document: {
      body: {},
      documentElement: {
        clientHeight: 0,
        style: { removeProperty() {}, setProperty() {} },
        get scrollHeight() {
          return page.height;
        },
      },
    },
    history: { scrollRestoration: "auto" },
    removeEventListener: (type: string, listener: () => void) =>
      listenersOf(type).delete(listener),
    ResizeObserver,
    scrollTo: (_left: number, top: number) => {
      page.top = Math.min(top, page.height);
    },
    get scrollY() {
      return page.top;
    },
    sessionStorage: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
    },
    setTimeout: (run: () => void) => {
      timers.add(run);
      return run;
    },
  };
  return {
    browser: browser as unknown as Window,
    emit: (type: string) => {
      for (const listener of [...listenersOf(type)]) listener();
    },
    expire: () => {
      for (const run of [...timers]) run();
    },
    grow: (height: number) => {
      page.height = height;
      page.top = Math.min(page.top, height);
      for (const changed of [...observers]) changed();
    },
    page,
    stored,
  };
}

describe("scroll memory", () => {
  it("returns an entry to its place, and starts a new one at the top", () => {
    const { browser, page } = fakeWindow(5_000);
    const memory = createScrollMemory(browser);
    page.top = 1_200;
    memory.leave("list");
    memory.restore("record");
    expect(page.top).toBe(0);
    memory.leave("record");
    memory.restore("list");
    expect(page.top).toBe(1_200);
  });

  it("follows a page that is still loading until it reaches the place", () => {
    const { browser, grow, page } = fakeWindow(5_000);
    const memory = createScrollMemory(browser);
    page.top = 1_200;
    memory.leave("list");
    page.height = 100;
    memory.restore("list");
    expect(page.top).toBe(100);
    grow(800);
    expect(page.top).toBe(800);
    grow(2_000);
    expect(page.top).toBe(1_200);
    // Arrived: later growth moves nothing.
    page.top = 50;
    grow(3_000);
    expect(page.top).toBe(50);
  });

  it.each([
    ["the person scrolls", "wheel"],
    ["the person presses a key", "keydown"],
  ])("stops following once %s", (_, type) => {
    const { browser, emit, grow, page } = fakeWindow(5_000);
    const memory = createScrollMemory(browser);
    page.top = 1_200;
    memory.leave("list");
    page.height = 100;
    memory.restore("list");
    emit(type);
    grow(2_000);
    expect(page.top).toBe(100);
  });

  it("stops following once the page is scrolled by other means", () => {
    const { browser, grow, page } = fakeWindow(5_000);
    const memory = createScrollMemory(browser);
    page.top = 1_200;
    memory.leave("list");
    page.height = 400;
    memory.restore("list");
    page.top = 150;
    grow(2_000);
    expect(page.top).toBe(150);
  });

  it("keeps following a page that shrinks before it grows", () => {
    const { browser, grow, page } = fakeWindow(5_000);
    const memory = createScrollMemory(browser);
    page.top = 1_200;
    memory.leave("list");
    page.height = 400;
    memory.restore("list");
    grow(100);
    expect(page.top).toBe(100);
    grow(2_000);
    expect(page.top).toBe(1_200);
  });

  it("stops following after a while, or once another page shows", () => {
    for (const stop of ["expire", "leave"] as const) {
      const { browser, expire, grow, page } = fakeWindow(5_000);
      const memory = createScrollMemory(browser);
      page.top = 1_200;
      memory.leave("list");
      page.height = 100;
      const release = memory.restore("list");
      if (stop === "expire") expire();
      else release();
      grow(2_000);
      expect(page.top).toBe(100);
    }
  });

  it("keeps the place of a page left before it was reached", () => {
    const { browser, page } = fakeWindow(5_000);
    const memory = createScrollMemory(browser);
    page.top = 1_200;
    memory.leave("list");
    page.height = 100;
    memory.restore("list");
    memory.leave("list");
    page.height = 5_000;
    memory.restore("list");
    expect(page.top).toBe(1_200);
  });

  it("takes over from the browser, and keeps its places for a reload", () => {
    const first = fakeWindow(5_000);
    const detach = createScrollMemory(first.browser).attach(() => "list");
    expect(first.browser.history.scrollRestoration).toBe("manual");
    first.page.top = 900;
    first.emit("pagehide");
    detach();
    expect(first.browser.history.scrollRestoration).toBe("auto");

    const reloaded = fakeWindow(5_000, first.stored);
    createScrollMemory(reloaded.browser).restore("list");
    expect(reloaded.page.top).toBe(900);
  });

  it("starts without places when what is stored is not its own", () => {
    for (const value of ["not json", '{"list":900}', '[["list","900"]]']) {
      const { browser, page } = fakeWindow(
        5_000,
        new Map([["balebase.scroll", value]]),
      );
      createScrollMemory(browser).restore("list");
      expect(page.top).toBe(0);
    }
  });
});
