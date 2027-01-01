import { afterEach, describe, expect, it } from "bun:test";
import {
  addNavigationGuard,
  addWorkspaceGuard,
  canLeaveWorkspace,
  guardWorkspaceChange,
} from "./navigationGuard";

const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));
const removals: (() => void)[] = [];

afterEach(() => {
  for (const remove of removals.splice(0)) remove();
});

describe("changing account or organization", () => {
  /** Runs a change past both kinds of guard; returns what happened. */
  async function change(workspaceAnswer: boolean, editorAnswer: boolean) {
    const order: string[] = [];
    removals.push(
      addNavigationGuard(() => {
        order.push("editor");
        return editorAnswer;
      }),
      addWorkspaceGuard(async () => {
        await nextTask();
        order.push("saves");
        return workspaceAnswer;
      }),
    );
    await guardWorkspaceChange(async () => {
      order.push("changed");
    })();
    return order;
  }

  it("waits for background saves, then asks about what an editor holds", async () => {
    expect(await change(true, true)).toEqual(["saves", "editor", "changed"]);
  });

  it("stays when saves are to be kept", async () => {
    expect(await change(false, true)).toEqual(["saves"]);
  });

  it("stays when an editor's work is to be kept", async () => {
    expect(await change(true, false)).toEqual(["saves", "editor"]);
  });

  it("asks once for changes that overlap", async () => {
    let asked = 0;
    removals.push(
      addWorkspaceGuard(async () => {
        asked++;
        await nextTask();
        return true;
      }),
    );
    expect(
      await Promise.all([canLeaveWorkspace(), canLeaveWorkspace()]),
    ).toEqual([true, true]);
    expect(asked).toBe(1);
    await canLeaveWorkspace();
    expect(asked).toBe(2);
  });
});
