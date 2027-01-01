import type { Route } from "./route";

/**
 * The workspace's pages: the one on screen, and the lists hidden beneath it
 * that Back or Forward can return to as they were left.
 *
 * | Event       | The page on screen                | Hidden pages            |
 * | ----------- | --------------------------------- | ----------------------- |
 * | `arrived`, same page   | moves to the new address | kept                  |
 * | `arrived`, its entry's page is hidden | hidden or dropped | that one shows |
 * | `arrived`, any other page | hidden or dropped; a new page shows | kept   |
 * | `discarded` | kept                              | dropped                 |
 *
 * A page belongs to the history entries it showed: a link to the same address
 * is a new entry, so it opens the page afresh. Leaving hides a page only if it
 * is `kept` and its unsaved work was not given up. Hidden pages whose entries
 * are gone (a link replaces those after it) can never show, so they go too.
 */
export interface PageStackState {
  /** Counts arrivals: each page's `id` is its first, `shownAt` its latest. */
  arrivals: number;
  pages: readonly StackedPage[];
}

interface StackedPage extends PageKind {
  entries: readonly Entry[];
  id: number;
  route: Route;
  shownAt: number;
  status: "hidden" | "shown";
  /**
   * The arrival that last brought the page on screen. Moving between its own
   * addresses stays in the visit; coming back to it starts another.
   */
  visit: number;
}

type Entry = Pick<Route, "entry" | "position">;

/** What the routes say about the page for an address. */
export interface PageKind {
  /** Stays as it was left while another page shows, for Back to return to. */
  kept: boolean;
  /** Names the page: addresses with the same name are one page that changes. */
  name: string;
}

export type PageStackEvent =
  /** The workspace shows `route`, whose page is `page`. */
  | { type: "arrived"; page: PageKind; route: Route }
  /** What hidden pages show may no longer be shown, as when access ends. A
   * page on screen handles that itself. */
  | { type: "discarded" };

export const initialPageStack: PageStackState = { arrivals: 0, pages: [] };

/** Hidden pages kept, each with its rows; the longest unseen go first. */
export const hiddenPageLimit = 8;

/**
 * The stack's transitions. Events that change nothing return the same state,
 * so a render can apply them without looping.
 */
export function pageStackTransition(
  state: PageStackState,
  event: PageStackEvent,
): PageStackState {
  switch (event.type) {
    case "arrived":
      return arrive(state, event.page, event.route);
    case "discarded": {
      const pages = state.pages.filter(({ status }) => status === "shown");
      return pages.length === state.pages.length ? state : { ...state, pages };
    }
    default:
      return unknownEvent(event);
  }
}

function arrive(
  state: PageStackState,
  kind: PageKind,
  route: Route,
): PageStackState {
  const shown = state.pages.find(({ status }) => status === "shown");
  if (shown?.route === route) return state;
  const shownAt = state.arrivals + 1;
  const named = state.pages.filter(({ name }) => name === kind.name);
  const target = named.find((page) => holds(page, route.entry)) ??
    named.find((page) => page === shown) ?? { entries: [], id: shownAt };
  const visit = shown && target.id === shown.id ? shown.visit : shownAt;
  const arrived: StackedPage = {
    ...kind,
    id: target.id,
    entries: [
      ...target.entries.filter((entry) => remains(entry, route)),
      { entry: route.entry, position: route.position },
    ],
    route,
    shownAt,
    status: "shown",
    visit,
  };
  const hidden = state.pages
    .filter(
      (page) =>
        page.id !== arrived.id &&
        (page !== shown || (page.kept && !route.abandoned)),
    )
    .map(
      (page): StackedPage => ({
        ...page,
        entries: page.entries.filter((entry) => remains(entry, route)),
        status: "hidden",
      }),
    )
    .filter(({ entries }) => entries.length > 0);
  return {
    arrivals: shownAt,
    // In the order they opened, so no page moves in the document.
    pages: [...newest(hidden), arrived].sort((a, b) => a.id - b.id),
  };
}

function holds(page: StackedPage, entry: string) {
  return page.entries.some((held) => held.entry === entry);
}

/** Whether another entry is still in the history once `route` is. */
function remains({ entry, position }: Entry, route: Route) {
  if (entry === route.entry || position === route.position) return false;
  return route.via !== "push" || position < route.position;
}

function newest(hidden: StackedPage[]) {
  return [...hidden]
    .sort((a, b) => b.shownAt - a.shownAt)
    .slice(0, hiddenPageLimit);
}

function unknownEvent(event: never): never {
  throw new Error(`Unknown page stack event: ${JSON.stringify(event)}`);
}
