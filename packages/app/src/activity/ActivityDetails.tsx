import type { ActivityEvent } from "@balebase/validators/activity";
import { formatRoles } from "../organizations/organizationState";
import { formatDateTime } from "../shared/labels";
import { assigneeLabel, textValue } from "./activityLabels";
import {
  contractActionLabels,
  contractActivitySummary,
  requirementActivitySummary,
} from "./contractActivity";
import {
  EquipmentActivityDetails,
  equipmentActivitySummary,
} from "./EquipmentActivity";
import {
  categorizedByRule,
  financeActionLabels,
  financeActivitySummary,
} from "./financeActivity";
import { groupActivitySummary } from "./groupActivity";
import { isLibraryActivity, libraryActivitySummary } from "./libraryActivity";
import {
  apiKeyLines,
  apiKeyRevocationReason,
  membershipSummary,
  organizationActionLabels,
  organizationActivitySummary,
} from "./organizationActivity";
import { projectActivitySummary } from "./projectActivity";
import { RecordActivityDetails } from "./RecordActivity";
import { purgeSummary, systemActionLabels } from "./systemActivity";

export const actionLabels: Record<string, string> = {
  "finance.daily_sync_changed": "changed daily sync",
  "finance.sync_requested": "requested a bank sync",
  "finance.connection_disconnected": "disconnected a bank",
  "finance.transaction_annotated": "updated a transaction annotation",
  "finance.transaction_categorized": "changed the expense category",
  "issue.created": "raised an issue",
  "issue.assigned": "changed the issue assignee",
  "issue.resolved": "resolved an issue",
  "issue.reopened": "reopened an issue",
  "issue.updated": "edited an issue",
  "api_key.created": "created an API key",
  "api_key.revoked": "revoked an API key",
  "form.answer_changed": "changed an answer",
  "form.answer_conflict_resolved": "resolved an answer conflict",
  "business.created": "added a business",
  "business.deleted": "deleted a business",
  "business.restored": "restored a business",
  "business.updated": "edited a business",
  "inbox.email_archived": "archived an email",
  "inbox.email_linked": "linked an email",
  "inbox.email_restored": "restored an email",
  "inbox.email_trashed": "moved an email to Trash",
  "inbox.email_unlinked": "unlinked an email",
  "library.file_deleted": "deleted a file",
  "library.file_moved": "moved a file",
  "library.file_uploaded": "uploaded a file",
  "library.folder_created": "created a folder",
  "library.folder_deleted": "deleted a folder",
  "library.folder_renamed": "renamed a folder",
  "form.completed": "completed the form",
  "form.offline_synced": "synced an offline form",
  "form.discarded": "discarded the form",
  "form.image_removed": "removed an image",
  "form.image_uploaded": "attached an image",
  "form.issue_assigned": "changed the issue assignee",
  "form.issue_created": "raised an issue",
  "form.issue_reopened": "reopened an issue",
  "form.issue_resolved": "resolved an issue",
  "form.reopened": "reopened the form",
  "form.started": "started the form",
  "form.template_created": "created the form template",
  "form.template_discarded": "discarded the form template",
  "form.template_published": "published the form template",
  "form.template_restored": "restored the form template",
  "form.template_unpublished": "unpublished the form template",
  "form.template_version_saved": "saved a form template version",
  "contract.created": "created a contract",
  "contract.deleted": "deleted a contract",
  "contract.sent": "sent a contract for signature",
  "contract.voided": "voided a contract",
  "contract_template.created": "created a contract template",
  "contract_template.deleted": "deleted a contract template",
  "contract_template.version_saved": "saved a contract template version",
  "employee_requirement.assigned": "requested a form or check",
  "employee_requirement.deleted": "removed a request",
  "employee_requirement.document_uploaded": "uploaded a requested form",
  "employee_requirement.due_date_changed": "changed a request's due date",
  "employee_requirement.screening_requested": "requested a background check",
  "employee_requirement.status_changed": "changed a request's status",
  "equipment.assigned": "changed the equipment assignee",
  "equipment.created": "added equipment",
  "equipment.deleted": "deleted equipment",
  "equipment.restored": "restored equipment",
  "equipment.updated": "edited equipment",
  "organization.group_created": "created a group",
  "organization.group_deleted": "deleted a group",
  "organization.group_updated": "changed a group",
  "organization.member_role_changed": "changed an organization role",
  "organization.member_two_factor_requirement_changed":
    "changed a two-factor requirement",
  "project.created": "created a project",
  "project.deleted": "deleted a project",
  "project.restored": "restored a project",
  "project.template_disabled": "turned off a form template",
  "project.template_enabled": "turned on a form template",
  "project.member_added": "added a project member",
  "project.member_removed": "removed a project member",
  "project.updated": "edited a project",
  ...contractActionLabels,
  ...financeActionLabels,
  ...organizationActionLabels,
  ...systemActionLabels,
};

