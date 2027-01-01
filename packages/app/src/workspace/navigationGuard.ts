import { dismissDialogs } from "@balebase/ui/react";
import { useEffect, useRef } from "react";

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

export function navigationGuarded() {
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
