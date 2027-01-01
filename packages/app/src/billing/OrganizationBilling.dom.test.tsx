import { afterEach, beforeAll, describe, expect, it, mock } from "bun:test";
import type { BillingStatus } from "@balebase/validators/billing";
import { act } from "react";
import { installDom } from "../testing/dom";
import { TestPage } from "../testing/TestPage";

const {
  mount,
  respond,
  settle,
  window: dom,
} = installDom({
  url: "http://localhost:5173/organization/billing",
  globals: (window) => ({
    MutationObserver: window.MutationObserver,
  }),
});
// A stand-in for Stripe.js, so the page runs the real adapter end to end.
const stripe = {
  confirmResult: { type: "success" } as object,
  confirmed: 0,
  destroyed: 0,
  initialized: [] as string[],
  mounted: [] as Element[],
  releaseActions: () => {},
};
let OrganizationBilling: typeof import("./OrganizationBilling").OrganizationBilling;
let container: HTMLElement;

mock.module("@stripe/stripe-js/pure", () => ({
  loadStripe: async (publishableKey: string) => ({
    initCheckoutElementsSdk: ({ clientSecret }: { clientSecret: string }) => {
      stripe.initialized.push(`${publishableKey} ${clientSecret}`);
      const actionsReady = new Promise<void>((resolve) => {
        stripe.releaseActions = resolve;
      });
      return {
        changeAppearance: () => {},
        createPaymentElement: () => ({
          destroy: () => {
            stripe.destroyed += 1;
          },
          mount: (element: Element) => stripe.mounted.push(element),
        }),
        loadActions: async () => {
          await actionsReady;
          return {
            actions: {
              confirm: async () => {
                stripe.confirmed += 1;
                return stripe.confirmResult;
              },
              getSession: () => ({
                recurring: { interval: "month" },
                total: { total: { amount: "$10.00" } },
              }),
            },
            type: "success",
          };
        },
        on: () => {},
      };
    },
  }),
}));

beforeAll(async () => {
  ({ OrganizationBilling } = await import("./OrganizationBilling"));
});

afterEach(() => {
  Object.assign(stripe, {
    confirmResult: { type: "success" },
    confirmed: 0,
    destroyed: 0,
    initialized: [],
    mounted: [],
  });
});

const freeStatus: BillingStatus = {
  billing: { cancelAtPeriodEnd: false, currentPeriodEnd: null, status: null },
  canManage: true,
  current: { formTemplates: 1, members: 1 },
  limits: { formTemplates: 5, retentionDays: 30, users: 1 },
  plan: "free",
  pricing: { currency: "usd", proMonthlyPerSeat: 1_000 },
  seats: 1,
};

function serveBilling(checkout: unknown, status: BillingStatus = freeStatus) {
  const requests: string[] = [];
  respond(async ({ href: url }, init) => {
    requests.push(`${init?.method ?? "GET"} ${url.replace(/^.*\/api/, "")}`);
    return Response.json(url.endsWith("/checkout") ? checkout : status);
  });
  return requests;
}

/** Lets the adapter's chain of loads settle. */

let planChanges = 0;

/** Billing at `path`; returns the addresses it moves to. */
async function render(path = "/organization/billing") {
  planChanges = 0;
  const moves: string[] = [];
  ({ container } = await mount(
    <TestPage onMove={(path) => moves.push(path)} path={path}>
      <OrganizationBilling
        onPlanChanged={async () => {
          planChanges += 1;
        }}
        organizationId="org-1"
      />
    </TestPage>,
  ));
  return moves;
}

function button(text: string) {
  const found = [...container.querySelectorAll("button")].find((element) =>
    element.textContent?.includes(text),
  );
  if (!found) throw new Error(`No button labeled ${text}`);
  return found;
}

async function click(text: string) {
  await act(async () => button(text).click());
}

describe("organization billing checkout", () => {
  it("embeds inline Checkout in place of the plans", async () => {
    const requests = serveBilling({
      clientSecret: "cs_secret",
      publishableKey: "pk_test",
    });
    await render();
    await click("Upgrade to Pro");
    await settle();

    expect(requests).toEqual(["GET /billing", "POST /billing/checkout"]);
    expect(stripe.initialized).toEqual(["pk_test cs_secret"]);
    expect(stripe.mounted.map((element) => element.className)).toEqual([
      "billingCheckoutPayment",
    ]);
    expect(container.querySelector(".billingPlans")).toBeNull();
    expect(button("Subscribe").disabled).toBe(true);

    stripe.releaseActions();
    await settle();
    expect(container.textContent).toContain(
      "$10.00 due today. Renews every month.",
    );
    expect(button("Subscribe").disabled).toBe(false);

    stripe.confirmResult = {
      error: { message: "Your card was declined." },
      type: "error",
    };
    await click("Subscribe");
    expect(stripe.confirmed).toBe(1);
    expect(container.querySelector(".bannerDanger")?.textContent).toContain(
      "Your card was declined.",
    );
    expect(button("Subscribe").disabled).toBe(false);

    await click("Cancel");
    expect(stripe.destroyed).toBe(1);
    expect(container.querySelector(".billingCheckoutPayment")).toBeNull();
    expect(button("Upgrade to Pro")).toBeDefined();
  });

  it("keeps the form busy after a successful confirmation", async () => {
    serveBilling({ clientSecret: "cs_secret", publishableKey: "pk_test" });
    await render();
    await click("Upgrade to Pro");
    await settle();
    stripe.releaseActions();
    await settle();

    await click("Subscribe");
    expect(stripe.confirmed).toBe(1);
    expect(button("Subscribing").getAttribute("aria-busy")).toBe("true");
    expect(container.querySelector(".bannerDanger")).toBeNull();
  });

  it("reports a return without payment and clears the query", async () => {
    const requests = serveBilling(null, {
      ...freeStatus,
      checkout: "incomplete",
    });
    const moves = await render(
      "/organization/billing?checkout=success&session_id=cs_open",
    );

    expect(requests).toEqual(["GET /billing?session_id=cs_open"]);
    expect(container.querySelector(".banner")?.textContent).toContain(
      "Payment was not completed. Your plan has not changed.",
    );
    expect(container.querySelector(".bannerSuccess")).toBeNull();
    expect(moves).toEqual(["/organization/billing"]);
    expect(planChanges).toBe(0);
  });

  it("refreshes workspace access after a completed Checkout", async () => {
    serveBilling(null, { ...freeStatus, checkout: "complete", plan: "pro" });
    const moves = await render(
      "/organization/billing?checkout=success&session_id=cs_paid",
    );

    expect(container.querySelector(".bannerSuccess")?.textContent).toContain(
      "Your Pro subscription is active.",
    );
    expect(planChanges).toBe(1);
    expect(moves).toEqual(["/organization/billing"]);
  });

  it("opens hosted Checkout when the API returns a URL", async () => {
    const navigations: string[] = [];
    const location = dom.location as unknown as {
      assign: (url: string) => void;
    };
    const originalAssign = location.assign;
    location.assign = (url: string) => navigations.push(url);
    try {
      serveBilling({ url: "https://checkout.stripe.test/hosted" });
      await render();
      await click("Upgrade to Pro");
      expect(navigations).toEqual(["https://checkout.stripe.test/hosted"]);
      expect(stripe.initialized).toHaveLength(0);
    } finally {
      location.assign = originalAssign;
    }
  });
});