/** One-line summaries for roots whose events share a format. */
const rootSummaries: Partial<Record<string, (event: ActivityEvent) => string>> =
  {
    api_key: apiKeySummary,
    contract: contractActivitySummary,
    contract_template: contractActivitySummary,
    employee_requirement: requirementActivitySummary,
    equipment: equipmentActivitySummary,
    organization: organizationActivitySummary,
    organization_group: groupActivitySummary,
    organization_invitation: organizationActivitySummary,
    organization_member: memberSummary,
    project: projectActivitySummary,
    user: purgeSummary,
  };

function memberSummary(event: ActivityEvent) {
  if (membershipActions.has(event.action)) return membershipSummary(event);
  const change =
    event.action === "organization.member_two_factor_requirement_changed"
      ? twoFactorSummary(event)
      : [
          `${formatRoles(textValue(event.details.before))} → ${formatRoles(textValue(event.details.after))}`,
          ...apiKeyLines(event.details),
        ].join(" · ");
  return `${memberLabel(event)} · ${change}`;
}

const membershipActions = new Set([
  "organization.member_joined",
  "organization.member_left",
  "organization.member_removed",
]);

export function activitySummary(event: ActivityEvent) {
  const { details } = event;
  // Links are recorded on equipment and transactions too.
  if (isLibraryActivity(event)) return libraryActivitySummary(event);
  if (event.action === "finance.transaction_annotated")
    return "Annotation changes";
  if (event.action === "finance.transaction_categorized") {
    const change = `${categoryLabel(details.before, details.beforeName)} → ${categoryLabel(details.after, details.afterName)}`;
    const rule = categorizedByRule(event);
    return rule ? `${change} · ${rule}` : change;
  }
  const financeSummary = financeActivitySummary(event);
  if (financeSummary !== undefined) return financeSummary;
  const rootSummary = rootSummaries[event.root.type];
  if (rootSummary) return rootSummary(event);
  if (event.action === "form.answer_changed") {
    return `${textValue(details.prompt)} · ${answerLabel(details.before, details.responseType)} → ${answerLabel(details.after, details.responseType)}`;
  }
  if (event.action === "form.answer_conflict_resolved") {
    const kept = recordedAnswer(details.kept);
    const discarded = recordedAnswer(details.discarded);
    return `${textValue(details.prompt)} · kept ${answerLabel(kept?.value, details.responseType)} over ${answerLabel(discarded?.value, details.responseType)}`;
  }
  if (event.action.startsWith("form.template_")) {
    return `Version ${textValue(details.version)}`;
  }
  return textValue(details.title) || textValue(details.filename) || "Details";
}

/** Details that are the root's one-line summary. */
const detailSummaries: Partial<
  Record<string, (event: ActivityEvent) => string>
> = {
  api_key: apiKeySummary,
  contract: contractActivitySummary,
  contract_template: contractActivitySummary,
  employee_requirement: requirementActivitySummary,
  organization: organizationActivitySummary,
  organization_group: groupActivitySummary,
  organization_invitation: organizationActivitySummary,
  project: projectActivitySummary,
  user: purgeSummary,
};

