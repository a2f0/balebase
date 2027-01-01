import { createContext, useContext } from "react";
import type { IsPage, Navigate, Route, StepBack } from "./route";

/** A page's own route: a hidden page keeps the one it was left on. */
export interface PageRoute {
  /**
   * Whether the page is still on screen, in the visit this was given in:
   * asked when something started then finishes.
   */
  isShown: () => boolean;
  navigate: Navigate;
  route: Route;
  stepBack: StepBack;
}

export const PageRouteContext = createContext<PageRoute | undefined>(undefined);

export const PageRouteProvider = PageRouteContext.Provider;

/** The route of the page this renders in, inside the workspace. */
export function usePageRoute(): PageRoute {
  const page = useContext(PageRouteContext);
  if (!page) throw new Error("This needs a page of the workspace.");
  return page;
}

/**
 * Leaves a record for the list it belongs to: back to the list as it was
 * left, when the record was opened from it, and otherwise to the list afresh.
 * `isList` says which paths show the list, if more than the one returned to.
 */
export function useReturn(onNavigate: (path: string) => void) {
  const page = useContext(PageRouteContext);
  return (path: string, isList: IsPage = shows(path)) => {
    // The person moved on while the record was being deleted, say.
    if (page && !page.isShown()) return;
    if (!page?.stepBack(isList)) onNavigate(path);
  };
}

/** Accepts the page at `path`, with its query if it has one. */
function shows(path: string): IsPage {
  const [listed, query] = path.split("?");
  return (pathname, search) =>
    pathname === listed && (query === undefined || search === `?${query}`);
}
