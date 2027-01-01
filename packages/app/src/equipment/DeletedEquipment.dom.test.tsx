import { beforeAll, describe, expect, it } from "bun:test";
import type { DeletedEquipment as DeletedItem } from "@balebase/validators/equipment";
import { Activity } from "react";
import { installDom } from "../testing/dom";

const { click, mount, respond, settle } = installDom({
  url: "http://localhost:5173/equipment",
});
let DeletedEquipment: typeof import("./DeletedEquipment").DeletedEquipment;

beforeAll(async () => {
  // Loaded once the window is installed: React DOM checks for it on load.
  ({ DeletedEquipment } = await import("./DeletedEquipment"));
});

const owner = { email: "owner@example.com", id: "owner", name: "Olivia" };
const laptop: DeletedItem = {
  assignee: null,
  createdAt: "2026-10-01T00:00:00.000Z",
  deletedAt: "2026-10-20T00:00:00.000Z",
  deletedBy: owner,
  emailCount: 1,
  id: "laptop",
  make: "Apple",
  model: "MacBook Pro",
  purchaseDate: null,
  serialNumber: null,
  type: "computer",
  updatedAt: "2026-10-01T00:00:00.000Z",
};

/** Serves the deleted list, holding each restore until `finish` runs. */
function serve() {
  const restore = Promise.withResolvers<void>();
  const requests: string[] = [];
  respond(async (url, init) => {
    requests.push(`${init?.method ?? "GET"} ${url.pathname}`);
    if (url.pathname === "/api/equipment/laptop/restore") {
      await restore.promise;
      const { deletedAt: _at, deletedBy: _by, ...equipment } = laptop;
      return Response.json({ equipment });
    }
    return Response.json({ canManage: true, equipment: [laptop] });
  });
  return { finish: restore.resolve, requests };
}

async function chooseRestore() {
  await click("Actions for Apple MacBook Pro");
  await click(
    [...document.querySelectorAll('[role="menuitem"]')].find(
      (entry) => entry.textContent === "Restore",
    ),
  );
}

/** How many times the list above was asked to load again. */
let relisted = 0;
const relist = async () => {
  relisted += 1;
};

/** The section in a page that can be hidden and shown again. */
function pages() {
  const visited: string[] = [];
  const page = (mode: "hidden" | "visible") => (
    <Activity mode={mode}>
      <DeletedEquipment
        onNavigate={(pathname) => visited.push(pathname)}
        onRestored={relist}
      />
    </Activity>
  );
  return { page, visited };
}

describe("DeletedEquipment", () => {
  it("restores an item and opens it", async () => {
    const { finish, requests } = serve();
    const visited: string[] = [];
    const { container } = await mount(
      <DeletedEquipment
        onNavigate={(pathname) => visited.push(pathname)}
        onRestored={relist}
      />,
    );
    await settle();
    expect(container.textContent).toContain(`by ${owner.name}`);
    await chooseRestore();
    expect(visited).toEqual([]);
    finish();
    await settle();
    expect(requests).toContain("POST /api/equipment/laptop/restore");
    expect(visited).toEqual(["/equipment/laptop"]);
  });

  it("stays put when a restore finishes after the section closed", async () => {
    const { finish, requests } = serve();
    const visited: string[] = [];
    const { unmount } = await mount(
      <DeletedEquipment
        onNavigate={(pathname) => visited.push(pathname)}
        onRestored={relist}
      />,
    );
    await settle();
    await chooseRestore();
    await unmount();
    finish();
    await settle();
    expect(requests).toContain("POST /api/equipment/laptop/restore");
    expect(visited).toEqual([]);
  });

  it("opens a restored item once, not again when its list is shown again", async () => {
    const { finish, requests } = serve();
    const { page, visited } = pages();
    const view = await mount(page("visible"));
    await settle();
    await chooseRestore();
    finish();
    await settle();
    expect(visited).toEqual(["/equipment/laptop"]);
    await view.render(page("hidden"));
    await view.render(page("visible"));
    await settle();
    expect(visited).toEqual(["/equipment/laptop"]);
    // The list can restore the next one.
    await chooseRestore();
    await settle();
    expect(
      requests.filter((request) => request.startsWith("POST")),
    ).toHaveLength(2);
  });

  it("reads both lists again when a restore finishes after returning", async () => {
    const { finish, requests } = serve();
    const { page, visited } = pages();
    const view = await mount(page("visible"));
    await settle();
    await chooseRestore();
    await view.render(page("hidden"));
    await view.render(page("visible"));
    await settle();
    const reads = () =>
      requests.filter((request) => request.startsWith("GET")).length;
    const before = { reads: reads(), relisted };
    finish();
    await settle();
    expect(visited).toEqual([]);
    expect({ reads: reads(), relisted }).toEqual({
      reads: before.reads + 1,
      relisted: before.relisted + 1,
    });
  });

  it("opens nothing on return when a restore finished meanwhile", async () => {
    const { finish } = serve();
    const { page, visited } = pages();
    const view = await mount(page("visible"));
    await settle();
    await chooseRestore();
    await view.render(page("hidden"));
    finish();
    await settle();
    await view.render(page("visible"));
    await settle();
    expect(visited).toEqual([]);
  });
});
