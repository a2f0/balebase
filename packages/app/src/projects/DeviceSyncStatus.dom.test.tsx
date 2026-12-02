import { describe, expect, it } from "bun:test";
import { DeviceContext, type DeviceState } from "../offline/offlineContext";
import { installDom } from "../testing/dom";
import { DeviceSyncStatus } from "./DeviceSyncStatus";

const { mount } = installDom({ url: "http://localhost:5173/projects" });

function state(online: boolean): DeviceState {
  return {
    error: undefined,
    online,
    workspace: {
      forms: [],
      issues: [],
      jobs: [],
      key: "device",
      members: [],
      organizationName: "Org",
      projects: [],
      scope: { organizationId: "org", userId: "u1" },
      templates: [],
      user: { email: "u@example.com", id: "u1", name: "User" },
    },
  };
}

describe("DeviceSyncStatus, mounted", () => {
  it("renders a quiet strip when online and idle, and elevates to warning when offline", async () => {
    const view = await mount(
      <DeviceContext.Provider value={state(true)}>
        <DeviceSyncStatus />
      </DeviceContext.Provider>,
    );
    const status = view.container.querySelector('[role="status"]');
    expect(status?.textContent).toBe("Online · Nothing waiting to sync.");
    expect(view.container.querySelector(".deviceSyncQuiet")).not.toBeNull();

    await view.render(
      <DeviceContext.Provider value={state(false)}>
        <DeviceSyncStatus />
      </DeviceContext.Provider>,
    );
    // The same live-region element stays mounted across state transitions.
    expect(view.container.querySelector('[role="status"]')).toBe(status);
    expect(status?.textContent).toBe("Offline · Nothing waiting to sync.");
    expect(view.container.querySelector(".deviceSyncQuiet")).toBeNull();
    expect(view.container.querySelector(".bannerWarning")).not.toBeNull();
  });
});
