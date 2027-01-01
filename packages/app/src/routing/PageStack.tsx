import {
  Activity,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { type PageRoute, PageRouteProvider, usePageRoute } from "./PageRoute";
import {
  initialPageStack,
  type PageKind,
  pageStackTransition,
} from "./pageStackState";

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
  pageFor: (pathname: string) => PageKind;
  render: (page: PageRoute) => ReactNode;
}) {
  const workspace = usePageRoute();
  const { route } = workspace;
  const [state, setState] = useState(initialPageStack);
  const [shownAccess, setShownAccess] = useState(access);
  let stack = pageStackTransition(state, {
    page: pageFor(route.pathname),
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
  const shown = useRef<number>(undefined);
  useLayoutEffect(() => {
    shown.current = stack.pages.find(({ status }) => status === "shown")?.id;
  });
  return stack.pages.map((page) => {
    const pageRoute: PageRoute = {
      ...workspace,
      isShown: () => shown.current === page.id,
      route: page.route,
    };
    return (
      <Activity
        key={page.id}
        mode={page.status === "hidden" ? "hidden" : "visible"}
      >
        <PageRouteProvider value={pageRoute}>
          {render(pageRoute)}
        </PageRouteProvider>
      </Activity>
    );
  });
}
