import { describe, expect, it } from "bun:test";
import { act } from "react";
import { version as appVersion } from "../../package.json";
import { balebase } from "../balebase";
import { installDom } from "../testing/dom";
import { AccountControl } from "./AccountControl";

const { mount, respond } = installDom({ url: "http://localhost:5173/" });
let container: HTMLElement;

async function respondWith(version: string | null) {
  respond(async () =>
    Response.json(
      { ok: true },
      { headers: version === null ? {} : { "API-Version": version } },
    ),
  );
  await act(async () => {
    await balebase().fetch("http://localhost:8787/health");
  });
}

describe("app versions", () => {
  it("shows the app version and the API version its latest response named", async () => {
    ({ container } = await mount(
      <AccountControl
        accounts={[]}
        activeSessionToken="session"
        loadError={undefined}
        onAddAccount={async () => undefined}
        onRefreshAccounts={async () => undefined}
        onSettings={() => undefined}
        onSignOut={async () => undefined}
        onSwitchAccount={async () => undefined}
        user={{ email: "pat@example.com", name: "Pat Person" }}
      />,
    ));
    await respondWith("9.9.1");
    const trigger = container.querySelector<HTMLButtonElement>(
      "button[aria-haspopup]",
    );
    if (!trigger) throw new Error("No account menu trigger.");
    await act(async () => trigger.click());
    const versions = () => container.querySelector(".menuMeta")?.textContent;

    expect(versions()).toBe(`App v${appVersion} · API v9.9.1`);

    await respondWith(null);
    expect(versions()).toBe(`App v${appVersion} · API v9.9.1`);

    await respondWith("9.9.2");
    expect(versions()).toBe(`App v${appVersion} · API v9.9.2`);
  });
});

it("is busy until adding an account may go ahead", async () => {
  const ready = Promise.withResolvers<void>();
  let asked = 0;
  ({ container } = await mount(
    <AccountControl
      accounts={[]}
      activeSessionToken="session"
      loadError={undefined}
      onAddAccount={() => {
        asked++;
        return ready.promise;
      }}
      onRefreshAccounts={async () => undefined}
      onSettings={() => undefined}
      onSignOut={async () => undefined}
      onSwitchAccount={async () => undefined}
      user={{ email: "pat@example.com", name: "Pat Person" }}
    />,
  ));
  const button = (label: string) => {
    const found = [
      ...container.querySelectorAll<HTMLButtonElement>("button"),
    ].find(
      (item) =>
        item.textContent?.trim() === label ||
        item.getAttribute("aria-label") === label,
    );
    if (!found) throw new Error(`Missing ${label}`);
    return found;
  };
  await act(async () => button("Account menu for Pat Person").click());
  await act(async () => button("Add another account").click());
  await act(async () => button("Add another account").click());
  expect(asked).toBe(1);
  expect(button("Sign out of this account").disabled).toBe(true);
  await act(async () => ready.resolve());
  expect(container.querySelector(".accountMenu")).toBeNull();
});
