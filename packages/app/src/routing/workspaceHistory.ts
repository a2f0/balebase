import { randomId } from "@balebase/client-sdk";
import { dismissDialogs } from "@balebase/ui/react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { canNavigate, navigationGuarded } from "../workspace/navigationGuard";
import type { Navigate, NavigateOptions, Route, StepBack } from "./route";
import { createScrollMemory, type ScrollMemory } from "./scrollMemory";

const positionKey = "workspacePosition";
/** Names an entry for good: positions are reused once Back and a new page
 * replace the entries after them. */
const entryKey = "workspaceEntry";
/** The path the entry was opened from, which the entry before it shows. */
const fromKey = "workspaceFrom";

/**
 * The entry on screen and how to leave it. Every address the workspace shows
 * goes through here: it is the only writer of `window.history`.
 */
export function useWorkspaceNavigation(movedPath: MovedPath) {
  const [scroll] = useState(() => createScrollMemory(window));
  const [route, setRoute] = useState(() => openedRoute(window, movedPath));
  const controller = useRef<WorkspaceNavigation | null>(null);
  useEffect(() => {
    const navigation = createWorkspaceNavigation(window, setRoute, scroll);
    controller.current = navigation;
    return () => {
      controller.current = null;
      navigation.dispose();
    };
  }, [scroll]);
  // The root's layout effect, so the entry's page is in the document.
  const { entry } = route;
  useLayoutEffect(() => scroll.restore(entry), [entry, scroll]);
  const navigate: Navigate = useCallback(
    (path, options) => controller.current?.navigate(path, options),
    [],
  );
  const stepBack: StepBack = useCallback(
    (accepts) => controller.current?.stepBack(accepts) ?? false,
    [],
  );
  return { isShown, navigate, route, stepBack };
}

/** The workspace itself is always on screen; its pages say when they are. */
const isShown = () => true;

/** Where an older link now lives, if it moved. */
type MovedPath = (pathname: string) => string | undefined;

/**
 * The entry the workspace opened on, named and placed if it was not yet. An
 * older link is updated in place, so Back does not return to it.
 */
function openedRoute(browser: Window, movedPath: MovedPath): Route {
  const { history, location } = browser;
  const moved = movedPath(location.pathname);
  history.replaceState(
    tagged(history.state, historyPosition(history.state) ?? 0),
    "",
    `${moved ?? location.pathname}${location.search}${location.hash}`,
  );
  return currentRoute(browser, "load");
}

type WorkspaceNavigation = ReturnType<typeof createWorkspaceNavigation>;

/**
 * Guarded Back/Forward first returns to its history position, then replays
 * the move once the guards allow it, so a canceled move adds no entries.
 */
export function createWorkspaceNavigation(
  browser: Window,
  onNavigated: (route: Route) => void,
  scroll: Pick<ScrollMemory, "attach" | "leave"> = unscrolled,
) {
  const workspace = new WorkspaceHistory(browser, onNavigated, scroll);
  const detach = scroll.attach(() => workspace.entry);
  const pop = (event: PopStateEvent) =>
    workspace.pop(historyPosition(event.state));
  browser.addEventListener("popstate", pop);
  return {
    dispose: () => {
      browser.removeEventListener("popstate", pop);
      detach();
    },
    navigate: (path: string, options?: NavigateOptions) =>
      workspace.navigate(path, options),
    stepBack: (accepts: (pathname: string) => boolean) =>
      workspace.stepBack(accepts),
  };
}

const unscrolled = {
  attach: () => () => undefined,
  leave: () => undefined,
};

class WorkspaceHistory {
  /** While an allowed move replays: how many entries back it lands. */
  #approved: number | undefined;
  #afterRestore: (() => void) | undefined;
  #asking = false;
  readonly #browser: Window;
  /** A navigation the app asked for while the guards were busy. */
  #deferred: { options: NavigateOptions; path: string } | undefined;
  readonly #onNavigated: (route: Route) => void;
  /** The entry on screen, wherever the browser is while a move is undone. */
  #route: Route;
  /** How far the restore in progress has had to come back so far. */
  #restored = { steps: 0 };
  #restoring = false;
  readonly #scroll: Pick<ScrollMemory, "leave">;

  constructor(
    browser: Window,
    onNavigated: (route: Route) => void,
    scroll: Pick<ScrollMemory, "leave">,
  ) {
    this.#browser = browser;
    this.#onNavigated = onNavigated;
    this.#scroll = scroll;
    const { history } = browser;
    history.replaceState(
      tagged(history.state, historyPosition(history.state) ?? 0),
      "",
    );
    this.#route = currentRoute(browser, "load");
  }

  get entry() {
    return this.#route.entry;
  }

  pop(next: number | undefined) {
    if (this.#restoring) {
      this.#continueRestore(next);
      return;
    }
    if (next === this.#route.position) return;
    if (this.#approved !== undefined || !navigationGuarded()) {
      const distance = this.#approved;
      this.#approved = undefined;
      this.#arrive(next, distance);
      return;
    }
    const move = this.#restore(next);
    // A second Back or Forward while the guards ask is simply undone.
    if (this.#asking) return;
    // Leaving answers whatever the page was asking with no.
    dismissDialogs();
    // Replay exactly as far as the restore had to come back.
    this.#askThen(() => {
      this.#approved = move.steps;
      this.#browser.history.go(-move.steps);
    });
  }

