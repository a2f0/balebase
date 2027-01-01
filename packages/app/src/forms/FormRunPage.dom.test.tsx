import { describe, expect, it } from "bun:test";
import { DialogHost } from "@balebase/ui/react";
import type { FormDetail } from "@balebase/validators/forms";
import { act } from "react";
import { PageRouteProvider } from "../routing/PageRoute";
import { installDom } from "../testing/dom";
import { visits } from "../testing/visits";
import { FormRunPage } from "./FormRunPage";

const { button, click, mount, respond, settle } = installDom({
  url: "http://localhost:5173/forms/run-1",
});
let container: HTMLElement;

function detail(revision: number, response: string): FormDetail {
  return {
    form: {
      answerActivity: {},
      completedAt: null,
      createdAt: "2026-10-02T12:00:00.000Z",
      createdBy: { email: "sam@example.com", id: "user-1", name: "Sam" },
      deletedAt: null,
      deletedBy: null,
      definition: {
        sections: [
          {
            id: "section",
            items: [
              {
                id: "check",
                prompt: "Exits clear",
                required: true,
                responseType: "check",
              },
            ],
            title: "Safety",
          },
        ],
        version: 1,
      },
      id: "run-1",
      project: { deleted: false, id: "project-1", name: "Riverside clinic" },
      responses: { check: response },
      revision,
      status: "in_progress",
      templateId: null,
      templateName: "Fire safety",
      templateVersion: 1,
      updatedAt: "2026-10-02T12:00:00.000Z",
    },
    issues: [],
    members: [],
  };
}

describe("form save conflicts, mounted", () => {
  it("sends the loaded revision, preserves unsaved answers on conflict, and reloads the newer revision", async () => {
    const writes: unknown[] = [];
    let reads = 0;
    respond(async (url, init) => {
      expect(init?.credentials).toBe("include");
      if (url.href.endsWith("/activity")) {
        return Response.json({ events: [], nextCursor: null });
      }
      if (init?.method === "POST") {
        return Response.json({ issueId: "issue-1" }, { status: 201 });
      }
      if (init?.method === "PATCH") {
        writes.push(JSON.parse(String(init.body)));
        return writes.length === 1
          ? Response.json(
              { error: "This form has changed. Reload it before saving." },
              { status: 409 },
            )
          : Response.json({
              status: "in_progress",
              updatedAt: "2026-10-02T12:01:00.000Z",
            });
      }
      reads += 1;
      return Response.json(
        detail(reads === 1 ? 3 : 4, reads === 1 ? "pass" : "fail"),
      );
    });
    ({ container } = await mount(
      <FormRunPage id="run-1" onNavigate={() => {}} />,
    ));
    await settle();
    await click("N/A");
    expect(container.textContent).toContain("Unsaved answer");
    await click("Save");
    expect(writes[0]).toEqual({
      expectedRevision: 3,
      responses: { check: "na" },
      status: "in_progress",
    });
    expect(reads).toBe(1);
    expect(container.textContent).toContain("This form has changed");
    expect(
      container.querySelector('button[aria-pressed="true"]')?.textContent,
    ).toBe("N/A");
    expect(container.textContent).toContain("Unsaved answer");
    await click("Fail");
    await click("Create issue");
    expect(reads).toBe(2);
    expect(container.textContent).toContain("This form has changed");
    expect(container.textContent).toContain("Unsaved answer");
    await click("Reload form");
    expect(reads).toBe(3);
    expect(
      container.querySelector('button[aria-pressed="true"]')?.textContent,
    ).toBe("Fail");
    expect(container.textContent).not.toContain("This form has changed");
    expect(container.textContent).not.toContain("Unsaved answer");
    await click("Save");
    expect(writes[1]).toEqual({
      expectedRevision: 4,
      responses: { check: "fail" },
      status: "in_progress",
    });
  });
});

describe("answering while a save runs, mounted", () => {
  it("keeps an answer changed while the save was in flight", async () => {
    const saving = Promise.withResolvers<void>();
    let reads = 0;
    respond(async (url, init) => {
      if (url.href.endsWith("/activity")) {
        return Response.json({ events: [], nextCursor: null });
      }
      if (init?.method === "PATCH") {
        await saving.promise;
        return Response.json({
          status: "in_progress",
          updatedAt: "2026-10-02T12:01:00.000Z",
        });
      }
      reads += 1;
      // The save stored "pass"; the reload shows the stored answer.
      return Response.json(detail(reads === 1 ? 3 : 4, "pass"));
    });
    ({ container } = await mount(
      <FormRunPage id="run-1" onNavigate={() => {}} />,
    ));
    await settle();
    await click("Save");
    await click("N/A");
    await act(async () => saving.resolve());
    await settle();
    expect(reads).toBe(2);
    expect(container.textContent).toContain("Form saved.");
    expect(
      container.querySelector('button[aria-pressed="true"]')?.textContent,
    ).toBe("N/A");
    expect(container.textContent).toContain("Unsaved answer");
  });
});

