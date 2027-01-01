import {
  Badge,
  Banner,
  Button,
  Card,
  EmptyState,
  LoadingState,
  SectionTabs,
  Toast,
} from "@balebase/ui/react";
import type { EmployeeRequirement } from "@balebase/validators/employeeForms";
import { ActivityFeed } from "../activity/ActivityFeed";
import { usePaidFeaturesEnabled } from "../organizations/PaidFeatures";
import { BackLink } from "../routing/BackLink";
import { usePageTabs } from "../routing/usePageTabs";
import { AppButtonLink, AppLink } from "../shared/AppLink";
import { formatCalendarDate, formatDate } from "../shared/labels";
import {
  myDocumentsPath,
  organizationPeoplePath,
} from "../workspace/workspacePaths";
import { requirementKinds } from "./myRequirementParts";
import { CheckrResult, RequirementActions } from "./RequirementActions";
import {
  isClosedReportStatus,
  managerNextStep,
  requirementBadge,
} from "./requirementStatus";
import { useManagedRequirements } from "./useManagedRequirements";

/**
 * A manager's page for one requested form or check: who it's for, where it
 * stands, what happens next, and every control the People list offers.
 */
export function OrganizationRequirementPage({
  canManage,
  onNavigate,
  requirementId,
}: {
  canManage: boolean;
  onNavigate: (pathname: string) => void;
  requirementId: string;
}) {
  if (!canManage) {
    return (
      <EmptyState
        actions={
          <AppButtonLink href={myDocumentsPath()} onNavigate={onNavigate}>
            Open My documents
          </AppButtonLink>
        }
        icon="lock"
        title="Only organization managers can open requests here."
      >
        Your own forms and checks are in My documents.
      </EmptyState>
    );
  }
  return (
    <ManagedRequirement onNavigate={onNavigate} requirementId={requirementId} />
  );
}

function ManagedRequirement({
  onNavigate,
  requirementId,
}: {
  onNavigate: (pathname: string) => void;
  requirementId: string;
}) {
  const { action, busy, error, loading, notice, reload, requirements } =
    useManagedRequirements();
  const requirement = requirements?.find(({ id }) => id === requirementId);
  const back = (
    <BackToPeople memberId={requirement?.memberId} onNavigate={onNavigate} />
  );
  if (!requirements) {
    return (
      <>
        {back}
        {loading ? (
          <LoadingState label="Loading request…" />
        ) : (
          <Banner
            actions={
              <Button onClick={() => void reload()} size="sm">
                Try again
              </Button>
            }
            tone="danger"
          >
            {error ?? "Could not load requirements."}
          </Banner>
        )}
      </>
    );
  }
  if (!requirement) {
    return (
      <>
        {back}
        {notice && <Toast tone="success">{notice}</Toast>}
        <EmptyState icon="document" title="This request isn’t here">
          It may have been removed.
        </EmptyState>
      </>
    );
  }
  return (
    <>
      {back}
      {error && <Toast tone="danger">{error}</Toast>}
      {notice && <Toast tone="success">{notice}</Toast>}
      <RequirementSections
        action={action}
        busy={busy}
        onNavigate={onNavigate}
        requirement={requirement}
      />
    </>
  );
}

