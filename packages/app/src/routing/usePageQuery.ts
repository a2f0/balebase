import {
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { PageRouteContext } from "./PageRoute";

/** Parameters to set, or to leave out when `undefined`. */
export type QueryChanges = Readonly<Record<string, string | undefined>>;

/**
 * The query of the page's own address, for what the page shows that Back, a
 * reload, or a link should return to: its tab, folder, or filter. Leave out
 * anything at its default, so a page has one address.
 *
 * `change` refines the page on screen: it adds no history entry and asks
 * nothing about unsaved work, and it does nothing once the person has left.
 * Outside the workspace there is no address, so the page keeps it itself.
 */
export function usePageQuery() {
  const page = useContext(PageRouteContext);
  const [unrouted, setUnrouted] = useState("");
  const search = page?.route.search ?? unrouted;
  const latest = useRef({ page, search });
  useLayoutEffect(() => {
    latest.current = { page, search };
  }, [page, search]);
  const change = useCallback((changes: QueryChanges) => {
    const { page, search } = latest.current;
    const next = changedQuery(search, changes);
    // A second change before the page renders adds to this one.
    latest.current = { page, search: next };
    if (page) page.navigate(page.route.pathname + next, { replace: true });
    else setUnrouted(next);
  }, []);
  const query = useMemo(() => new URLSearchParams(search), [search]);
  return { change, query };
}

/** `search` with `changes`, keeping its other parameters and their order. */
function changedQuery(search: string, changes: QueryChanges) {
  const query = new URLSearchParams(search);
  for (const [name, value] of Object.entries(changes)) {
    if (value === undefined) query.delete(name);
    else query.set(name, value);
  }
  return query.size > 0 ? `?${query}` : "";
}
