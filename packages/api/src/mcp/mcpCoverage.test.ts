import { expect, it } from "bun:test";
import type { Route } from "@balebase/validators/route";
import { routes } from "@balebase/validators/routes";
import { apiKeyRouteDenial } from "../auth/apiKeys";
import { mcpTools } from "./mcp";

/**
 * Routes a write key can call that deliberately have no tool, and why.
 * Uploads and downloads are left out by kind: tools exchange JSON.
 */
const withoutTools: Record<string, string[]> = {
  "Plaid Link runs in the app, and removing a bank is left to people there": [
    "finance.createLinkToken",
    "finance.createUpdateLinkToken",
    "finance.deleteConnectionData",
    "finance.disconnectConnection",
    "finance.exchangePublicToken",
    "finance.reportLinkDiagnostics",
    "finance.reportLoginRepair",
  ],
  "Feeds the copy of transactions the app keeps on a device": [
    "finance.transactionChanges",
  ],
  "The person being screened fills in and submits their own form": [
    "employeeForms.screeningForm",
    "employeeForms.submitScreening",
  ],
  "Written contracts are edited and reviewed in the app's editor": [
    "contracts.createAuthored",
    "contracts.saveAuthored",
  ],
  "Mail domains and addresses are set up in the app, beside their DNS steps": [
    "inbox.bind",
    "inbox.claim",
    "inbox.disconnect",
    "inbox.mx",
    "inbox.release",
    "inbox.routing",
    "inbox.verify",
  ],
};

it("gives every route a key can call a tool, or a reason for having none", () => {
  const offered = new Set(mcpTools.map(({ route }) => route));
  const missing = Object.entries(routes).flatMap(([area, areaRoutes]) =>
    Object.entries(areaRoutes)
      .filter(([, route]) => !offered.has(route) && keyCanCall(route))
      .map(([name]) => `${area}.${name}`),
  );
  expect(missing.sort()).toEqual(Object.values(withoutTools).flat().sort());
});

function keyCanCall({ body, method, path, response }: Route) {
  if (body === "file" || body === "form" || response === "file") return false;
  return !apiKeyRouteDenial(path.replace(/:\w+/g, "id"), method, "write");
}
