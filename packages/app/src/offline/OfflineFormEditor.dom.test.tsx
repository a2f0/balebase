import { afterEach, expect, it } from "bun:test";
import type { OfflineForm, OfflineWorkspace } from "@balebase/client-sdk";
import { act } from "react";
import { installDom } from "../testing/dom";
import {
  addNavigationGuard,
  addWorkspaceGuard,
} from "../workspace/navigationGuard";
import { OfflineFormEditor } from "./OfflineFormEditor";

const { mount } = installDom({ url: "http://localhost:5173/offline" });
const releases: (() => void)[] = [];

afterEach(() => {
  for (const release of releases.splice(0)) release();
});

const form = {
  id: "form-1",
  local: {},
  replaced: {},
  sending: [],
  server: { answers: {}, revision: 0, status: "in_progress" },
  status: "inProgress",
  template: {
    definition: {
      sections: [
        {
          id: "section-1",
          items: [
            { id: "item-1", prompt: "Guard rails?", responseType: "text" },
          ],
          title: "Site",
        },
      ],
    },
    version: 1,
  },
} as unknown as OfflineForm;
const workspace = {
  forms: [form],
  issues: [],
  jobs: [],
  key: "device",
  members: [],
} as unknown as OfflineWorkspace;

it("raises an issue without waiting for saves elsewhere, but asks about one being written", async () => {
  const { container } = await mount(
    <OfflineFormEditor
      form={form}
      onNavigate={() => undefined}
      workspace={workspace}
    />,
  );
  const toggle = () =>
    act(async () => {
      [...container.querySelectorAll("button")]
        .find(({ textContent }) => textContent === "Raise issue")
        ?.click();
    });
  const writing = () => container.textContent?.includes("New issue");

  // Such as category changes that could not be saved.
  releases.push(addWorkspaceGuard(() => false));
  await toggle();
  expect(writing()).toBe(true);

  releases.push(addNavigationGuard(() => false));
  await toggle();
  expect(writing()).toBe(true);
});
