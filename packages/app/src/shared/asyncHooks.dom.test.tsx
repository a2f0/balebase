import { describe, expect, it } from "bun:test";
import { ApiError } from "@balebase/client-sdk";
import { Activity, act, StrictMode, useCallback } from "react";
import { installDom } from "../testing/dom";
import { useAction } from "./useAction";
import { useClipboard } from "./useClipboard";
import { useCursorPages } from "./useCursorPages";
import { useLoad } from "./useLoad";

const { mount, stubClipboard } = installDom();

// Each renderHook call keeps the same hook identity across all rerenders.
function HookProbe<Props, Result>({
  hook,
  props,
  onResult,
}: {
  hook: (props: Props) => Result;
  props: Props;
  onResult: (result: Result) => void;
}) {
  onResult(hook(props));
  return null;
}

/** Renders a hook and returns a getter for its latest result. */
async function renderHook<Props, Result>(
  hook: (props: Props) => Result,
  props: Props,
) {
  let result: Result | undefined;
  const onResult = (next: Result) => {
    result = next;
  };
  const view = await mount(
    <HookProbe hook={hook} props={props} onResult={onResult} />,
  );
  return {
    current: () => result as Result,
    rerender: (next: Props) =>
      view.render(<HookProbe hook={hook} props={next} onResult={onResult} />),
  };
}

/** Renders a hook in a page that can be left and shown again. */
async function renderPage<Result>(hook: () => Result) {
  let result: Result | undefined;
  const onResult = (next: Result) => {
    result = next;
  };
  const page = (mode: "hidden" | "visible") => (
    <Activity mode={mode}>
      <HookProbe hook={hook} onResult={onResult} props={{}} />
    </Activity>
  );
  const view = await mount(page("visible"));
  return {
    current: () => result as Result,
    async leaveAndReturn() {
      await view.render(page("hidden"));
      await view.render(page("visible"));
    },
  };
}

function deferred<T>() {
  return Promise.withResolvers<T>();
}

describe("useLoad", () => {
  it("drops a response that arrives after a newer key's", async () => {
    const pending = new Map([
      ["a", deferred<string>()],
      ["b", deferred<string>()],
    ]);
    const hook = await renderHook(
      ({ id }: { id: string }) =>
        useLoad(
          useCallback(() => pending.get(id)?.promise ?? Promise.reject(), [id]),
          "Could not load.",
        ),
      { id: "a" },
    );
    expect(hook.current().loading).toBe(true);
    await hook.rerender({ id: "b" });
    await act(async () => pending.get("b")?.resolve("b data"));
    await act(async () => pending.get("a")?.resolve("a data"));
    expect(hook.current().data).toBe("b data");
    expect(hook.current().loading).toBe(false);
  });

  it("keeps data while reloading and shows a readable error", async () => {
    let calls = 0;
    const hook = await renderHook(
      ({ load }: { load: () => Promise<number> }) =>
        useLoad(load, "Could not load."),
      {
        load: async () => {
          calls += 1;
          if (calls > 1) throw new TypeError("Failed to fetch");
          return calls;
        },
      },
    );
    expect(hook.current().data).toBe(1);
    await act(() => hook.current().reload());
    expect(hook.current().data).toBe(1);
    expect(hook.current().error).toBe(
      "Could not connect. Check your connection and try again.",
    );
    expect(hook.current().loading).toBe(false);
  });

  it("lets a reload supersede the load still in flight", async () => {
    const responses = [deferred<string>(), deferred<string>()];
    let calls = 0;
    const load = () =>
      (responses[calls++] as PromiseWithResolvers<string>).promise;
    const hook = await renderHook(
      ({ load }: { load: () => Promise<string> }) =>
        useLoad(load, "Could not load."),
      { load },
    );
    let reloaded: Promise<boolean> | undefined;
    await act(async () => {
      reloaded = hook.current().reload();
    });
    await act(async () => responses[1]?.resolve("fresh"));
    await act(async () => responses[0]?.resolve("stale"));
    expect(await reloaded).toBe(true);
    expect(hook.current().data).toBe("fresh");
  });

  it("keeps what a page showed while it loads again on return, unless refused", async () => {
    const responses = [
      deferred<string>(),
      deferred<string>(),
      deferred<string>(),
    ];
    let calls = 0;
    const load = () =>
      (responses[calls++] as PromiseWithResolvers<string>).promise;
    let shown: ReturnType<typeof useLoad<string>> | undefined;
    const hook = () => useLoad(load, "Could not load.");
    const onResult = (next: typeof shown) => {
      shown = next;
    };
    const page = (mode: "hidden" | "visible") => (
      <Activity mode={mode}>
        <HookProbe hook={hook} onResult={onResult} props={{}} />
      </Activity>
    );
    const view = await mount(page("visible"));
    await act(async () => responses[0]?.resolve("first"));

    await view.render(page("hidden"));
    await view.render(page("visible"));
    expect(shown).toMatchObject({ data: "first", loading: true });
    await act(async () => responses[1]?.resolve("second"));
    expect(shown).toMatchObject({ data: "second", loading: false });

    await view.render(page("hidden"));
    await view.render(page("visible"));
    await act(async () =>
      responses[2]?.reject(
        new ApiError(new Response(null, { status: 403 }), {
          error: "Access ended.",
        }),
      ),
    );
    expect(shown).toMatchObject({ data: undefined, error: "Access ended." });
  });

  it("reloads with the newest loader when called from an older render", async () => {
    const requested: string[] = [];
    const loaders = new Map<string, () => Promise<string>>();
    const loaderFor = (id: string) => {
      let loader = loaders.get(id);
      if (!loader) {
        loader = async () => {
          requested.push(id);
          return id;
        };
        loaders.set(id, loader);
      }
      return loader;
    };
    const hook = await renderHook(
      ({ id }: { id: string }) => useLoad(loaderFor(id), "Could not load."),
      { id: "a" },
    );
    const staleReload = hook.current().reload;
    await hook.rerender({ id: "b" });
    await act(() => staleReload());
    expect(requested).toEqual(["a", "b", "b"]);
    expect(hook.current().data).toBe("b");
  });
});