/** The request's details and next step, and its history, as tabs. */
export function RequirementSections({
  action,
  busy,
  linkPeople = true,
  onNavigate,
  requirement,
}: {
  action: ReturnType<typeof useManagedRequirements>["action"];
  busy: boolean;
  /** Whether the viewer can open People, which is for owners and admins. */
  linkPeople?: boolean;
  onNavigate: (pathname: string) => void;
  requirement: EmployeeRequirement;
}) {
  const sections = usePageTabs([
    { id: "details", label: "Details" },
    { id: "activity", label: "Activity" },
  ]);
  const badge = requirementBadge(requirement);
  const paidFeaturesEnabled = usePaidFeaturesEnabled();
  const backgroundCheckDisabled =
    !paidFeaturesEnabled &&
    requirement.kind === "background_check" &&
    requirement.status !== "complete" &&
    (!requirement.checkrReportStatus ||
      isClosedReportStatus(requirement.checkrReportStatus));
  return (
    <>
      <SectionTabs label="Request sections">{sections.tabs}</SectionTabs>
      {sections.panel(
        "details",
        <>
          <Card
            actions={<Badge tone={badge.tone}>{badge.label}</Badge>}
            description={requirementKinds[requirement.kind].label}
            title={requirement.title}
          >
            <RequirementFacts
              linkPeople={linkPeople}
              onNavigate={onNavigate}
              requirement={requirement}
            />
            {requirement.checkrResult && (
              <CheckrResult
                completedAt={requirement.completedAt}
                result={requirement.checkrResult}
              />
            )}
          </Card>
          <Card title="Next step">
            <p>
              {backgroundCheckDisabled
                ? "Enable paid features in Organization settings before requesting or submitting this background check."
                : managerNextStep(requirement)}
            </p>
            <RequirementActions
              action={action}
              busy={busy}
              requirement={requirement}
            />
          </Card>
        </>,
      )}
      {sections.panel(
        "activity",
        <ActivityFeed
          refreshKey={requirement}
          source={{ id: requirement.id, type: "employee_requirement" }}
        />,
      )}
    </>
  );
}

function RequirementFacts({
  linkPeople,
  onNavigate,
  requirement,
}: {
  linkPeople: boolean;
  onNavigate: (pathname: string) => void;
  requirement: EmployeeRequirement;
}) {
  const person = requirement.targetName ?? requirement.targetEmail ?? "—";
  const location = requirement.checkrWorkLocation;
  return (
    <dl className="keyValue">
      <dt>Requested from</dt>
      <dd>
        {requirement.memberId && linkPeople ? (
          <AppLink
            href={organizationPeoplePath(requirement.memberId)}
            onNavigate={onNavigate}
          >
            {person}
          </AppLink>
        ) : (
          person
        )}
        {requirement.invitationId && requirement.invitationStatus === "pending"
          ? " (invited)"
          : !requirement.memberId
            ? " (no longer a member)"
            : ""}
      </dd>
      {requirement.targetName && requirement.targetEmail && (
        <>
          <dt>Email</dt>
          <dd>{requirement.targetEmail}</dd>
        </>
      )}
      <dt>Due</dt>
      <dd>{formatCalendarDate(requirement.dueDate)}</dd>
      {requirement.completedAt && (
        <>
          <dt>Completed</dt>
          <dd>{formatDate(requirement.completedAt)}</dd>
        </>
      )}
      {requirement.kind === "background_check" && (
        <>
          <dt>Checkr</dt>
          <dd>{checkrStage(requirement)}</dd>
        </>
      )}
      {location && (
        <>
          <dt>Work location</dt>
          <dd>{[location.city, location.state].filter(Boolean).join(", ")}</dd>
        </>
      )}
      {requirement.checkrReportStatus && (
        <>
          <dt>Report status</dt>
          <dd>{requirement.checkrReportStatus.replaceAll("_", " ")}</dd>
        </>
      )}
      {requirement.documentFilename && (
        <>
          <dt>File</dt>
          <dd>{requirement.documentFilename}</dd>
        </>
      )}
      {requirement.hasCheckrConsent && (
        <>
          <dt>Authorization</dt>
          <dd>Signed</dd>
        </>
      )}
    </dl>
  );
}

function checkrStage(requirement: EmployeeRequirement) {
  if (requirement.checkrReportStatus) return "Report ordered";
  if (requirement.checkrSubmitting) return "Submitting";
  if (requirement.checkrRequested) return "Requested, waiting for details";
  if (requirement.checkrAvailable) return "Not requested";
  return "Not available; tracked by hand";
}

function BackToPeople({
  memberId,
  onNavigate,
}: {
  memberId: string | null | undefined;
  onNavigate: (pathname: string) => void;
}) {
  return (
    <div>
      <BackLink
        href={organizationPeoplePath(memberId ?? undefined)}
        onNavigate={onNavigate}
      >
        {memberId ? "Back to member" : "All people"}
      </BackLink>
    </div>
  );
}
