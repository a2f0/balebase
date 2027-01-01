import { type ReactNode, useState } from "react";
import { PageRouteProvider } from "../routing/PageRoute";
import { addressOf, visits } from "./visits";

/**
 * A workspace page opened at `path`, for a page that reads or changes its own
 * address. `onMove` hears each address it changes to.
 */
export function TestPage({
  children,
  onMove,
  path,
}: {
  children: ReactNode;
  onMove?: (path: string) => void;
  path: string;
}) {
  const [route, setRoute] = useState(() => visits(path).opened);
  const navigate = (next: string) => {
    onMove?.(next);
    setRoute((current) => ({
      ...current,
      ...addressOf(next),
      via: "replace",
    }));
  };
  return (
    <PageRouteProvider
      value={{ isShown: () => true, navigate, route, stepBack: () => false }}
    >
      {children}
    </PageRouteProvider>
  );
}