describe("useAction", () => {
  it("forgets the outcome a page showed once it is hidden", async () => {
    const page = await renderPage(() => useAction("Could not save."));
    await act(
      async () => void (await page.current().run(async () => {}, "Saved.")),
    );
    expect(page.current().notice).toBe("Saved.");
    await page.leaveAndReturn();
    expect(page.current().notice).toBeUndefined();
  });

  it("reports busy, success notices, and mapped errors", async () => {
    const hook = await renderHook(() => useAction("Could not save."), {});
    const work = deferred<number>();
    let finished: Promise<boolean> | undefined;
    await act(async () => {
      finished = hook.current().run(
        () => work.promise,
        (count) => `Saved ${count}.`,
      );
    });
    expect(hook.current().busy).toBe(true);
    await act(async () => work.resolve(2));
    expect(await finished).toBe(true);
    expect(hook.current()).toMatchObject({
      busy: false,
      error: undefined,
      notice: "Saved 2.",
    });

    let failed: boolean | undefined;
    await act(async () => {
      failed = await hook.current().run(async () => {
        throw new DOMException("Slow", "TimeoutError");
      }, "Saved.");
    });
    expect(failed).toBe(false);
    expect(hook.current()).toMatchObject({
      busy: false,
      error: "The request took too long. Try again.",
      notice: undefined,
    });
  });
});

it("forgets what was copied once the page is hidden", async () => {
  stubClipboard(async () => undefined);
  const page = await renderPage(useClipboard);
  await act(() => page.current().copy("12-3456789"));
  expect(page.current().notice?.message).toBe("Copied to clipboard.");
  await page.leaveAndReturn();
  expect(page.current().notice).toBeUndefined();
});

