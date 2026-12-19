import type { adminPlaidUsageRoutes } from "@balebase/validators/adminPlaidUsage";
import { endpoint } from "./endpoint";
import type { Transport } from "./transport";

const endpoints = {
  get: endpoint<typeof adminPlaidUsageRoutes.get>({
    method: "GET",
    path: "/api/admin/plaid-usage",
    response: "json",
  }),
};

export function adminPlaidUsageApi(transport: Transport) {
  return {
    /** The connections Plaid bills, by month and by organization. */
    get() {
      return transport.call(endpoints.get);
    },
  };
}