  navigate(path: string, options: NavigateOptions = {}) {
    // The app moved on while the guards were busy; follow once they finish.
    if (this.#restoring || this.#asking) {
      this.#deferred = { options, path };
      return;
    }
    const { location } = this.#browser;
    const source = new URL(location.href);
    const destination = new URL(path, source);
    const origin = location.href;
    // Custom-scheme URLs have an opaque ("null") origin in the URL API. Compare
    // scheme and authority so Capacitor navigation works without allowing an
    // arbitrary opaque origin to navigate inside the app.
    if (
      destination.protocol !== source.protocol ||
      destination.host !== source.host ||
      destination.href === origin
    )
      return;
    // The page on screen stays, and with it any unsaved work.
    if (options.replace && destination.pathname === source.pathname) {
      this.#refine(destination);
      return;
    }
    const go = (abandoned: boolean) =>
      options.replace
        ? this.#replace(destination, abandoned)
        : this.#push(destination, abandoned);
    if (!navigationGuarded()) {
      go(false);
      return;
    }
    // Never push over a location that changed while the guards asked.
    this.#askThen(() => {
      if (location.href === origin) go(true);
    });
  }

  stepBack(accepts: (pathname: string) => boolean) {
    if (this.#restoring || this.#asking) return false;
    const { history } = this.#browser;
    const from = stateValue(history.state, fromKey);
    if (typeof from !== "string" || !accepts(from)) return false;
    history.go(-1);
    return true;
  }

  /** Runs `action` once the guards allow it and any restore has landed. */
  #askThen(action: () => void) {
    this.#asking = true;
    void canNavigate().then((allowed) => {
      this.#asking = false;
      if (!allowed) {
        this.#followDeferred();
        return;
      }
      // The person chose to leave, so what the app queued meanwhile is moot.
      this.#deferred = undefined;
      if (this.#restoring) this.#afterRestore = action;
      else action();
    });
  }

  #followDeferred() {
    const deferred = this.#deferred;
    if (!deferred || this.#restoring || this.#asking) return;
    this.#deferred = undefined;
    this.navigate(deferred.path, deferred.options);
  }

  // Untagged entries precede the first entry owned by the workspace.
  #step(next: number | undefined) {
    const delta = next === undefined ? 1 : this.#route.position - next;
    this.#restored.steps += delta;
    this.#browser.history.go(delta);
  }

  #restore(next: number | undefined) {
    this.#restoring = true;
    this.#restored = { steps: 0 };
    this.#step(next);
    return this.#restored;
  }

  #continueRestore(next: number | undefined) {
    if (next !== this.#route.position) {
      this.#step(next);
      return;
    }
    this.#restoring = false;
    const resume = this.#afterRestore;
    this.#afterRestore = undefined;
    if (resume) resume();
    else this.#followDeferred();
  }

  #arrive(next: number | undefined, approved: number | undefined) {
    const { history } = this.#browser;
    this.#scroll.leave(this.entry);
    if (next === undefined || historyEntry(history.state) === undefined)
      history.replaceState(
        tagged(history.state, next ?? this.#route.position - (approved ?? 1)),
        "",
      );
    this.#show("pop", approved !== undefined);
  }

  #push(destination: URL, abandoned: boolean) {
    this.#scroll.leave(this.entry);
    this.#browser.history.pushState(
      {
        [entryKey]: randomId(),
        [fromKey]: this.#route.pathname,
        [positionKey]: this.#route.position + 1,
      },
      "",
      addressOf(destination),
    );
    this.#show("push", abandoned);
  }

  /** Another page in the current entry's place: an entry of its own. */
  #replace(destination: URL, abandoned: boolean) {
    const { history } = this.#browser;
    history.replaceState(
      { ...tagged(history.state), [entryKey]: randomId() },
      "",
      addressOf(destination),
    );
    this.#show("replace", abandoned);
  }

  /** The same page at another address, such as one more filter. */
  #refine(destination: URL) {
    const { history } = this.#browser;
    history.replaceState(history.state, "", addressOf(destination));
    this.#route = currentRoute(this.#browser, "replace");
    this.#onNavigated(this.#route);
  }

  #show(via: Route["via"], abandoned: boolean) {
    // A question the previous page asked has no page left to act on.
    dismissDialogs();
    this.#route = currentRoute(this.#browser, via, abandoned);
    this.#onNavigated(this.#route);
  }
}

function addressOf({ hash, pathname, search }: URL) {
  return `${pathname}${search}${hash}`;
}

/** The current entry, which must be tagged. */
function currentRoute(
  browser: Window,
  via: Route["via"],
  abandoned = false,
): Route {
  const { history, location } = browser;
  return {
    abandoned,
    entry: historyEntry(history.state) ?? "",
    pathname: location.pathname,
    position: historyPosition(history.state) ?? 0,
    search: location.search,
    via,
  };
}

/** `state` with an entry ID if it had none, and `position` if given. */
function tagged(state: unknown, position?: number) {
  return {
    ...(state && typeof state === "object" ? state : {}),
    [entryKey]: historyEntry(state) ?? randomId(),
    ...(position === undefined ? {} : { [positionKey]: position }),
  };
}

function historyEntry(state: unknown) {
  const entry = stateValue(state, entryKey);
  return typeof entry === "string" ? entry : undefined;
}

function historyPosition(state: unknown) {
  const position = stateValue(state, positionKey);
  return typeof position === "number" && Number.isSafeInteger(position)
    ? position
    : undefined;
}

function stateValue(state: unknown, key: string): unknown {
  return state && typeof state === "object"
    ? Reflect.get(state, key)
    : undefined;
}
