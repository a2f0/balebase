import { Badge, Button, Select } from "@balebase/ui/react";
import type {
  EmployeeRequirement,
  EmployeeRequirementStatus,
} from "@balebase/validators/employeeForms";
import {
  employeeRequirementLimits,
  isUsStateCode,
} from "@balebase/validators/rules";
import { useState } from "react";
import { balebase } from "../balebase";
import { usePaidFeaturesEnabled } from "../organizations/PaidFeatures";
import { formatDate } from "../shared/labels";
import {
  downloadEmployeeForm,
  downloadScreeningConsent,
} from "./employeeFormDownloads";
import {
  canCompleteRequirement,
  reviewRevisionForStatus,
} from "./employeeOnboarding";
import { isClosedReportStatus } from "./requirementStatus";
import type { RequirementAction } from "./useManagedRequirements";

/** A handler's controls for one request, in a list or on its own page. */
export function RequirementActions({
  action,
  busy,
  requirement,
}: {
  action: RequirementAction;
  busy: boolean;
  requirement: EmployeeRequirement;
}) {
  const [reviewedRevision, setReviewedRevision] = useState<number | null>(null);
  const locked = screeningLocked(requirement);
  return (
    <div className="requirementActions">
      <RequirementDocumentControl
        action={action}
        busy={busy}
        onDownloaded={setReviewedRevision}
        requirement={requirement}
      />
      {/* Credit reports ordered through hosted invitations still refresh. */}
      {((requirement.kind === "background_check" &&
        (requirement.checkrAvailable ||
          requirement.checkrRequested ||
          requirement.checkrSubmitting)) ||
        requirement.checkrReportStatus) && (
        <CheckrControl action={action} busy={busy} requirement={requirement} />
      )}
      {(requirement.kind === "form" ||
        (!requirement.checkrAvailable && !locked) ||
        isClosedReportStatus(requirement.checkrReportStatus)) && (
        <RequirementStatusControl
          action={action}
          busy={busy}
          requirement={requirement}
          reviewedRevision={reviewedRevision}
        />
      )}
      <input
        aria-label={`Due date for ${requirement.title}`}
        className="input inputSm"
        disabled={busy}
        onChange={(event) =>
          void action(
            () =>
              balebase().api.employeeForms.update(requirement.id, {
                dueDate: event.target.value,
              }),
            "Due date updated.",
          )
        }
        type="date"
        value={requirement.dueDate}
      />
      {!locked && (
        <Button
          disabled={busy}
          onClick={() =>
            void action(
              () => balebase().api.employeeForms.delete(requirement.id),
              "Requirement removed.",
            )
          }
          size="sm"
          variant="danger"
        >
          Remove
        </Button>
      )}
    </div>
  );
}

function ConsentDownload({
  action,
  busy,
  id,
}: {
  action: RequirementAction;
  busy: boolean;
  id: string;
}) {
  return (
    <Button
      disabled={busy}
      onClick={() =>
        void action(() => downloadScreeningConsent(id), "Download started.")
      }
      size="sm"
      variant="ghost"
    >
      Signed authorization
    </Button>
  );
}

function CheckrControl({
  action,
  busy,
  requirement,
}: {
  action: RequirementAction;
  busy: boolean;
  requirement: EmployeeRequirement;
}) {
  const paidFeaturesEnabled = usePaidFeaturesEnabled();
  const status = requirement.checkrReportStatus;
  if (status && !isClosedReportStatus(status)) {
    return (
      <CheckrReportControl
        action={action}
        busy={busy}
        requirement={requirement}
      />
    );
  }
  // Checkr orders only background checks now; a hosted credit report that was
  // canceled is tracked by hand.
  if (requirement.kind !== "background_check") return null;
  if (!paidFeaturesEnabled)
    return (
      <span className="rowMeta">
        Paid features are disabled for this organization.
      </span>
    );
  // A submission Checkr did not finish resumes when the person submits again.
  if (requirement.checkrSubmitting) {
    return (
      <span className="rowMeta">
        Waiting for{" "}
        {requirement.targetName ?? requirement.targetEmail ?? "the person"} to
        finish submitting
      </span>
    );
  }
  return (
    <CheckrRequestControl
      action={action}
      busy={busy}
      requirement={requirement}
    />
  );
}

function CheckrReportControl({
  action,
  busy,
  requirement,
}: {
  action: RequirementAction;
  busy: boolean;
  requirement: EmployeeRequirement;
}) {
  return (
    <>
      <Button
        disabled={busy}
        onClick={() =>
          void action(
            () => balebase().api.employeeForms.refreshScreening(requirement.id),
            "Checkr status refreshed.",
          )
        }
        size="sm"
      >
        Refresh check
      </Button>
      {requirement.hasCheckrConsent && (
        <ConsentDownload action={action} busy={busy} id={requirement.id} />
      )}
    </>
  );
}

