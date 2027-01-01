import { describe, expect, it } from "bun:test";
import { Toast, ToastProvider } from "@balebase/ui/react";
import { act, useEffect, useState } from "react";
import { installDom } from "../testing/dom";
import { visits } from "../testing/visits";
import { BackLink } from "./BackLink";
import { PageRouteProvider, useReturn } from "./PageRoute";
import { PageStack } from "./PageStack";
import type { Route } from "./route";

const { click, mount } = installDom({ url: "http://localhost:5173/list" });

const isRecord = (pathname: string) => pathname.startsWith("/list/");

interface Workspace {
  access?: string;
  discardWhen?: (discard: () => void) => () => void;
  navigate?: (path: string) => void;
  stepBack?: (accepts: (pathname: string) => boolean) => boolean;
}

const never = () => undefined;

/** The workspace at `route`: `/list`, or a record of it. */
function workspace(
  route: Route,
  {
    access = "member",
    discardWhen = never as never,
    navigate = never,
    stepBack = () => false,
  }: Workspace = {},
) {
  return (
    <PageRouteProvider
      value={{ isShown: () => true, navigate, route, stepBack }}
    >
      <PageStack
        access={access}
        discardWhen={discardWhen}
        pageFor={(pathname) => ({ kept: !isRecord(pathname), name: pathname })}
        render={({ navigate, route: { pathname } }) =>
          isRecord(pathname) ? (
            <RecordPage onNavigate={navigate} pathname={pathname} />
          ) : (
            <List onNavigate={navigate} />
          )
        }
      />
    </PageRouteProvider>
  );
}

const effects: string[] = [];

/** What the list, or the record, opened last was given to open another. */
let openRecord: (path: string) => void = never;

function List({ onNavigate }: { onNavigate: (path: string) => void }) {
  const [count, setCount] = useState(0);
  openRecord = onNavigate;
  useEffect(() => {
    effects.push("shown");
    return () => {
      effects.push("hidden");
    };
  }, []);
  return (
    <>
      <button onClick={() => setCount(count + 1)} type="button">
        List {count}
      </button>
      <Toast tone="danger">Could not refresh.</Toast>
    </>
  );
}

let finishDeletion: () => void = never;

function RecordPage({
  onNavigate,
  pathname,
}: {
  onNavigate: (path: string) => void;
  pathname: string;
}) {
  const goBack = useReturn(onNavigate);
  finishDeletion = () => goBack("/list");
  openRecord = onNavigate;
  return (
    <p>
      Record {pathname}
      <BackLink href="/list" onNavigate={onNavigate}>
        All records
      </BackLink>
    </p>
  );
}