describe("useCursorPages", () => {
  it("appends later pages and reloads from the first", async () => {
    const requests: (string | undefined)[] = [];
    const fetchPage = async (cursor?: string) => {
      requests.push(cursor);
      return cursor
        ? { items: ["c"], nextCursor: null }
        : { items: ["a", "b"], nextCursor: "next" };
    };
    const hook = await renderHook(
      ({ fetch }: { fetch: typeof fetchPage }) =>
        useCursorPages(fetch, "Could not load."),
      { fetch: fetchPage },
    );
    expect(hook.current().items).toEqual(["a", "b"]);
    await act(async () => {
      expect(await hook.current().loadMore()).toBe(true);
    });
    expect(hook.current().items).toEqual(["a", "b", "c"]);
    expect(hook.current().nextCursor).toBeNull();
    await act(async () => {
      expect(await hook.current().loadMore()).toBe(false);
    });
    await act(async () => hook.current().reload());
    expect(hook.current().items).toEqual(["a", "b"]);
    expect(requests).toEqual([undefined, "next", undefined]);
  });

  it("keeps its items when what it reloads with comes back unchanged", async () => {
    let people = [{ id: "olivia", roles: ["owner"] }];
    const load = async () => structuredClone({ people });
    const fetchPage = async (cursor?: string) =>
      cursor
        ? { items: ["c"], nextCursor: null }
        : { items: ["a", "b"], nextCursor: "next" };
    const hook = () => {
      const { data } = useLoad(load, "Could not load.");
      return { ...useCursorPages(fetchPage, "Could not load.", data), data };
    };
    const shown = await renderPage(hook);
    await act(async () => void (await shown.current().loadMore()));
    expect(shown.current().items).toEqual(["a", "b", "c"]);
    const { data } = shown.current();
    await shown.leaveAndReturn();
    expect(shown.current().data).toBe(data);
    expect(shown.current().items).toEqual(["a", "b", "c"]);
    // Changed, it starts the list over, as a refresh does.
    people = [{ id: "olivia", roles: ["member"] }];
    await shown.leaveAndReturn();
    expect(shown.current().data).toEqual({ people });
    expect(shown.current().items).toEqual(["a", "b"]);
  });

  it("reads as many items again when its page is shown again", async () => {
    const requests: (string | undefined)[] = [];
    let first = ["a", "b"];
    const fetchPage = async (cursor?: string) => {
      requests.push(cursor);
      return cursor
        ? { items: ["c"], nextCursor: "later" }
        : { items: first, nextCursor: "next" };
    };
    const hook = () => useCursorPages(fetchPage, "Could not load.");
    let shown: ReturnType<typeof hook> | undefined;
    const onResult = (next: typeof shown) => {
      shown = next;
    };
    const page = (mode: "hidden" | "visible") => (
      <Activity mode={mode}>
        <HookProbe hook={hook} onResult={onResult} props={{}} />
      </Activity>
    );
    const view = await mount(page("visible"));
    await act(async () => void (await shown?.loadMore()));
    expect(shown?.items).toEqual(["a", "b", "c"]);

    requests.length = 0;
    first = ["new", "b"];
    await view.render(page("hidden"));
    await view.render(page("visible"));
    expect(requests).toEqual([undefined, "next"]);
    expect(shown?.items).toEqual(["new", "b", "c"]);
  });

  it("drops a later page that arrives after the list changed", async () => {
    const stale = deferred<{ items: string[]; nextCursor: null }>();
    const pages = (view: string) => async (cursor?: string) =>
      cursor ? stale.promise : { items: [view], nextCursor: "next" };
    const active = pages("active");
    const deleted = pages("deleted");
    const hook = await renderHook(
      ({ fetch }: { fetch: ReturnType<typeof pages> }) =>
        useCursorPages(fetch, "Could not load."),
      { fetch: active },
    );
    let loaded: Promise<boolean> | undefined;
    await act(async () => {
      loaded = hook.current().loadMore();
    });
    expect(hook.current().loadingMore).toBe(true);
    await hook.rerender({ fetch: deleted });
    expect(hook.current().loadingMore).toBe(false);
    await act(async () =>
      stale.resolve({ items: ["stale"], nextCursor: null }),
    );
    await loaded;
    expect(hook.current().items).toEqual(["deleted"]);
    expect(hook.current().nextCursor).toBe("next");
  });

  it("keeps the loaded items on screen while a refresh loads", async () => {
    let first = deferred<{ items: string[]; nextCursor: string | null }>();
    const requests: (string | undefined)[] = [];
    const fetchPage = async (cursor?: string) => {
      requests.push(cursor);
      return cursor ? { items: ["c"], nextCursor: null } : first.promise;
    };
    const hook = await renderHook(
      ({
        fetch,
        refreshKey,
      }: {
        fetch: typeof fetchPage;
        refreshKey: number;
      }) => useCursorPages(fetch, "Could not load.", refreshKey),
      { fetch: fetchPage, refreshKey: 0 },
    );
    await act(async () => first.resolve({ items: ["a"], nextCursor: "next" }));
    expect(hook.current().items).toEqual(["a"]);
    expect(hook.current().refreshing).toBe(false);

    first = deferred();
    await hook.rerender({ fetch: fetchPage, refreshKey: 1 });
    expect(hook.current().items).toEqual(["a"]);
    expect(hook.current().nextCursor).toBe("next");
    expect(hook.current().refreshing).toBe(true);
    await act(async () => {
      expect(await hook.current().loadMore()).toBe(false);
    });
    await act(async () => first.resolve({ items: ["b"], nextCursor: null }));
    expect(hook.current().items).toEqual(["b"]);
    expect(hook.current().refreshing).toBe(false);
    expect(requests).toEqual([undefined, undefined]);

    // A different list still clears the old one while it loads.
    first = deferred();
    await hook.rerender({
      fetch: async (cursor?: string) => fetchPage(cursor),
      refreshKey: 1,
    });
    expect(hook.current().items).toBeUndefined();
    await act(async () => first.resolve({ items: ["d"], nextCursor: null }));
    expect(hook.current().items).toEqual(["d"]);
  });

  it("lets only the newest first page finish when a reload replaces one", async () => {
    const pages = [
      deferred<{ items: string[]; nextCursor: string | null }>(),
      deferred<{ items: string[]; nextCursor: string | null }>(),
    ];
    let calls = 0;
    const fetchPage = async () => {
      const next = pages[calls++];
      if (!next) throw new Error("Unexpected request");
      return next.promise;
    };
    const hook = await renderHook(
      ({ fetch }: { fetch: typeof fetchPage }) =>
        useCursorPages(fetch, "Could not load."),
      { fetch: fetchPage },
    );
    await act(async () => hook.current().reload());
    expect(calls).toBe(2);
    await act(async () =>
      pages[0]?.resolve({ items: ["replaced"], nextCursor: "old" }),
    );
    expect(hook.current().items).toBeUndefined();
    expect(hook.current().refreshing).toBe(true);
    await act(async () =>
      pages[1]?.resolve({ items: ["b"], nextCursor: null }),
    );
    expect(hook.current().items).toEqual(["b"]);
    expect(hook.current().refreshing).toBe(false);
  });

  it("loads once Strict Mode has mounted, unmounted, and mounted it", async () => {
    const pages: PromiseWithResolvers<{
      items: string[];
      nextCursor: string | null;
    }>[] = [];
    const fetchPage = () => {
      const page = deferred<{ items: string[]; nextCursor: string | null }>();
      pages.push(page);
      return page.promise;
    };
    let result: ReturnType<typeof useCursorPages<string>> | undefined;
    await mount(
      <StrictMode>
        <HookProbe
          hook={() => useCursorPages(fetchPage, "Could not load.")}
          props={undefined}
          onResult={(next) => {
            result = next;
          }}
        />
      </StrictMode>,
    );
    expect(pages).toHaveLength(2);
    // The first mount's request ends with its own cleanup's abort.
    await act(async () =>
      pages[0]?.reject(new DOMException("Aborted", "AbortError")),
    );
    await act(async () =>
      pages[1]?.resolve({ items: ["a"], nextCursor: null }),
    );
    expect(result).toMatchObject({
      error: undefined,
      items: ["a"],
      refreshing: false,
    });
  });

  it("keeps loaded items and shows the error when a later page fails", async () => {
    const fetchPage = async (cursor?: string) => {
      if (cursor) throw new TypeError("Load failed");
      return { items: ["a"], nextCursor: "next" };
    };
    const hook = await renderHook(
      ({ fetch }: { fetch: typeof fetchPage }) =>
        useCursorPages(fetch, "Could not load."),
      { fetch: fetchPage },
    );
    await act(async () => {
      await hook.current().loadMore();
    });
    expect(hook.current().items).toEqual(["a"]);
    expect(hook.current().nextCursor).toBe("next");
    expect(hook.current().error).toBe(
      "Could not connect. Check your connection and try again.",
    );
  });
});
