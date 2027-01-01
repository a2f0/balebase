import { describe, expect, it } from "bun:test";
import type { Business } from "@balebase/validators/businesses";
import {
  type BusinessListEvent,
  type BusinessListState,
  businessListReducer,
  formatBusinessAddress,
  formatDuns,
  formatEin,
  initialBusinessListState,
} from "./businessState";

function business(id: string, name: string): Business {
  return {
    city: null,
    createdAt: "2026-09-01T00:00:00.000Z",
    duns: null,
    ein: null,
    id,
    incorporationDate: null,
    name,
    state: null,
    streetAddress: null,
    updatedAt: "2026-09-01T00:00:00.000Z",
    zip: null,
  };
}

function run(events: BusinessListEvent[], state = initialBusinessListState) {
  return events.reduce<BusinessListState>(businessListReducer, state);
}

const acme = business("business-1", "Acme, Inc.");
const loaded = run([
  {
    type: "loaded",
    data: { businesses: [acme], canManage: true },
    request: 0,
  },
]);

describe("formatEin", () => {
  it("formats a normalized EIN for display", () => {
    expect(formatEin("123456789")).toBe("12-3456789");
    expect(formatEin("012345678")).toBe("01-2345678");
  });

  it("leaves unexpected values visible", () => {
    expect(formatEin("1234")).toBe("1234");
  });
});

describe("formatDuns", () => {
  it("groups a normalized DUNS number for display", () => {
    expect(formatDuns("123456789")).toBe("12-345-6789");
    expect(formatDuns("012345678")).toBe("01-234-5678");
  });

  it("leaves unexpected values visible", () => {
    expect(formatDuns("1234")).toBe("1234");
  });
});

describe("formatBusinessAddress", () => {
  const empty = { city: null, state: null, streetAddress: null, zip: null };

  it("joins street, city, state, and ZIP on one line", () => {
    expect(
      formatBusinessAddress({
        city: "Portland",
        state: "OR",
        streetAddress: "410 SW Alder St",
        zip: "97205",
      }),
    ).toBe("410 SW Alder St, Portland, OR 97205");
  });

  it("skips missing parts", () => {
    expect(
      formatBusinessAddress({ ...empty, streetAddress: "1 Main St" }),
    ).toBe("1 Main St");
    expect(
      formatBusinessAddress({ ...empty, city: "Austin", state: "TX" }),
    ).toBe("Austin, TX");
    expect(formatBusinessAddress({ ...empty, zip: "10001" })).toBe("10001");
    expect(formatBusinessAddress(empty)).toBe("");
  });
});

describe("businessListReducer", () => {
  it("loads, and reports a failed load", () => {
    expect(loaded).toMatchObject({ loading: undefined, error: undefined });
    expect(
      run([
        { type: "loadStarted", request: 1 },
        { type: "loadFailed", gone: false, message: "Offline.", request: 1 },
      ]),
    ).toMatchObject({ error: "Offline.", loading: undefined });
    expect(
      run([{ type: "loadStarted", request: 2 }], {
        ...loaded,
        error: "Offline.",
        notice: "Business added.",
      }),
    ).toMatchObject({ error: undefined, loading: 2, notice: undefined });
  });

  it("finishes only the load in flight", () => {
    const stale = { businesses: [], canManage: true };
    const again = run(
      [
        { type: "loadStarted", request: 2 },
        { type: "loadStarted", request: 3 },
        { type: "loaded", data: stale, request: 2 },
        { type: "loadFailed", gone: true, message: "Late.", request: 2 },
      ],
      loaded,
    );
    expect(again).toMatchObject({ error: undefined, loading: 3 });
    expect(again.data).toEqual(loaded.data);
  });

  it("keeps a change made while it refreshes", () => {
    const beta = business("business-2", "Beta LLC");
    const state = run(
      [
        { type: "loadStarted", request: 2 },
        { type: "created", business: beta },
        {
          type: "loaded",
          data: { businesses: [acme], canManage: true },
          request: 2,
        },
      ],
      loaded,
    );
    expect(state.data?.businesses).toEqual([beta, acme]);
    expect(state.loading).toBeUndefined();
  });

  it("clears the list only when the server refuses it", () => {
    const failed = (gone: boolean) =>
      run(
        [
          { type: "loadStarted", request: 2 },
          { type: "loadFailed", gone, message: "No.", request: 2 },
        ],
        loaded,
      );
    expect(failed(false).data).toEqual(loaded.data);
    expect(failed(true).data).toBeUndefined();
  });

  it("opens and cancels the on-demand add form", () => {
    const opened = run([{ type: "addOpened" }], loaded);
    expect(opened.adding).toBe(true);
    expect(run([{ type: "addCancelled" }], opened).adding).toBe(false);
  });

  it("folds the form away after a successful add", () => {
    const beta = business("business-2", "Beta LLC");
    const state = run(
      [
        { type: "addOpened" },
        { type: "failed", message: "Try again." },
        { type: "created", business: beta },
      ],
      loaded,
    );
    expect(state).toMatchObject({
      adding: false,
      error: undefined,
      notice: "Business added.",
    });
    expect(state.data?.businesses).toEqual([beta, acme]);
  });

  it("keeps the form open when an add fails", () => {
    const state = run(
      [{ type: "addOpened" }, { type: "failed", message: "Name taken." }],
      { ...loaded, notice: "Business updated." },
    );
    expect(state).toMatchObject({
      adding: true,
      error: "Name taken.",
      notice: undefined,
    });
    expect(state.data?.businesses).toEqual([acme]);
  });

  it("updates and deletes businesses in place", () => {
    const renamed = { ...acme, name: "Acme Holdings" };
    const updated = run([{ type: "updated", business: renamed }], loaded);
    expect(updated.data?.businesses).toEqual([renamed]);
    expect(updated.notice).toBe("Business updated.");

    const deleted = run([{ type: "deleted", id: acme.id }], updated);
    expect(deleted.data?.businesses).toEqual([]);
    expect(deleted.notice).toBe("Business deleted.");
  });
});
