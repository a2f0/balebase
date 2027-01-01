import { type ApiClient, errorMessage } from "@balebase/client-sdk";
import type { JobRun } from "@balebase/validators/adminJobs";
import { useCallback, useEffect, useRef, useState } from "react";
import { balebase } from "../balebase";
import { gone } from "../shared/useLoad";

type History = Awaited<ReturnType<ApiClient["adminJobs"]["runs"]>>;
type Query = Parameters<ApiClient["adminJobs"]["runs"]>[0];
type HistoryState = {
  data?: History | undefined;
  error?: string | undefined;
  /** Counts loaders; key `InfiniteScroll` on it so each starts its own. */
  generation: number;
  loadMoreError?: string | undefined;
  loadingMore: boolean;
  refreshing: boolean;
};
const initialState: HistoryState = {
  generation: 0,
  loadingMore: false,
  refreshing: false,
};

/** How long history waits between refreshes, for each page it has loaded. */
export const historyPollMs = 5_000;

/**
 * A job's runs, newest first, polled while they show. A page shown again (see
 * `PageStack`) keeps the runs it had and refreshes them, unless the server
 * now refuses them; another job or status starts over.
 */
export function useJobHistory(jobId: string, status: JobRun["status"] | "") {
  const [state, setState] = useState(initialState);
  const nextPage = useRef<() => Promise<boolean>>(undefined);
  const shown = useRef<{ data: History | undefined; list: string }>(undefined);
  useEffect(() => {
    const list = JSON.stringify([jobId, status]);
    const kept = shown.current?.list === list ? shown.current.data : undefined;
    shown.current = { data: kept, list };
    setState(({ generation }) => ({
      ...initialState,
      data: kept,
      generation: generation + 1,
    }));
    const loader = historyLoader(
      { ...(jobId ? { jobId } : {}), ...(status ? { status } : {}) },
      kept,
      (update) => {
        if ("data" in update) shown.current = { data: update.data, list };
        setState((current) => ({ ...current, ...update }));
      },
    );
    nextPage.current = loader.loadMore;
    loader.start();
    return loader.stop;
  }, [jobId, status]);
  const loadMore = useCallback(async () => {
    return (await nextPage.current?.()) ?? false;
  }, []);
  return { ...state, loadMore };
}

function historyLoader(
  query: Query,
  data: History | undefined,
  publish: (state: Partial<HistoryState>) => void,
) {
  let active = true;
  let busy = false;
  let pageCount = 1;
  let timer: ReturnType<typeof setTimeout>;
  function fail(cause: unknown, older: boolean) {
    const message = errorMessage(cause, "Could not load job history.");
    if (gone(cause)) {
      data = undefined;
      publish({ data, error: message, loadMoreError: undefined });
    } else publish(older ? { loadMoreError: message } : { error: message });
  }
  async function load(cursor?: string) {
    if (!active || busy) return false;
    busy = true;
    clearTimeout(timer);
    publish({ loadingMore: Boolean(cursor), refreshing: !cursor });
    try {
      if (cursor) {
        const next = await balebase().api.adminJobs.runs({ ...query, cursor });
        if (!active) return true;
        data = {
          ...next,
          runs: uniqueRuns([...(data?.runs ?? []), ...next.runs]),
        };
        pageCount++;
        publish({ data, loadMoreError: undefined });
      } else {
        const refreshed = await refreshHistory(
          query,
          data?.runs.at(-1),
          () => active,
        );
        if (!active) return true;
        data = refreshed.data;
        pageCount = refreshed.pageCount;
        publish({ data, error: undefined });
      }
    } catch (cause) {
      if (!active) return true;
      fail(cause, Boolean(cursor));
    } finally {
      busy = false;
      if (active) {
        publish({ loadingMore: false, refreshing: false });
        // Keep polling traffic proportional to time, even after many pages load.
        timer = setTimeout(() => void load(), historyPollMs * pageCount);
      }
    }
    return true;
  }
  return {
    start: () => void load(),
    loadMore: async () => {
      return data?.nextCursor ? load(data.nextCursor) : false;
    },
    stop: () => {
      active = false;
      clearTimeout(timer);
    },
  };
}

/** Refresh through the oldest loaded row so new runs never drop the reader's place. */
async function refreshHistory(
  query: Query,
  oldest: JobRun | undefined,
  active: () => boolean,
) {
  const data = await balebase().api.adminJobs.runs(query);
  let pageCount = 1;
  while (
    active() &&
    data.nextCursor &&
    oldest &&
    newerThan(data.runs.at(-1), oldest)
  ) {
    const next = await balebase().api.adminJobs.runs({
      ...query,
      cursor: data.nextCursor,
    });
    data.runs.push(...next.runs);
    data.nextCursor = next.nextCursor;
    pageCount++;
  }
  data.runs = uniqueRuns(data.runs);
  return { data, pageCount };
}

function newerThan(run: JobRun | undefined, boundary: JobRun) {
  return (
    run &&
    (run.createdAt > boundary.createdAt ||
      (run.createdAt === boundary.createdAt && run.runId > boundary.runId))
  );
}

function uniqueRuns(runs: JobRun[]) {
  return [...new Map(runs.map((run) => [run.runId, run])).values()];
}
