const storageKey = "balebase.scroll";
/** Entries remembered; the oldest go first. */
const limit = 100;
/** How long a page may keep loading toward where it was scrolled. */
const waitMs = 10_000;
/** What a person does to scroll or use the page; it then stays put. */
const interruptions = ["keydown", "pointerdown", "touchstart", "wheel"];

export type ScrollMemory = ReturnType<typeof createScrollMemory>;

/**
 * Where each history entry was scrolled, so Back and Forward return there.
 * The browser's own restoration runs before a page has its content, so this
 * takes over from it: a page that is still loading is followed as it grows
 * until it reaches the place, the person scrolls, or it takes too long.
 * Reloading, or leaving the site and coming back, keeps the places.
 */
export function createScrollMemory(browser: Window) {
  const places = storedPlaces(browser);
  let following: { stop: () => void; top: number } | undefined;

  function keep(entry: string, top: number) {
    places.delete(entry);
    places.set(entry, top);
    for (const oldest of places.keys()) {
      if (places.size <= limit) break;
      places.delete(oldest);
    }
  }

  /** Follows the page as it grows, until it can be scrolled to `top`. */
  function follow(top: number) {
    const { ResizeObserver } = browser as Window & typeof globalThis;
    if (typeof ResizeObserver === "undefined") return;
    // The browser otherwise scrolls by what loads above, as a person might.
    // Chrome can ignore this on the root element, but not on the body.
    const { style } = browser.document.body;
    style.setProperty("overflow-anchor", "none");
    let reached = browser.scrollY;
    const observer = new ResizeObserver(() => {
      // Scrolled by other means, such as the scrollbar or find-in-page. A page
      // that shrank moves up by itself, so only what it can still show counts.
      const { clientHeight, scrollHeight } = browser.document.documentElement;
      const expected = Math.min(reached, scrollHeight - clientHeight);
      if (Math.abs(browser.scrollY - expected) > 2) return stop();
      if (scrollTo(browser, top)) stop();
      reached = browser.scrollY;
    });
    const timer = browser.setTimeout(stop, waitMs);
    function stop() {
      observer.disconnect();
      browser.clearTimeout(timer);
      style.removeProperty("overflow-anchor");
      for (const type of interruptions)
        browser.removeEventListener(type, stop, true);
      if (following?.stop === stop) following = undefined;
    }
    for (const type of interruptions)
      browser.addEventListener(type, stop, { capture: true, passive: true });
    observer.observe(browser.document.body);
    following = { stop, top };
  }

  return {
    /** Takes scrolling over from the browser; returns how to hand it back. */
    attach(current: () => string) {
      const { history } = browser;
      const automatic = history.scrollRestoration;
      history.scrollRestoration = "manual";
      const store = () => {
        keep(current(), following?.top ?? browser.scrollY);
        storePlaces(browser, places);
      };
      browser.addEventListener("pagehide", store);
      return () => {
        browser.removeEventListener("pagehide", store);
        history.scrollRestoration = automatic;
      };
    },
    /** Remembers where `entry` is scrolled as the workspace leaves it. */
    leave(entry: string) {
      // A page left before it reached its place is still meant to be there.
      keep(entry, following?.top ?? browser.scrollY);
      following?.stop();
    },
    /** Scrolls to where `entry` was, or to the top of one not seen before. */
    restore(entry: string) {
      following?.stop();
      const top = places.get(entry) ?? 0;
      if (!scrollTo(browser, top)) follow(top);
      return () => following?.stop();
    },
  };
}

/** Scrolls toward `top`; false when the page is too short to reach it. */
function scrollTo(browser: Window, top: number) {
  browser.scrollTo(0, top);
  // Zoomed displays round to fractions of a pixel.
  return browser.scrollY > top - 2;
}

function storedPlaces(browser: Window) {
  try {
    const stored: unknown = JSON.parse(
      browser.sessionStorage.getItem(storageKey) ?? "[]",
    );
    return new Map(Array.isArray(stored) ? stored.filter(isPlace) : []);
  } catch {
    // Storage can be blocked, or hold something else.
    return new Map<string, number>();
  }
}

function isPlace(value: unknown): value is [string, number] {
  return (
    Array.isArray(value) &&
    typeof value[0] === "string" &&
    typeof value[1] === "number"
  );
}

function storePlaces(browser: Window, places: Map<string, number>) {
  try {
    browser.sessionStorage.setItem(storageKey, JSON.stringify([...places]));
  } catch {
    // Without storage, only a reload forgets the places.
  }
}