export function ActivityDetails({ event }: { event: ActivityEvent }) {
  const details = event.details;
  // Links are recorded on equipment and transactions too.
  const summary = isLibraryActivity(event)
    ? libraryActivitySummary(event)
    : (financeActivitySummary(event) ??
      (membershipActions.has(event.action)
        ? membershipSummary(event)
        : detailSummaries[event.root.type]?.(event)));
  if (summary !== undefined)
    return <p className="activityDetails">{summary}</p>;
  if (event.root.type === "equipment") {
    return <EquipmentActivityDetails event={event} />;
  }
  if (
    event.action === "finance.transaction_annotated" ||
    event.action === "issue.updated"
  )
    return <RecordActivityDetails event={event} />;
  switch (event.action) {
    case "form.offline_synced":
      return (
        <p className="activityDetails">
          Device-reported times: started {textValue(details.clientStartedAt)},
          completed {textValue(details.clientCompletedAt)}. Synced at{" "}
          {formatDateTime(event.occurredAt)}.
        </p>
      );
    case "organization.member_role_changed":
      return <MemberRoleDetails event={event} />;
    case "organization.member_two_factor_requirement_changed":
      return (
        <div className="activityDetails">
          <p>
            {memberLabel(event)} · {textValue(details.userEmail)}
          </p>
          <p>{twoFactorSummary(event)}</p>
        </div>
      );
    case "finance.transaction_categorized":
      return <CategorizationDetails event={event} />;
    case "form.answer_conflict_resolved":
      return <AnswerConflictDetails event={event} />;
    case "form.answer_changed":
      return (
        <div className="activityDetails">
          <p>{textValue(details.prompt)}</p>
          <p className="activityChange">
            <span>{answerLabel(details.before, details.responseType)}</span>
            <span aria-hidden="true">→</span>
            <span className="srOnly">changed to</span>
            <span>{answerLabel(details.after, details.responseType)}</span>
          </p>
        </div>
      );
    case "issue.assigned":
    case "form.issue_assigned":
      return (
        <div className="activityDetails">
          <p>{textValue(details.title)}</p>
          <p>
            {assigneeLabel(
              details.before,
              details.beforeName,
              details.beforeEmail,
            )}{" "}
            →{" "}
            {assigneeLabel(
              details.after,
              details.afterName,
              details.afterEmail,
            )}
          </p>
        </div>
      );
    case "issue.created":
    case "form.issue_created":
      return (
        <div className="activityDetails">
          <p>{textValue(details.title)}</p>
          {details.description ? <p>{textValue(details.description)}</p> : null}
          <p>
            Priority: {textValue(details.priority)}
            {!event.historical && (
              <>
                {" "}
                · Assigned to:{" "}
                {assigneeLabel(
                  details.assignedTo,
                  details.assigneeName,
                  details.assigneeEmail,
                )}
              </>
            )}
          </p>
        </div>
      );
    case "form.image_uploaded":
    case "form.image_removed":
      return (
        <p className="activityDetails">
          {textValue(details.filename)} · {textValue(details.title)}
        </p>
      );
    case "form.template_created":
    case "form.template_discarded":
    case "form.template_published":
    case "form.template_restored":
    case "form.template_unpublished":
    case "form.template_version_saved":
      return <TemplateDetails details={details} />;
    default:
      return details.title ? (
        <p className="activityDetails">{textValue(details.title)}</p>
      ) : null;
  }
}

/** A form template version, and the published global version a copy started from. */
function TemplateDetails({ details }: { details: ActivityEvent["details"] }) {
  const source = details.copiedFrom;
  const copiedVersion =
    typeof source === "object" && source !== null
      ? textValue(Reflect.get(source, "version"))
      : "";
  const copied =
    typeof source === "object" && source !== null
      ? ` · Copied from ${textValue(Reflect.get(source, "name")) || "a global template"}${copiedVersion && `, version ${copiedVersion}`}`
      : null;
  return (
    <p className="activityDetails">
      Version {textValue(details.version)}
      {copied}
    </p>
  );
}