/** Asks the person to complete a check, or changes a waiting request. */
function CheckrRequestControl({
  action,
  busy,
  requirement,
}: {
  action: RequirementAction;
  busy: boolean;
  requirement: EmployeeRequirement;
}) {
  const [state, setState] = useState(
    requirement.checkrWorkLocation?.state ?? "",
  );
  const [city, setCity] = useState(requirement.checkrWorkLocation?.city ?? "");
  const stateCode = isUsStateCode(state) ? state : null;
  const person = requirement.targetName ?? requirement.targetEmail ?? "them";
  return (
    <div className="checkrStart">
      <input
        aria-label={`Work state for ${requirement.title}`}
        autoCapitalize="characters"
        className="input inputSm checkrState"
        disabled={busy}
        maxLength={2}
        onChange={(event) => setState(event.target.value.toUpperCase())}
        placeholder="State"
        value={state}
      />
      <input
        aria-label={`Work city for ${requirement.title}`}
        className="input inputSm checkrCity"
        disabled={busy}
        maxLength={employeeRequirementLimits.city}
        onChange={(event) => setCity(event.target.value)}
        placeholder="City (optional)"
        value={city}
      />
      <Button
        disabled={busy || !stateCode}
        onClick={() => {
          if (!stateCode) return;
          void action(
            () =>
              balebase().api.employeeForms.requestScreening(
                requirement.id,
                stateCode,
                city,
              ),
            ({ emailed }) =>
              emailed
                ? `Background check requested. ${person} was emailed a link.`
                : `Background check requested, but the email to ${person} couldn’t be sent. Ask them to open Forms and checks in Balebase.`,
          );
        }}
        size="sm"
      >
        {requirement.checkrRequested
          ? "Update request"
          : requirement.checkrReportStatus
            ? "Request again"
            : "Request background check"}
      </Button>
    </div>
  );
}

export function CheckrResult({
  completedAt,
  result,
}: {
  completedAt: string | null;
  result: string;
}) {
  return (
    <div className="checkrResult">
      <Badge tone={checkrResultTone(result)}>
        Checkr result: {formatCheckrResult(result)}
      </Badge>
      {completedAt && (
        <span className="rowMeta">Completed {formatDate(completedAt)}</span>
      )}
      {result === "consider" && (
        <p className="rowMeta">
          The report found records to review. Review it in Checkr before making
          a decision.
        </p>
      )}
    </div>
  );
}

function RequirementDocumentControl({
  action,
  busy,
  onDownloaded,
  requirement,
}: {
  action: RequirementAction;
  busy: boolean;
  onDownloaded: (revision: number) => void;
  requirement: EmployeeRequirement;
}) {
  return (
    <>
      {requirement.kind === "form" && requirement.memberId && (
        <label className="requirementUpload">
          <span>
            {requirement.hasDocument ? "Replace file" : "Upload file"}
          </span>
          <input
            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) {
                void action(
                  () =>
                    balebase().api.employeeForms.upload(requirement.id, file),
                  "Form submitted.",
                );
              }
              event.target.value = "";
            }}
            type="file"
          />
        </label>
      )}
      {requirement.hasDocument && (
        <Button
          disabled={busy}
          onClick={() =>
            void action(async () => {
              const revision = await downloadEmployeeForm(
                requirement.id,
                requirement.documentFilename ?? "form",
              );
              onDownloaded(revision);
            }, "Download started.")
          }
          size="sm"
          variant="ghost"
        >
          Download {requirement.documentFilename}
        </Button>
      )}
    </>
  );
}

function RequirementStatusControl({
  action,
  busy,
  requirement,
  reviewedRevision,
}: {
  action: RequirementAction;
  busy: boolean;
  requirement: EmployeeRequirement;
  reviewedRevision: number | null;
}) {
  if (requirement.kind === "form" && !requirement.hasDocument) return null;
  return (
    <Select
      aria-label={`Status for ${requirement.title}`}
      className="inputSm"
      disabled={busy}
      onChange={(event) =>
        void action(
          () =>
            balebase().api.employeeForms.update(requirement.id, {
              documentRevision: reviewRevisionForStatus(
                requirement.kind,
                requirement.documentRevision,
                reviewedRevision,
                event.target.value as EmployeeRequirementStatus,
              ),
              status: event.target.value as EmployeeRequirementStatus,
            }),
          "Status updated.",
        )
      }
      value={requirement.status}
    >
      <option value="pending">Pending</option>
      {requirement.kind === "form" ? (
        <option value="submitted">Submitted</option>
      ) : (
        <option value="in_progress">In progress</option>
      )}
      <option
        disabled={
          !canCompleteRequirement(
            requirement.kind,
            requirement.documentRevision,
            reviewedRevision,
          )
        }
        value="complete"
      >
        Complete
      </option>
    </Select>
  );
}

/** Submitted to Checkr, or being submitted, and not canceled. */
function screeningLocked(requirement: EmployeeRequirement) {
  return (
    requirement.checkrSubmitting ||
    (requirement.checkrReportStatus !== null &&
      !isClosedReportStatus(requirement.checkrReportStatus))
  );
}

function checkrResultTone(result: string) {
  if (result === "clear") return "success";
  if (result === "consider") return "warning";
  return "neutral";
}

function formatCheckrResult(result: string) {
  return result
    .replaceAll("_", " ")
    .replace(/^./, (letter) => letter.toUpperCase());
}
