import { dismissDialogs } from "@balebase/ui/react";
import { useEffect, useRef } from "react";

type NavigationGuard = () => boolean | Promise<boolean>;
const guards = new Set<NavigationGuard>();
let pendingCheck: Promise<boolean> | undefined;

/** Guards session changes before their API calls can replace the workspace. */
export function guardWorkspaceChange<Args extends unknown[]>(
  action: (...args: Args) => Promise<void>,
) {
  return async (...args: Args) => {
    if (await canNavigate()) await action(...args);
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

export function navigationGuarded() {
  return guards.size > 0;
}

/**
 * Asks each guard in turn whether the workspace may navigate. Overlapping
 * requests share one answer, so they never stack a second dialog.
 */
export function canNavigate() {
  if (!pendingCheck) {
    const check = askGuards();
    const settle = () => {
      if (pendingCheck === check) pendingCheck = undefined;
    };
    pendingCheck = check;
    check.then(settle, settle);
  }
  return pendingCheck;
}

async function askGuards() {
  for (const guard of [...guards]) {
    if (!(await guard())) return false;
  }
  return true;
}
