import { randomId } from "@balebase/client-sdk";
import { dismissDialogs } from "@balebase/ui/react";
import { useEffect, useRef } from "react";

const positionKey = "workspacePosition";
/** Names an entry for good: positions are reused once Back and a new page
 * replace the entries after them. */
const entryKey = "workspaceEntry";

type NavigationGuard = () => boolean | Promise<boolean>;
const guards = new Set<NavigationGuard>();
/** Asked only before the account or organization changes. */
const workspaceGuards = new Set<NavigationGuard>();
const pendingChecks = new Map<ReadonlySet<NavigationGuard>, Promise<boolean>>();

/** Guards session changes before their API calls can replace the workspace. */
export function guardWorkspaceChange<Args extends unknown[]>(
  action: (...args: Args) => Promise<void>,
) {
  return async (...args: Args) => {
    // Last, the guards that answer for what an editor holds by then.
    if ((await canLeaveWorkspace()) && (await canNavigate()))
      await action(...args);
  };
}

interface WorkspaceSession {
  session: { activeOrganizationId?: string | null | undefined };
  user: { id: string };
}

/**
 * Answers open dialogs with no when the workspace changes underneath them: a
 * question asked for one account or organization must never be answered for
 * another. The session's active organization is what the API acts on, so it
 * counts even before the organization list catches up with it.
 */
export function useDismissDialogsOnWorkspaceChange(
  session: WorkspaceSession | null | undefined,
  shownOrganizationId: string | undefined,
) {
  useDismissDialogsOnChange(
    [
      session?.user.id,
      session?.session.activeOrganizationId,
      shownOrganizationId,
    ]
      .map((part) => part ?? "")
      .join(":"),
  );
}

function useDismissDialogsOnChange(identity: string) {
  const previous = useRef(identity);
  useEffect(() => {
    if (previous.current === identity) return;
    previous.current = identity;
    dismissDialogs();
  }, [identity]);
}

export function useWorkspaceNavigation(
  onNavigated: (pathname: string) => void,
) {
  const controller = useRef<ReturnType<
    typeof createWorkspaceNavigation
  > | null>(null);
  useEffect(() => {
    const navigation = createWorkspaceNavigation(window, onNavigated);
    controller.current = navigation;
    return () => {
      controller.current = null;
      navigation.dispose();
    };
  }, [onNavigated]);
  return (pathname: string) => controller.current?.navigate(pathname);
}

/**
 * Guarded Back/Forward first returns to its history position, then replays
 * the move once the guards allow it, so a canceled move adds no entries.
 */
export function createWorkspaceNavigation(
  browser: Window,
  onNavigated: (pathname: string) => void,
) {
  const workspace = new WorkspaceHistory(browser, onNavigated);
  const pop = (event: PopStateEvent) =>
    workspace.pop(historyPosition(event.state));
  browser.addEventListener("popstate", pop);
  return {
    dispose: () => browser.removeEventListener("popstate", pop),
    navigate: (pathname: string) => workspace.navigate(pathname),
  };
}

class WorkspaceHistory {
  /** While an allowed move replays: how many entries back it lands. */
  #approved: number | undefined;
  #afterRestore: (() => void) | undefined;
  #asking = false;
  readonly #browser: Window;
  /** A navigation the app asked for while the guards were busy. */
  #deferred: string | undefined;
  readonly #onNavigated: (pathname: string) => void;
  #position: number;
  /** How far the restore in progress has had to come back so far. */
  #restored = { steps: 0 };
  #restoring = false;

