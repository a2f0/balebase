import {
  Activity,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type PageRoute, PageRouteProvider, usePageRoute } from "./PageRoute";
import {
  initialPageStack,
  type PageKind,
  pageStackTransition,
} from "./pageStackState";
import type { Navigate } from "./route";

/**
 * The page on screen, over the lists it was reached from. Those stay mounted
 * but hidden, so Back or Forward to one shows it as it was left: its state
 * and the rows it had loaded. Hidden, a page runs no effects; showing again
 * re-runs them, so it refreshes what it shows (see `useLoad`).
 */
export function PageStack({
  access,
  discardWhen,
  pageFor,
  render,
}: {
  /** What the person may see; hidden pages are dropped when it changes. */
  access: string;
  /**
   * Calls `discard` whenever hidden pages must not be shown again as they
   * are: their effects, which would handle that, do not run while they are
   * hidden. Returns how to stop. Keep its identity (a `useCallback`).
   */
  discardWhen: (discard: () => void) => (() => void) | undefined;
  pageFor: (pathname: string, search: string) => PageKind;
  render: (page: PageRoute) => ReactNode;
}) {
  const workspace = usePageRoute();
  const { route } = workspace;
  const [state, setState] = useState(initialPageStack);
  const [shownAccess, setShownAccess] = useState(access);
  let stack = pageStackTransition(state, {
    page: pageFor(route.pathname, route.search),
    route,
    type: "arrived",
  });
  // After arriving, so a page left in the same render goes too.
  if (shownAccess !== access) {
    setShownAccess(access);
    stack = pageStackTransition(stack, { type: "discarded" });
  }
  if (stack !== state) setState(stack);
  useEffect(
    () =>
      discardWhen(() =>
        setState((current) =>
          pageStackTransition(current, { type: "discarded" }),
        ),
      ),
    [discardWhen],
  );
  const current = useRef<number>(undefined);
  // Every page is left once the stack goes, as on changing organization.
  // Before the next effect, which marks the page shown when they run again.
  useLayoutEffect(
    () => () => {
      current.current = undefined;
    },
    [],
  );
  useLayoutEffect(() => {
    current.current = stack.pages.find(
      ({ status }) => status === "shown",
    )?.visit;
  });
  return stack.pages.map(({ id, route, status, visit }) => (
    <Activity key={id} mode={status === "hidden" ? "hidden" : "visible"}>
      <StackedPage
        current={current}
        render={render}
        route={route}
        visit={visit}
        workspace={workspace}
      />
    </Activity>
  ));
}

/**
 * One page, with its own route. What it is given to navigate with works only
 * during this visit to it: what a click started, such as an upload, takes the
 * person nowhere once they have left, even if they are back by the time it
 * finishes.
 */
function StackedPage({
  current,
  render,
  route,
  visit,
  workspace,
}: {
  /** The visit to the page on screen. */
  current: RefObject<number | undefined>;
  render: (page: PageRoute) => ReactNode;
  route: PageRoute["route"];
  visit: number;
  workspace: PageRoute;
}) {
  const isShown = useCallback(
    () => current.current === visit,
    [current, visit],
  );
  // The same function throughout a visit, for the page's effects to depend on.
  const { navigate: move, stepBack } = workspace;
  const navigate: Navigate = useCallback(
    (path, options) => {
      if (isShown()) move(path, options);
    },
    [isShown, move],
  );
  const page = useMemo(
    () => ({ isShown, navigate, route, stepBack }),
    [isShown, navigate, route, stepBack],
  );
  return <PageRouteProvider value={page}>{render(page)}</PageRouteProvider>;
}
