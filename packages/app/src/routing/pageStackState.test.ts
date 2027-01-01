import { describe, expect, it } from "bun:test";
import { visits } from "../testing/visits";
import {
  hiddenPageLimit,
  initialPageStack,
  type PageStackState,
  pageStackTransition,
} from "./pageStackState";
import type { Route } from "./route";

/** Lists are kept; `/finance`'s own pages are one page; records open afresh. */
function pageFor(pathname: string) {
  const record = /^\/[a-z]+\/[0-9]+$/.test(pathname);
  const name =
    pathname.startsWith("/finance") && !record ? "/finance" : pathname;
  return { kept: !record && pathname !== "/account", name };
}

function arrive(state: PageStackState, route: Route) {
  return pageStackTransition(state, {
    page: pageFor(route.pathname),
    route,
    type: "arrived",
  });
}

/** Each page as `id status path`, in document order. */
const described = (state: PageStackState) =>
  state.pages.map(
    ({ id, route, status }) => `${id} ${status} ${route.pathname}`,
  );

type Visits = ReturnType<typeof visits>;

describe("pageStackTransition", () => {
  it.each<[string, string, (visit: Visits) => Route[], string[]]>([
    ["shows the page it opens on", "/issues", () => [], ["1 shown /issues"]],
    [
      "hides a list beneath its record",
      "/issues",
      (visit) => [visit.push("/issues/1")],
      ["1 hidden /issues", "2 shown /issues/1"],
    ],
    [
      "shows that list again on Back, and drops the record",
      "/issues",
      (visit) => [visit.push("/issues/1"), visit.back()],
      ["1 shown /issues"],
    ],
    [
      "opens the record afresh on Forward",
      "/issues",
      (visit) => [visit.push("/issues/1"), visit.back(), visit.forward()],
      ["1 hidden /issues", "4 shown /issues/1"],
    ],
    [
      "opens a list afresh from a link, keeping the one Back returns to",
      "/issues",
      (visit) => [visit.push("/issues/1"), visit.push("/issues")],
      ["1 hidden /issues", "3 shown /issues"],
    ],
    [
      "keeps lists of several sections",
      "/issues",
      (visit) => [visit.push("/finance"), visit.push("/finance/1")],
      ["1 hidden /issues", "2 hidden /finance", "3 shown /finance/1"],
    ],
    [
      "changes one page between paths with one name",
      "/finance",
      (visit) => [visit.push("/finance/reports"), visit.push("/finance")],
      ["1 shown /finance"],
    ],
    [
      "returns to that page at either of its entries",
      "/finance",
      (visit) => [
        visit.push("/finance/reports"),
        visit.push("/finance/1"),
        visit.back(),
        visit.back(),
      ],
      ["1 shown /finance"],
    ],
    [
      "drops a page that is not kept",
      "/account",
      (visit) => [visit.push("/finance")],
      ["2 shown /finance"],
    ],
    [
      "drops a page whose unsaved work was given up",
      "/issues",
      (visit) => [visit.push("/issues/1", true)],
      ["2 shown /issues/1"],
    ],
    [
      "drops hidden pages a new link leaves no entry for",
      "/issues",
      (visit) => [
        visit.push("/finance"),
        visit.push("/finance/1"),
        visit.back(),
        visit.back(),
        visit.push("/issues/1"),
      ],
      ["1 hidden /issues", "6 shown /issues/1"],
    ],
    [
      "drops the page another takes the place of",
      "/issues",
      (visit) => [visit.replace("/library")],
      ["2 shown /library"],
    ],
    [
      "keeps the page when only its query changes",
      "/issues",
      (visit) => [visit.replace("/issues", "?q=roof")],
      ["1 shown /issues"],
    ],
  ])("%s", (_, opened, moves, pages) => {
    const visit = visits(opened);
    const state = moves(visit).reduce(
      arrive,
      arrive(initialPageStack, visit.opened),
    );
    expect(described(state)).toEqual(pages);
  });

  it("starts a visit each time a page comes on screen", () => {
    const visit = visits("/finance");
    const shownVisit = (state: PageStackState) =>
      state.pages.find(({ status }) => status === "shown")?.visit;
    let state = arrive(initialPageStack, visit.opened);
    const first = shownVisit(state);
    // Between its own addresses, the page stays in the same visit.
    state = arrive(state, visit.push("/finance/reports"));
    expect(shownVisit(state)).toBe(first);
    state = arrive(state, visit.push("/finance/1"));
    const record = shownVisit(state);
    state = arrive(state, visit.back());
    expect(new Set([first, record, shownVisit(state)]).size).toBe(3);
  });

  it("drops the longest unseen pages past the limit", () => {
    const visit = visits("/list-a");
    let state = arrive(initialPageStack, visit.opened);
    const names = Array.from({ length: hiddenPageLimit + 1 }, (_, index) =>
      String.fromCharCode(98 + index),
    );
    for (const name of names)
      state = arrive(state, visit.push(`/list-${name}`));
    expect(state.pages).toHaveLength(hiddenPageLimit + 1);
    expect(state.pages[0]?.route.pathname).toBe("/list-b");
  });

  it("discards hidden pages, never the one on screen", () => {
    const visit = visits("/issues");
    const opened = arrive(initialPageStack, visit.opened);
    expect(pageStackTransition(opened, { type: "discarded" })).toBe(opened);
    const record = arrive(opened, visit.push("/issues/1"));
    expect(
      described(pageStackTransition(record, { type: "discarded" })),
    ).toEqual(["2 shown /issues/1"]);
  });

  it("ignores a route it already shows", () => {
    const { opened } = visits("/issues");
    const state = arrive(initialPageStack, opened);
    expect(arrive(state, opened)).toBe(state);
  });
});
