import { describe, expect, it } from "bun:test";
import { DialogHost } from "@balebase/ui/react";
import { act } from "react";
import { installDom } from "../testing/dom";
import { addWorkspaceGuard } from "../workspace/navigationGuard";
import { OrganizationSettings } from "./OrganizationSettings";

const {
  mount,
  respond,
  window: dom,
} = installDom({
  url: "http://localhost:5173/organization",
});

const organization = { id: "organization", name: "Harborline Electric" };

async function press(label: string, within = "") {
  const button = [
    ...document.querySelectorAll<HTMLButtonElement>(`${within} button`),
  ].find(({ textContent }) => textContent === label);
  if (!button) throw new Error(`Missing ${label}`);
  await act(async () => {
    button.click();
    await Bun.sleep(5);
  });
}

async function confirm(label: string) {
  const typed = document.querySelector<HTMLInputElement>("dialog input");
  if (typed)
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        dom.HTMLInputElement.prototype,
        "value",
      )?.set?.call(typed, organization.name);
      typed.dispatchEvent(
        new dom.Event("input", { bubbles: true }) as unknown as Event,
      );
    });
  await press(label, "dialog");
}

describe("leaving the session's organization", () => {
  it.each([
    ["Leave organization", "POST /api/auth/organization/leave"],
    ["Delete organization", "DELETE /api/organization-settings/current"],
  ])("waits for background saves: %s", async (label, request) => {
    const writes: string[] = [];
    let changed = 0;
    const change = async () => {
      changed++;
    };
    respond((url, init) => {
      if (init?.method && init.method !== "GET")
        writes.push(`${init.method} ${url.pathname}`);
      return Response.json({});
    });
    await mount(
      <>
        <DialogHost />
        <OrganizationSettings
          accessError={undefined}
          activeOrganizationId={organization.id}
          memberRole="owner"
          onAccessChanged={async () => undefined}
          onDeleted={change}
          onNavigate={() => undefined}
          onWorkspaceChanged={change}
          organizations={[organization, { id: "other", name: "Other" }]}
          ownerCount={2}
          pathname="/organization"
        />
      </>,
    );

    const release = addWorkspaceGuard(() => false);
    await press(label);
    await confirm(label);
    release();
    expect(writes).toEqual([]);
    expect(changed).toBe(0);

    await press(label);
    await confirm(label);
    expect(writes).toEqual([request]);
    expect(changed).toBe(1);
  });
});
