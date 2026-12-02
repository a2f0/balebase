import { expect, it } from "bun:test";
import {
  describeJobItem,
  jobItemCountKey,
  jobItemCounts,
  jobItemDetails,
} from "./jobItems";

it("reads only the reason counts in a run's saved output", () => {
  expect(
    jobItemCounts({
      blocked: 3,
      [jobItemCountKey("blocked", "retainedRecords")]: 2,
      "skipped.claimedElsewhere": 1,
      "skipped.unknownReason": 1,
      "unknown.restored": 1,
      "failed.unexpectedError.extra": 1,
      "failed.providerError": "2",
      skipped: true,
    }),
  ).toEqual([
    { count: 2, outcome: "blocked", reason: "retainedRecords" },
    { count: 1, outcome: "skipped", reason: "claimedElsewhere" },
  ]);
  expect(jobItemCounts(null)).toEqual([]);
});

it("recognizes an item's log details and nothing else", () => {
  const item = {
    kind: "item",
    outcome: "failed",
    reason: "providerError",
    subject: { id: "org-1", type: "subscription" },
    context: { provider: "stripe", status: 502 },
  };
  expect(jobItemDetails(item)).toEqual(item as never);
  const { context: _, ...bare } = item;
  expect(jobItemDetails({ ...bare, extra: true })).toEqual(bare as never);
  for (const details of [
    { ...item, kind: "itemSummary" },
    { ...item, outcome: "ignored" },
    { ...item, reason: "toString" },
    { ...item, subject: { id: "org-1", type: "planet" } },
    { ...item, subject: { type: "user" } },
    { ...item, subject: null },
    { ...item, context: "secret" },
    { ...item, context: [1] },
    { status: "succeeded" },
  ])
    expect(jobItemDetails(details)).toBeNull();
  expect(
    describeJobItem(item as Parameters<typeof describeJobItem>[0], false),
  ).toBe("Failed subscription org-1: the provider request failed.");
});