  constructor(browser: Window, onNavigated: (pathname: string) => void) {
    this.#browser = browser;
    this.#onNavigated = onNavigated;
    const { history } = browser;
    this.#position = historyPosition(history.state) ?? 0;
    history.replaceState(tagged(history.state, this.#position), "");
  }

  pop(next: number | undefined) {
    if (this.#restoring) {
      this.#continueRestore(next);
      return;
    }
    if (next === this.#position) return;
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

  navigate(pathname: string) {
    // The app moved on while the guards were busy; follow once they finish.
    if (this.#restoring || this.#asking) {
      this.#deferred = pathname;
      return;
    }
    const { location } = this.#browser;
    const source = new URL(location.href);
    const destination = new URL(pathname, source);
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
    if (!navigationGuarded()) {
      this.#push(destination);
      return;
    }
    // Never push over a location that changed while the guards asked.
    this.#askThen(() => {
      if (location.href === origin) this.#push(destination);
    });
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
    const pathname = this.#deferred;
    if (pathname === undefined || this.#restoring || this.#asking) return;
    this.#deferred = undefined;
    this.navigate(pathname);
  }

  // Untagged entries precede the first entry owned by the workspace.
  #step(next: number | undefined) {
    const delta = next === undefined ? 1 : this.#position - next;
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
    if (next !== this.#position) {
      this.#step(next);
      return;
    }
    this.#restoring = false;
    const resume = this.#afterRestore;
    this.#afterRestore = undefined;
    if (resume) resume();
    else this.#followDeferred();
  }

  #arrive(next: number | undefined, distance = 1) {
    const { history, location } = this.#browser;
    this.#position = next ?? this.#position - distance;
    if (next === undefined)
      history.replaceState(tagged(history.state, this.#position), "");
    this.#show(location.pathname);
  }

  #push(destination: URL) {
    this.#position += 1;
    this.#browser.history.pushState(
      { [entryKey]: randomId(), [positionKey]: this.#position },
      "",
      `${destination.pathname}${destination.search}${destination.hash}`,
    );
    this.#show(destination.pathname);
  }

  #show(pathname: string) {
    // A question the previous page asked has no page left to act on.
    dismissDialogs();
    this.#onNavigated(pathname);
  }
}

/**
 * The ID of the history entry that shows, given to it on first read: the
 * workspace tags its entries only once it listens, after the first render,
 * and entries from before IDs existed have none.
 */
export function currentHistoryEntry() {
  const { history } = window;
  const entry = historyEntry(history.state);
  if (entry !== undefined) return entry;
  const next = tagged(history.state);
  history.replaceState(next, "");
  return next[entryKey];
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
  if (!state || typeof state !== "object") return undefined;
  const entry = Reflect.get(state, entryKey);
  return typeof entry === "string" ? entry : undefined;
}

function historyPosition(state: unknown) {
  if (!state || typeof state !== "object") return undefined;
  const position = Reflect.get(state, positionKey);
  return typeof position === "number" && Number.isSafeInteger(position)
    ? position
    : undefined;
}

/** Lets an editor with explicit saves stop navigation away from its work. */
export function addNavigationGuard(guard: NavigationGuard) {
  guards.add(guard);
  return () => {
    guards.delete(guard);
  };
}

/**
 * Lets background saves finish before the session they belong to changes;
 * moving between pages does not wait for them.
 */
export function addWorkspaceGuard(guard: NavigationGuard) {
  workspaceGuards.add(guard);
  return () => {
    workspaceGuards.delete(guard);
  };
}

/** Whether background saves for this session are done, or may be given up. */
export function canLeaveWorkspace() {
  return ask(workspaceGuards);
}

/**
 * Opens a page that can change the session, such as adding an account, once
 * background saves allow it; not if the person has moved on meanwhile, as
 * another click may have them.
 */
export async function openSessionPage(open: (from: string) => void) {
  const from = currentLocation();
  if ((await canLeaveWorkspace()) && currentLocation() === from) open(from);
}

/** The page shown, as the path to come back to it by. */
export function currentLocation() {
  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

function navigationGuarded() {
  return guards.size > 0;
}

/** Whether the workspace may navigate. */
export function canNavigate() {
  return ask(guards);
}

/**
 * Asks each guard in turn. Overlapping requests share one answer, so they
 * never stack a second dialog.
 */
function ask(asked: ReadonlySet<NavigationGuard>) {
  const pending = pendingChecks.get(asked);
  if (pending) return pending;
  const check = askEach(asked);
  const settle = () => pendingChecks.delete(asked);
  pendingChecks.set(asked, check);
  check.then(settle, settle);
  return check;
}

async function askEach(asked: ReadonlySet<NavigationGuard>) {
  for (const guard of [...asked]) {
    if (!(await guard())) return false;
  }
  return true;
}
