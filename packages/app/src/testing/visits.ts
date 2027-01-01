import type { Route } from "../routing/route";

/**
 * The routes `useWorkspaceNavigation` gives as a person moves about, without
 * a browser's history: a test renders each one as the workspace would.
 */
export function visits(pathname: string) {
  const entries: Pick<Route, "entry" | "pathname">[] = [
    { entry: "entry-0", pathname },
  ];
  let made = 0;
  let position = 0;
  function route(via: Route["via"], abandoned = false): Route {
    const shown = entries[position];
    if (!shown) throw new Error(`No history entry at ${position}`);
    return { ...shown, abandoned, position, search: "", via };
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
    push: (pathname: string, abandoned?: boolean) => {
      made += 1;
      position += 1;
      entries.splice(position, entries.length, {
        entry: `entry-${made}`,
        pathname,
      });
      return route("push", abandoned);
    },
    /** Another page in this entry's place, as `replace` gives. */
    replace: (pathname: string) => {
      made += 1;
      entries[position] = { entry: `entry-${made}`, pathname };
      return route("replace");
    },
    /** The same page at another address, which keeps the entry. */
    refine: (search: string): Route => ({ ...route("replace"), search }),
  };
}
