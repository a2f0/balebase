import type { Route } from "../routing/route";

/**
 * The routes `useWorkspaceNavigation` gives as a person moves about, without
 * a browser's history: a test renders each one as the workspace would.
 */
export function visits(pathname: string) {
  const entries: Pick<Route, "entry" | "pathname" | "search">[] = [
    { entry: "entry-0", ...addressOf(pathname) },
  ];
  let made = 0;
  let position = 0;
  function route(via: Route["via"], abandoned = false): Route {
    const shown = entries[position];
    if (!shown) throw new Error(`No history entry at ${position}`);
    return { ...shown, abandoned, position, via };
  }
  return {
    opened: route("load"),
    back: (abandoned?: boolean) => {
      position -= 1;
      return route("pop", abandoned);
    },
    forward: () => {
      position += 1;
      return route("pop");
    },
    push: (path: string, abandoned?: boolean) => {
      made += 1;
      position += 1;
      entries.splice(position, entries.length, {
        entry: `entry-${made}`,
        ...addressOf(path),
      });
      return route("push", abandoned);
    },
    /** This entry at another address, as `replace` gives. */
    replace: (path: string): Route => {
      const { entry } = route("replace");
      entries[position] = { entry, ...addressOf(path) };
      return route("replace");
    },
  };
}

/** A path and its query, as a route holds them. */
export function addressOf(path: string) {
  const { pathname, search } = new URL(path, "http://localhost");
  return { pathname, search };
}
