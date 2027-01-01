import { afterEach, describe, expect, it } from "bun:test";
import { installDom } from "../testing/dom";
import { addWorkspaceGuard, openSessionPage } from "./navigationGuard";

installDom({ url: "http://localhost:5173/finance?view=payees" });

let release: (() => void) | undefined;

afterEach(() => release?.());

/** Opens the page twice, as a double click does, moving on as it opens. */
function openTwice(opened: string[]) {
  const open = () =>
    openSessionPage((from) => {
      opened.push(from);
      window.history.pushState(null, "", "/add-account");
    });
  return Promise.all([open(), open()]);
}

describe("opening a page that can change the session", () => {
  it("opens it once saves are done, from where it was asked for", async () => {
    const saves = Promise.withResolvers<boolean>();
    release = addWorkspaceGuard(() => saves.promise);
    window.history.replaceState(null, "", "/finance?view=payees");
    const opened: string[] = [];
    const opening = openTwice(opened);
    await Bun.sleep(5);
    expect(opened).toEqual([]);
    saves.resolve(true);
    await opening;
    expect(opened).toEqual(["/finance?view=payees"]);
  });

  it("stays when saves are to be kept", async () => {
    release = addWorkspaceGuard(() => false);
    window.history.replaceState(null, "", "/finance");
    const opened: string[] = [];
    await openTwice(opened);
    expect(opened).toEqual([]);
  });

  it("does not pull back someone who has moved on", async () => {
    const saves = Promise.withResolvers<boolean>();
    release = addWorkspaceGuard(() => saves.promise);
    window.history.replaceState(null, "", "/finance");
    const opened: string[] = [];
    const opening = openTwice(opened);
    window.history.pushState(null, "", "/activity");
    saves.resolve(true);
    await opening;
    expect(opened).toEqual([]);
    expect(window.location.pathname).toBe("/activity");
  });
});