function MemberRoleDetails({ event }: { event: ActivityEvent }) {
  return (
    <div className="activityDetails">
      <p>
        {memberLabel(event)} · {textValue(event.details.userEmail)}
      </p>
      <p>
        {formatRoles(textValue(event.details.before))} →{" "}
        {formatRoles(textValue(event.details.after))}
      </p>
      {apiKeyLines(event.details).map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  );
}

function twoFactorSummary({ details }: ActivityEvent) {
  const label = (required: unknown) => (required ? "Required" : "Not required");
  return `Two-factor: ${label(details.before)} → ${label(details.after)}`;
}

/** One answer of an answer conflict: its value, and when and by whom given. */
interface RecordedAnswer {
  at: string;
  by: string;
  value: unknown;
}

/** Reads a conflict's answer; null when the item stayed unanswered. */
function recordedAnswer(recorded: unknown): RecordedAnswer | null {
  if (typeof recorded !== "object" || recorded === null) return null;
  const by =
    "answeredBy" in recorded &&
    typeof recorded.answeredBy === "object" &&
    recorded.answeredBy !== null
      ? recorded.answeredBy
      : null;
  return {
    at: "answeredAt" in recorded ? textValue(recorded.answeredAt) : "",
    by:
      (by && "name" in by ? textValue(by.name) : "") ||
      (by && "email" in by ? textValue(by.email) : ""),
    value: "value" in recorded ? recorded.value : null,
  };
}

/** Two answers to one item given without either seeing the other. */
function AnswerConflictDetails({ event }: { event: ActivityEvent }) {
  const { details } = event;
  const line = (label: string, answer: RecordedAnswer | null) =>
    [
      `${label}: ${answerLabel(answer?.value, details.responseType)}`,
      answer?.by,
      answer?.at && formatDateTime(answer.at),
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <div className="activityDetails">
      <p>{textValue(details.prompt)}</p>
      <p>{line("Kept", recordedAnswer(details.kept))}</p>
      <p>{line("Discarded", recordedAnswer(details.discarded))}</p>
      <p>
        {details.reason === "completed"
          ? "The form had already been completed."
          : "The later answer was kept."}
      </p>
    </div>
  );
}

function answerLabel(value: unknown, responseType: unknown) {
  if (value == null || value === "") return "Unanswered";
  if (responseType === "check") {
    if (value === "na") return "N/A";
    if (value === "pass") return "Pass";
    if (value === "fail") return "Fail";
  }
  return textValue(value);
}

/** A category change, and the rule that made it when one did. */
function CategorizationDetails({ event }: { event: ActivityEvent }) {
  const { details } = event;
  const rule = categorizedByRule(event);
  return (
    <div className="activityDetails">
      <p className="activityChange">
        <span>{categoryLabel(details.before, details.beforeName)}</span>
        <span aria-hidden="true">→</span>
        <span className="srOnly">changed to</span>
        <span>{categoryLabel(details.after, details.afterName)}</span>
      </p>
      {rule && <p>{rule}</p>}
    </div>
  );
}

/** Names the category as it was when the event was recorded. */
function categoryLabel(id: unknown, name: unknown) {
  if (id == null) return "Uncategorized";
  return textValue(name) || "Deleted category";
}

function apiKeySummary({ details }: ActivityEvent) {
  const access = details.access === "write" ? "Read and write" : "Read only";
  const reason = apiKeyRevocationReason(details.reason);
  return [
    access,
    `${textValue(details.prefix)}…`,
    ...(reason ? [reason] : []),
  ].join(" · ");
}

function memberLabel(event: ActivityEvent) {
  return (
    textValue(event.details.userName) ||
    textValue(event.details.userEmail) ||
    event.root.label
  );
}