describe("PageStack", () => {
  it("hides a page's toasts with it", async () => {
    const visit = visits("/list");
    const page = (route: Route) => (
      <ToastProvider>{workspace(route)}</ToastProvider>
    );
    const view = await mount(page(visit.opened));
    const toast = () => document.querySelector<HTMLElement>(".toast");
    expect(toast()?.style.display).toBe("");
    await view.render(page(visit.push("/list/a")));
    expect(toast()?.style.display).toBe("none");
  });

  it("returns on Back to the list as it was left, its effects paused meanwhile", async () => {
    effects.length = 0;
    const visit = visits("/list");
    const view = await mount(workspace(visit.opened));
    const list = () => view.container.querySelector("button");
    await click(list());
    await click(list());

    await view.render(workspace(visit.push("/list/a")));
    expect(view.container.textContent).toContain("Record /list/a");
    expect(list()?.style.display).toBe("none");
    expect(effects).toEqual(["shown", "hidden"]);

    await view.render(workspace(visit.back()));
    expect(list()?.style.display).toBe("");
    expect(list()?.textContent).toBe("List 2");
    expect(view.container.textContent).not.toContain("Record");
    expect(effects).toEqual(["shown", "hidden", "shown"]);
  });

  it("opens the list afresh from a link", async () => {
    const visit = visits("/list");
    const view = await mount(workspace(visit.opened));
    await click(view.container.querySelector("button"));
    await view.render(workspace(visit.push("/list/a")));
    await view.render(workspace(visit.push("/list")));
    const lists = [...view.container.querySelectorAll("button")];
    expect(lists.map(({ textContent }) => textContent)).toEqual([
      "List 1",
      "List 0",
    ]);
    expect(lists.map(({ style }) => style.display)).toEqual(["none", ""]);
  });

  it("drops hidden lists when told to, or when access changes", async () => {
    let discard: () => void = never;
    const discardWhen = (next: () => void) => {
      discard = next;
      return never;
    };
    const visit = visits("/list");
    const view = await mount(workspace(visit.opened, { discardWhen }));
    const list = () => view.container.querySelector("button");
    await click(list());
    // The page on screen handles what it shows itself.
    await act(async () => discard());
    expect(list()?.textContent).toBe("List 1");

    await view.render(workspace(visit.push("/list/a"), { discardWhen }));
    await act(async () => discard());
    expect(list()).toBeNull();
    await view.render(workspace(visit.back(), { discardWhen }));
    expect(list()?.textContent).toBe("List 0");

    await click(list());
    const record = visit.push("/list/a");
    await view.render(workspace(record, { discardWhen }));
    expect(list()?.textContent).toBe("List 1");
    await view.render(workspace(record, { access: "none", discardWhen }));
    expect(list()).toBeNull();
  });
});

describe("useReturn", () => {
  it("steps back to the list the record was opened from, or else opens it", async () => {
    const visit = visits("/list");
    const opened: string[] = [];
    let previous = "/list";
    const moves: Workspace = {
      navigate: (path) => opened.push(path),
      stepBack: (accepts) => {
        if (!accepts(previous)) return false;
        opened.push("back");
        return true;
      },
    };
    const view = await mount(workspace(visit.opened, moves));
    await view.render(workspace(visit.push("/list/a"), moves));
    const link = view.container.querySelector("a");
    expect(link?.getAttribute("href")).toBe("/list");
    await click(link);
    previous = "/account";
    await click(link);
    expect(opened).toEqual(["back", "/list"]);
  });

  it("goes nowhere for what finishes after its page was left", async () => {
    const visit = visits("/list");
    const opened: string[] = [];
    const moves = { navigate: (path: string) => void opened.push(path) };
    const view = await mount(workspace(visit.opened, moves));
    const uploaded = openRecord;
    await view.render(workspace(visit.push("/list/a"), moves));
    const saved = openRecord;
    uploaded("/list/uploaded");
    await view.render(workspace(visit.back(), moves));
    // Back on the list by now, but what was started before is still late.
    uploaded("/list/uploaded");
    saved("/list/saved");
    expect(opened).toEqual([]);
    openRecord("/list/b");
    expect(opened).toEqual(["/list/b"]);
  });

  it("goes nowhere once the workspace itself has gone", async () => {
    const visit = visits("/list/a");
    const opened: string[] = [];
    const view = await mount(
      workspace(visit.opened, {
        navigate: (path) => void opened.push(path),
        stepBack: () => {
          opened.push("back");
          return true;
        },
      }),
    );
    const open = openRecord;
    await view.render(<p>Another organization</p>);
    open("/list/b");
    finishDeletion();
    expect(opened).toEqual([]);
  });

  it("goes nowhere once the person has left the record", async () => {
    const visit = visits("/list");
    const opened: string[] = [];
    const moves = { navigate: (path: string) => void opened.push(path) };
    const view = await mount(workspace(visit.opened, moves));
    await view.render(workspace(visit.push("/list/a"), moves));
    const late = finishDeletion;
    await view.render(workspace(visit.back(), moves));
    late();
    expect(opened).toEqual([]);
  });
});