describe("discarding a form, mounted", () => {
  it("asks first, then shows the discarded form read-only", async () => {
    const requests: string[] = [];
    let discarded = false;
    const navigated: string[] = [];
    respond(async (url, init) => {
      const method = init?.method ?? "GET";
      requests.push(`${method} ${url.pathname}`);
      if (url.href.endsWith("/activity")) {
        return Response.json({ events: [], nextCursor: null });
      }
      if (method === "DELETE") {
        discarded = true;
        return Response.json({ deletedAt: "2026-10-14T12:00:00.000Z" });
      }
      const loaded = detail(2, "pass");
      if (discarded) {
        loaded.form.deletedAt = "2026-10-14T12:00:00.000Z";
        loaded.form.deletedBy = {
          email: "alex@example.com",
          id: "user-2",
          name: "Alex",
        };
      }
      return Response.json(loaded);
    });
    ({ container } = await mount(
      <>
        <DialogHost />
        <FormRunPage
          id="run-1"
          onNavigate={(pathname) => navigated.push(pathname)}
        />
      </>,
    ));
    await settle();
    expect(buttonLabels()).toContain("Save");
    expect(buttonLabels()).not.toContain("Save draft");

    await click("Discard form");
    expect(document.querySelector("dialog[open]")?.textContent).toContain(
      "Discard “Fire safety”?",
    );
    await answerDialog("Cancel");
    expect(requests.filter((request) => request.startsWith("DELETE"))).toEqual(
      [],
    );

    await click("Discard form");
    await answerDialog("Discard form");
    expect(requests.filter((request) => request.startsWith("DELETE"))).toEqual([
      "DELETE /api/forms/runs/run-1",
    ]);
    expect(container.textContent).toContain("Form discarded.");
    expect(container.textContent).toContain(
      "Discarded by Alex · alex@example.com",
    );
    for (const label of ["Save", "Complete form", "Discard form"]) {
      expect(buttonLabels()).not.toContain(label);
    }
    const pass = [...container.querySelectorAll("button")].find(
      (element) => element.textContent === "Pass",
    );
    // Browsers disable every control inside a disabled fieldset.
    const readOnly = container.querySelector<HTMLFieldSetElement>(
      "fieldset.runEditable",
    );
    expect(readOnly?.hasAttribute("disabled")).toBe(true);
    expect(pass && readOnly?.contains(pass)).toBe(true);

    await click(container.querySelector(".runBack"));
    expect(navigated).toEqual(["/forms?view=deleted"]);
  });
});

describe("leaving a discarded form, mounted", () => {
  it("steps back to the list of forms it was opened from", async () => {
    const discarded = detail(2, "pass");
    discarded.form.deletedAt = "2026-10-14T12:00:00.000Z";
    respond((url) =>
      url.href.endsWith("/activity")
        ? Response.json({ events: [], nextCursor: null })
        : Response.json(discarded),
    );
    const navigated: string[] = [];
    const navigate = (path: string) => void navigated.push(path);
    const stepped: boolean[] = [];
    ({ container } = await mount(
      <PageRouteProvider
        value={{
          isShown: () => true,
          navigate,
          route: visits("/forms/run-1").opened,
          stepBack: (accepts) => {
            stepped.push(accepts("/forms", ""), accepts("/projects/p", ""));
            return true;
          },
        }}
      >
        <FormRunPage id="run-1" onNavigate={navigate} />
      </PageRouteProvider>,
    ));
    await settle();
    await click(container.querySelector(".runBack"));
    expect(stepped).toEqual([true, false]);
    expect(navigated).toEqual([]);
  });
});

describe("discarding a form whose reload fails, mounted", () => {
  it("keeps the page read-only from the discard response alone", async () => {
    let discarded = false;
    respond(async (url, init) => {
      if (url.href.endsWith("/activity")) {
        return Response.json({ events: [], nextCursor: null });
      }
      if (init?.method === "DELETE") {
        discarded = true;
        return Response.json({ deletedAt: "2026-10-14T12:00:00.000Z" });
      }
      return discarded
        ? Response.json({ error: "Temporarily unavailable." }, { status: 503 })
        : Response.json(detail(2, "pass"));
    });
    ({ container } = await mount(
      <>
        <DialogHost />
        <FormRunPage id="run-1" onNavigate={() => {}} />
      </>,
    ));
    await settle();
    await click("Fail");
    await click("Discard form");
    await answerDialog("Discard form");
    expect(container.textContent).toContain("Temporarily unavailable.");
    // The unsaved Fail was never stored; the read-only form shows the saved Pass.
    expect(
      container.querySelector('button[aria-pressed="true"]')?.textContent,
    ).toBe("Pass");
    expect(container.textContent).toContain("Discarded ·");
    expect(
      container.querySelector("fieldset.runEditable")?.hasAttribute("disabled"),
    ).toBe(true);
    expect(buttonLabels()).not.toContain("Save");
  });
});

function buttonLabels() {
  return [...container.querySelectorAll("button")].map(
    (element) => element.textContent,
  );
}

/** Answers the open dialog with the button labelled `label`. */
async function answerDialog(label: string) {
  const dialog = document.querySelector("dialog[open]");
  if (!dialog) throw new Error("No open dialog");
  await click(button(label, dialog));
}
