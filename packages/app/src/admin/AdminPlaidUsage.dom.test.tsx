import { expect, it } from "bun:test";
import type { AdminPlaidUsage as PlaidUsage } from "@balebase/validators/adminPlaidUsage";
import { installDom } from "../testing/dom";
import { AdminPlaidUsage } from "./AdminPlaidUsage";

const { render, respond } = installDom({
  url: "http://localhost:5173/root/plaid-usage",
});

function usage(overrides: Partial<PlaidUsage> = {}): PlaidUsage {
  return {
    environment: "production",
    monthlyRate: 0.3,
    months: [
      { items: 5, month: "2026-12" },
      { items: 4, month: "2026-11" },
    ],
    organizations: [
      {
        deletedAt: null,
        failing: 1,
        id: "org-a",
        items: 4,
        live: 4,
        name: "Acme",
        unremoved: 0,
      },
      {
        deletedAt: null,
        failing: 0,
        id: "org-gone",
        items: 1,
        live: 1,
        name: null,
        unremoved: 1,
      },
    ],
    totals: {
      deleted: 2,
      failing: 1,
      items: 7,
      live: 5,
      organizations: 3,
      unremoved: 1,
    },
    ...overrides,
  };
}

async function show(body: PlaidUsage) {
  const paths: string[] = [];
  respond(async (url) => {
    paths.push(new URL(String(url)).pathname);
    return Response.json(body);
  });
  const { container } = await render(<AdminPlaidUsage onNavigate={() => {}} />);
  expect(paths).toEqual(["/api/admin/plaid-usage"]);
  return container;
}

it("estimates this month, each organization, and past months", async () => {
  const text = (await show(usage())).textContent ?? "";
  expect(text).toContain("Estimated cost$2.10");
  expect(text).toContain("$0.30 per connection per month");
  expect(text).toContain("Acme");
  expect(text).toContain("$1.20");
  expect(text).toContain("December 2026");
  expect(text).toContain("2 billed connections since deleted");
  expect(text).toContain("1 organization with fewer connections not shown.");
});

it("warns about connections Plaid still bills after they were deleted", async () => {
  const text = (await show(usage())).textContent ?? "";
  expect(text).toContain(
    "1 connection deleted here without being removed at Plaid.",
  );
  expect(text).toContain("Purged organization");
  expect(text).toContain("1 not removed at Plaid");
});

it("shows usage without costs until a rate is set", async () => {
  const container = await show(
    usage({
      monthlyRate: null,
      totals: {
        deleted: 0,
        failing: 0,
        items: 4,
        live: 4,
        organizations: 2,
        unremoved: 0,
      },
    }),
  );
  const text = container.textContent ?? "";
  expect(text).toContain("No rate set");
  expect(text).toContain("PLAID_TRANSACTIONS_MONTHLY_USD");
  expect(text).not.toContain("$");
  expect(text).not.toContain("deleted here without");
  expect(text).not.toContain("since deleted");
});
