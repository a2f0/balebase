import type { accountSettingsRoutes } from "@balebase/validators/accountSettings";
import type { FinancePeriod } from "@balebase/validators/rules";
import { endpoint } from "./endpoint";
import type { Transport } from "./transport";

const endpoints = {
  updateDefaultOrganization: endpoint<
    typeof accountSettingsRoutes.updateDefaultOrganization
  >({
    method: "PATCH",
    path: "/api/account-settings/default-organization",
    body: "json",
    response: "json",
  }),
  updateFinanceStart: endpoint<typeof accountSettingsRoutes.updateFinanceStart>(
    {
      method: "PATCH",
      path: "/api/account-settings/finance-start",
      body: "json",
      response: "json",
    },
  ),
  updateFinanceView: endpoint<typeof accountSettingsRoutes.updateFinanceView>({
    method: "PATCH",
    path: "/api/account-settings/finance-view",
    body: "json",
    response: "json",
  }),
  updateFinancePeriod: endpoint<
    typeof accountSettingsRoutes.updateFinancePeriod
  >({
    method: "PATCH",
    path: "/api/account-settings/finance-period",
    body: "json",
    response: "json",
  }),
  updateFinanceCategorize: endpoint<
    typeof accountSettingsRoutes.updateFinanceCategorize
  >({
    method: "PATCH",
    path: "/api/account-settings/finance-categorize",
    body: "json",
    response: "json",
  }),
  securityEvents: endpoint<typeof accountSettingsRoutes.securityEvents>({
    method: "GET",
    path: "/api/account-settings/security-events",
    response: "json",
  }),
  deletion: endpoint<typeof accountSettingsRoutes.deletion>({
    method: "GET",
    path: "/api/account-settings/deletion",
    response: "json",
  }),
  requestDeletion: endpoint<typeof accountSettingsRoutes.requestDeletion>({
    method: "POST",
    path: "/api/account-settings/deletion",
    body: "json",
    response: "json",
  }),
  cancelDeletion: endpoint<typeof accountSettingsRoutes.cancelDeletion>({
    method: "DELETE",
    path: "/api/account-settings/deletion",
    response: "json",
  }),
};

export function accountSettingsApi(transport: Transport) {
  return {
    /** Pins the organization the user opens on sign-in. */
    updateDefaultOrganization(organizationId: string) {
      return transport.call(endpoints.updateDefaultOrganization, {
        body: { organizationId },
      });
    },
    /** Opens the sidebar's Finance on uncategorized expenses, or not. */
    updateFinanceStart(uncategorized: boolean) {
      return transport.call(endpoints.updateFinanceStart, {
        body: { uncategorized },
      });
    },
    /** Opens Finance's transactions grouped by payee, or not. */
    updateFinanceView(byPayee: boolean) {
      return transport.call(endpoints.updateFinanceView, {
        body: { byPayee },
      });
    },
    /** Opens Finance's transactions on a period: a calendar year, or all. */
    updateFinancePeriod(period: FinancePeriod) {
      return transport.call(endpoints.updateFinancePeriod, {
        body: { period },
      });
    },
    /** Categorizes a payee's transactions once a category is picked, or not. */
    updateFinanceCategorize(atOnce: boolean) {
      return transport.call(endpoints.updateFinanceCategorize, {
        body: { atOnce },
      });
    },
    /** The signed-in person's latest security and profile changes. */
    securityEvents() {
      return transport.call(endpoints.securityEvents);
    },
    deletion() {
      return transport.call(endpoints.deletion);
    },
    /** Asks for the account to be purged after the waiting period. */
    requestDeletion() {
      return transport.call(endpoints.requestDeletion, {
        body: { confirm: "delete my account" },
      });
    },
    cancelDeletion() {
      return transport.call(endpoints.cancelDeletion);
    },
  };
}
