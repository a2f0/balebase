import type { ActivityEvent } from "@balebase/validators/activity";
import {
  backgroundCheckPath,
  billingPath,
  businessPath,
  contractPath,
  contractTemplatePath,
  equipmentPath,
  financeCategoriesPath,
  financeConnectionPath,
  financeTransactionPath,
  formRunPath,
  formTemplatePath,
  issuePath,
  libraryFilePath,
  libraryPath,
  organizationGroupPath,
  organizationPeoplePath,
  organizationRequirementPath,
  projectPath,
} from "../workspace/workspacePaths";
import { linkEndedByDeletion } from "./libraryActivity";

export function activityPath(event: ActivityEvent) {
  if (event.subject.type === "issue" || event.subject.type === "form_issue")
    return issuePath(event.subject.id);
  if (event.root.type.startsWith("finance_")) return financeActivityPath(event);
  // Deleted equipment has no page to open.
  if (event.root.type === "equipment") {
    return event.action === "equipment.deleted" || linkEndedByDeletion(event)
      ? undefined
      : equipmentPath(event.root.id);
  }
  if (event.root.type.startsWith("organization_"))
    return organizationActivityPath(event);
  // A deleted project has no page to open.
  if (event.root.type === "project")
    return event.action === "project.deleted"
      ? undefined
      : projectPath(event.root.id);
  if (event.root.type === "form_run") return formRunPath(event.root.id);
  return contractActivityPath(event);
}

/** Pages of contracts, templates, and requests, which go once deleted. */
const contractRecordPaths: Partial<
  Record<string, (id: string, event: ActivityEvent) => string>
> = {
  contract: contractPath,
  contract_template: contractTemplatePath,
  // Background checks have their own Records page.
  employee_requirement: (id, { details }) =>
    details.kind === "background_check"
      ? backgroundCheckPath(id)
      : organizationRequirementPath(id),
};

/** Form templates; contracts, templates, and requests until deleted; then library. */
function contractActivityPath(event: ActivityEvent) {
  if (event.root.type === "form_template")
    return formTemplatePath(event.root.id);
  const recordPath = contractRecordPaths[event.root.type];
  if (recordPath)
    return event.action.endsWith(".deleted")
      ? undefined
      : recordPath(event.root.id, event);
  return libraryActivityPath(event);
}

/**
 * Deleted folders and businesses have no page; a file's history outlives it.
 * An email's events do not link: an event cannot tell which folder the email
 * is in now.
 */
function libraryActivityPath(event: ActivityEvent) {
  const { action, root } = event;
  switch (root.type) {
    case "library_file":
      return libraryFilePath(root.id);
    case "library_folder":
      return action === "library.folder_deleted" || linkEndedByDeletion(event)
        ? undefined
        : libraryPath(root.id);
    case "business":
      return action === "business.deleted" ? undefined : businessPath(root.id);
    default:
      return undefined;
  }
}

function financeActivityPath(event: ActivityEvent) {
  // Deleting a connection's data also deletes its page.
  if (event.root.type === "finance_connection")
    return event.action === "finance.connection_data_deleted"
      ? undefined
      : financeConnectionPath(event.root.id);
  if (event.root.type === "finance_category") return financeCategoriesPath;
  if (event.root.type === "finance_transaction")
    return financeTransactionPath(event.root.id);
  return undefined;
}

function organizationActivityPath(event: ActivityEvent) {
  // People who left or were removed have no member page.
  if (event.root.type === "organization_member")
    return event.action === "organization.member_left" ||
      event.action === "organization.member_removed"
      ? undefined
      : organizationPeoplePath(event.root.id);
  // A canceled subscription is not on the billing page, and root admins read
  // this event on the organization's admin page, outside it.
  if (event.root.type === "organization_billing")
    return event.action === "billing.subscription_canceled"
      ? undefined
      : billingPath;
  // Deleted groups have nowhere to go.
  if (event.root.type === "organization_group")
    return event.action === "organization.group_deleted"
      ? undefined
      : organizationGroupPath(event.root.id);
  return undefined;
}

/** The button that opens an event's record, by root type. */
const linkLabels: Partial<Record<string, string>> = {
  business: "Open business",
  contract: "Open contract",
  contract_template: "Open template",
  employee_requirement: "Open request",
  equipment: "Open equipment",
  finance_category: "Open categories",
  finance_connection: "Open connection",
  finance_transaction: "Open transaction",
  form_run: "Open form",
  form_template: "Open template",
  library_file: "Open file history",
  library_folder: "Open folder",
  organization_billing: "Open billing",
  organization_group: "Open group",
  organization_member: "Open member",
  project: "Open project",
};

export function activityLinkLabel(event: ActivityEvent) {
  if (event.subject.type === "issue" || event.subject.type === "form_issue")
    return "Open issue";
  return linkLabels[event.root.type] ?? "Open form";
}
