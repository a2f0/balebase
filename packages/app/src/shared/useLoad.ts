import { ApiError, errorMessage } from "@balebase/client-sdk";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Loads on mount and whenever `load` changes identity, so pass a
 * `useCallback`. A new loader clears the old data; `reload` keeps it visible
 * while refreshing and always runs the newest loader, so an action that
 * finishes after navigation cannot repaint the previous view. A response
 * that arrives after a newer request or after unmount is dropped. `reload`
 * resolves true only when it loaded data that is still current.
 *
 * A page shown again (see `PageStack`) loads again too. What it showed stays
 * meanwhile, so the page keeps its height and place, unless the server now
 * refuses it or no longer has it.
 */
export function useLoad<T>(load: () => Promise<T>, fallback: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const latest = useRef(0);
  const loader = useRef({ fallback, load });
  const shown = useRef<typeof load>(undefined);
  const run = useCallback(async (returning: boolean) => {
    const request = ++latest.current;
    const { fallback, load } = loader.current;
    setLoading(true);
    setError(undefined);
    try {
      const next = await load();
      if (request !== latest.current) return false;
      setData(() => next);
      return true;
    } catch (cause) {
      if (request === latest.current) setError(errorMessage(cause, fallback));
      if (request === latest.current && returning && gone(cause))
        setData(undefined);
      return false;
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, []);
  const reload = useCallback(() => run(false), [run]);
  useEffect(() => {
    loader.current = { fallback, load };
    const returning = shown.current === load;
    shown.current = load;
    if (!returning) setData(undefined);
    void run(returning);
    return () => {
      latest.current += 1;
    };
  }, [fallback, load, run]);
  return { data, error, loading, reload, setData, setError };
}

/** Whether the server refused what a page showed, or no longer has it. */
export function gone(cause: unknown) {
  return (
    cause instanceof ApiError && [401, 403, 404, 410].includes(cause.status)
  );
}
