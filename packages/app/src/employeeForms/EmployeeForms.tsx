import { Badge, Button, Card, LoadingState, Toast } from "@balebase/ui/react";
import type { EmployeeRequirement } from "@balebase/validators/employeeForms";
import { type FormEvent, useState } from "react";
import { useHandlesBackgroundChecks } from "../backgroundChecks/BackgroundChecksAccess";
import { balebase } from "../balebase";
import { usePaidFeaturesEnabled } from "../organizations/PaidFeatures";
import { AppLink } from "../shared/AppLink";
import { formatCalendarDate } from "../shared/labels";
import {
  backgroundCheckPath,
  organizationRequirementPath,
} from "../workspace/workspacePaths";
import type { RequirementDraft } from "./employeeOnboarding";
import { CheckrResult, RequirementActions } from "./RequirementActions";
import { RequirementDraftEditor } from "./RequirementDraftEditor";
import { requirementBadge } from "./requirementStatus";
import {
  inRequirementScope,
  type RequirementAction,
  type RequirementScope,
  useManagedRequirements,
} from "./useManagedRequirements";

/**
 * A manager's view of requested forms and checks in one scope. On a member's
 * page, managers also request new ones; requests without a member page keep
 * every other control. People complete their own in My documents.
 */
export function EmployeeForms({
  onNavigate,
  scope,
}: {
  onNavigate: (pathname: string) => void;
  scope: RequirementScope;
}) {
  const {
    action,
    busy,
    error,
    loading,
    notice,
    reload: load,
    requirements: all,
  } = useManagedRequirements();
  const requirements = all?.filter((item) => inRequirementScope(scope, item));
  const handlesBackgroundChecks = useHandlesBackgroundChecks();

  return (
    <Card
      description={scopeDescription(scope, handlesBackgroundChecks)}
      title={
        scope.kind === "member"
          ? "Forms and checks"
          : "Invitees and former members"
      }
    >
      {error && <Toast tone="danger">{error}</Toast>}
      {notice && <Toast tone="success">{notice}</Toast>}
      {scope.kind === "member" && (
        <RequirementAssignmentForm
          action={action}
          busy={busy}
          memberId={scope.memberId}
        />
      )}
      {!requirements && loading ? (
        <LoadingState label="Loading requirements…" />
      ) : !requirements ? (
        <Button onClick={() => void load()} size="sm" type="button">
          Retry loading requirements
        </Button>
      ) : requirements.length === 0 ? (
        <p className="textSm textMuted">
          No forms or checks have been requested.
        </p>
      ) : (
        <ul className="requirementList">
          {requirements.map((requirement) => (
            <RequirementItem
              action={action}
              busy={busy}
              key={requirement.id}
              onNavigate={onNavigate}
              requirement={requirement}
              showTarget={scope.kind === "unattached"}
            />
          ))}
        </ul>
      )}
    </Card>
  );
}

function RequirementAssignmentForm({
  action,
  busy,
  memberId,
}: {
  action: RequirementAction;
  busy: boolean;
  memberId: string;
}) {
  const paidFeaturesEnabled = usePaidFeaturesEnabled();
  const [drafts, setDrafts] = useState<RequirementDraft[]>([]);
  const canSend =
    drafts.length > 0 &&
    (paidFeaturesEnabled ||
      drafts.every(({ kind }) => kind !== "background_check"));
  function assign(event: FormEvent) {
    event.preventDefault();
    if (!canSend) return;
    void action(async () => {
      await balebase().api.employeeForms.create({ memberId }, drafts);
      setDrafts([]);
    }, "Requests sent.");
  }

  return (
    <form className="requirementAssignment" onSubmit={assign}>
      <RequirementDraftEditor
        drafts={drafts}
        disabled={busy}
        onChange={setDrafts}
      />
      <Button busy={busy} disabled={!canSend} type="submit" variant="primary">
        Send requests
      </Button>
    </form>
  );
}

function RequirementItem({
  action,
  busy,
  onNavigate,
  requirement,
  showTarget,
}: {
  action: RequirementAction;
  busy: boolean;
  onNavigate: (pathname: string) => void;
  requirement: EmployeeRequirement;
  /** Name the person when the list is not already one person's page. */
  showTarget: boolean;
}) {
  const badge = requirementBadge(requirement);
  return (
    <li className="requirementItem">
      <div className="requirementItemHeader">
        <div>
          <strong>
            <AppLink
              href={
                requirement.kind === "background_check"
                  ? backgroundCheckPath(requirement.id)
                  : organizationRequirementPath(requirement.id)
              }
              onNavigate={onNavigate}
            >
              {requirement.title}
            </AppLink>
          </strong>
          {showTarget && (
            <span className="rowMeta">
              {" "}
              · {requirement.targetName ?? requirement.targetEmail}
              {requirement.invitationId ? " (invited)" : ""}
            </span>
          )}
          <span className="rowMeta">
            {" "}
            · Due {formatCalendarDate(requirement.dueDate)}
          </span>
        </div>
        <Badge tone={badge.tone}>{badge.label}</Badge>
      </div>
      {requirement.checkrResult && (
        <CheckrResult
          completedAt={requirement.completedAt}
          result={requirement.checkrResult}
        />
      )}
      <RequirementActions
        action={action}
        busy={busy}
        requirement={requirement}
      />
    </li>
  );
}

function scopeDescription(
  scope: RequirementScope,
  handlesBackgroundChecks: boolean,
) {
  if (scope.kind === "unattached")
    return "Requests for people who haven’t accepted their invitation yet, or who have left the organization.";
  return handlesBackgroundChecks
    ? "Request tax forms, set due dates, request Checkr background checks, and track credit checks."
    : "Request tax forms, set due dates, and track credit checks. Groups with Background checks access, such as HR, request background checks.";
}
