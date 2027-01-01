import {
  Banner,
  Button,
  Card,
  confirmDialog,
  EmptyState,
  Field,
  LoadingState,
  Page,
  PageBody,
  PageHeader,
  Toast,
} from "@balebase/ui/react";
import { type FormEvent, useState } from "react";
import { balebase } from "../balebase";
import { OrganizationBilling } from "../billing/OrganizationBilling";
import { OrganizationRequirementPage } from "../employeeForms/OrganizationRequirementPage";
import { AppLink } from "../shared/AppLink";
import { throwIfRefused } from "../shared/errors";
import { useAction } from "../shared/useAction";
import { canLeaveWorkspace } from "../workspace/navigationGuard";
import {
  organizationAccessPath,
  organizationGroupIdForPath,
  organizationMemberIdForPath,
  organizationRequirementIdForPath,
  organizationSettingsPage,
} from "../workspace/workspacePaths";
import { OrganizationApiKeys } from "./OrganizationApiKeys";
import { OrganizationAccessSettings } from "./OrganizationGroups";
import { OrganizationMemberDetail } from "./OrganizationMemberDetail";
import { OrganizationPaidFeatures } from "./OrganizationPaidFeatures";
import { OrganizationPeople } from "./OrganizationPeople";
import {
  canDeleteOrganization,
  canLeaveOrganizationWithOwnerCount,
  canManageOrganization,
  formatRoles,
  type WorkspaceOrganization,
} from "./organizationState";

type OrganizationGeneralAction = "delete" | "leave" | "save";

export function OrganizationSettings({
  accessError,
  activeOrganizationId,
  memberRole,
  onAccessChanged,
  onDeleted,
  onNavigate,
  onWorkspaceChanged,
  organizations,
  ownerCount,
  pathname,
}: {
  accessError: string | undefined;
  activeOrganizationId: string | undefined;
  memberRole: string | undefined;
  onAccessChanged: () => Promise<void>;
  /** The active organization is deleted: shows what the person has left. */
  onDeleted: () => Promise<void>;
  onNavigate: (pathname: string) => void;
  onWorkspaceChanged: () => Promise<void>;
  organizations: WorkspaceOrganization[];
  ownerCount: number;
  pathname: string;
}) {
  const organization = organizations.find(
    ({ id }) => id === activeOrganizationId,
  );
  const page = organizationSettingsPage(pathname);
  const canManage = canManageOrganization(memberRole);
  return (
    <Page>
      <PageHeader
        eyebrow="Organization"
        tabs={
          <OrganizationSettingsNavigation
            canManage={canManage}
            onNavigate={onNavigate}
            page={page}
          />
        }
        tabsLabel="Organization settings"
        title={organization?.name ?? "Organization settings"}
      />
      <PageBody
        className={
          page === "general" || page === "billing" || page === "api-keys"
            ? "organizationNarrowBody"
            : undefined
        }
      >
        <OrganizationSettingsPageContent
          accessError={accessError}
          canManage={canManage}
          groupId={organizationGroupIdForPath(pathname)}
          memberId={organizationMemberIdForPath(pathname)}
          memberRole={memberRole}
          onAccessChanged={onAccessChanged}
          onDeleted={onDeleted}
          onNavigate={onNavigate}
          onWorkspaceChanged={onWorkspaceChanged}
          organization={organization}
          organizations={organizations}
          ownerCount={ownerCount}
          page={page}
          requirementId={organizationRequirementIdForPath(pathname)}
        />
      </PageBody>
    </Page>
  );
}

function OrganizationSettingsPageContent({
  accessError,
  canManage,
  groupId,
  memberId,
  memberRole,
  onAccessChanged,
  onDeleted,
  onNavigate,
  onWorkspaceChanged,
  organization,
  organizations,
  ownerCount,
  page,
  requirementId,
}: {
  accessError: string | undefined;
  canManage: boolean;
  groupId: string | undefined;
  memberId: string | undefined;
  memberRole: string | undefined;
  onAccessChanged: () => Promise<void>;
  onDeleted: () => Promise<void>;
  onNavigate: (pathname: string) => void;
  onWorkspaceChanged: () => Promise<void>;
  organization: WorkspaceOrganization | undefined;
  organizations: WorkspaceOrganization[];
  ownerCount: number;
  page: ReturnType<typeof organizationSettingsPage>;
  requirementId: string | undefined;
}) {
  if (!organization) return <LoadingState label="Loading organization…" />;
  if (page === "people" && requirementId) {
    return (
      <OrganizationRequirementPage
        canManage={memberRole === undefined || canManage}
        key={requirementId}
        onNavigate={onNavigate}
        requirementId={requirementId}
      />
    );
  }
  if (page === "people" && memberId) {
    return (
      <OrganizationMemberDetail
        key={memberId}
        memberId={memberId}
        onAccessChanged={onAccessChanged}
        onNavigate={onNavigate}
        organization={organization}
      />
    );
  }
  if (page === "people") {
    return (
      <OrganizationPeople
        organization={organization}
        onAccessChanged={onAccessChanged}
        onNavigate={onNavigate}
      />
    );
  }
  if (page === "access" || page === "api-keys") {
    if (memberRole !== undefined && !canManage) {
      return <SettingsAccessDenied onNavigate={onNavigate} />;
    }
    return page === "access" ? (
      <OrganizationAccessSettings
        groupId={groupId}
        onAccessChanged={onAccessChanged}
        onNavigate={onNavigate}
        organizationId={organization.id}
      />
    ) : (
      <OrganizationApiKeys organizationId={organization.id} />
    );
  }
  if (page === "billing") {
    return (
      <OrganizationBilling
        onPlanChanged={onAccessChanged}
        organizationId={organization.id}
      />
    );
  }
  return (
    <OrganizationGeneral
      accessError={accessError}
      memberRole={memberRole}
      onAccessChanged={onAccessChanged}
      onDeleted={onDeleted}
      onWorkspaceChanged={onWorkspaceChanged}
      organization={organization}
      organizations={organizations}
      ownerCount={ownerCount}
    />
  );
}

function OrganizationSettingsNavigation({
  canManage,
  onNavigate,
  page,
}: {
  canManage: boolean;
  onNavigate: (pathname: string) => void;
  page: ReturnType<typeof organizationSettingsPage>;
}) {
  const items = [
    { label: "General", page: "general", path: "/organization" },
    { label: "People", page: "people", path: "/organization/people" },
    { label: "Billing", page: "billing", path: "/organization/billing" },
    ...(canManage
      ? [
          {
            label: "Access",
            page: "access",
            path: organizationAccessPath,
          },
          {
            label: "API keys",
            page: "api-keys",
            path: "/organization/api-keys",
          },
        ]
      : []),
  ] as const;
  return (
    <>
      {items.map((item) => (
        <AppLink
          aria-current={page === item.page ? "page" : undefined}
          className="tab"
          href={item.path}
          key={item.path}
          onNavigate={onNavigate}
        >
          {item.label}
        </AppLink>
      ))}
    </>
  );
}

function OrganizationGeneral({
  accessError,
  memberRole,
  onAccessChanged,
  onDeleted,
  onWorkspaceChanged,
  organization,
  organizations,
  ownerCount,
}: {
  accessError: string | undefined;
  memberRole: string | undefined;
  onAccessChanged: () => Promise<void>;
  onDeleted: () => Promise<void>;
  onWorkspaceChanged: () => Promise<void>;
  organization: WorkspaceOrganization;
  organizations: WorkspaceOrganization[];
  ownerCount: number;
}) {
  const hasAnotherOrganization = organizations.some(
    ({ id }) => id !== organization.id,
  );
  const canLeave = Boolean(
    memberRole &&
      canLeaveOrganizationWithOwnerCount(
        memberRole,
        ownerCount,
        hasAnotherOrganization,
      ),
  );
  const canDelete = canDeleteOrganization(memberRole);
  const actions = useOrganizationGeneralActions(
    organization,
    canLeave,
    onWorkspaceChanged,
    onDeleted,
  );

  return (
    <>
      {accessError && <Banner tone="danger">{accessError}</Banner>}
      {actions.error && <Toast tone="danger">{actions.error}</Toast>}
      {actions.notice && <Toast tone="success">{actions.notice}</Toast>}
      <OrganizationDetailsCard
        busy={actions.action !== undefined}
        loadError={accessError}
        memberRole={memberRole}
        name={actions.name}
        onName={actions.setName}
        onSave={actions.save}
        organization={organization}
        saving={actions.action === "save"}
      />
      <OrganizationPaidFeatures
        canManage={canManageOrganization(memberRole)}
        key={organization.id}
        onAccessChanged={onAccessChanged}
      />
      <div className="stack">
        <LeaveOrganizationCard
          action={actions.action}
          canLeave={canLeave}
          hasAnotherOrganization={hasAnotherOrganization}
          memberRole={memberRole}
          onLeave={actions.leave}
        />
        {canDelete && (
          <DeleteOrganizationCard
            action={actions.action}
            onDelete={actions.remove}
            organizationName={organization.name}
          />
        )}
      </div>
    </>
  );
}

function useOrganizationGeneralActions(
  organization: WorkspaceOrganization,
  canLeave: boolean,
  onWorkspaceChanged: () => Promise<void>,
  onDeleted: () => Promise<void>,
) {
  // Follows the saved name until the person edits it.
  const [draft, setDraft] = useState<string>();
  const name = draft ?? organization.name;
  const [action, setAction] = useState<OrganizationGeneralAction>();
  const { error, notice, run } = useAction(
    "Could not update your organization.",
  );
  async function perform(
    next: OrganizationGeneralAction,
    work: () => Promise<void>,
    success?: string,
  ) {
    setAction(next);
    const done = await run(work, success);
    setAction(undefined);
    return done;
  }
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const nextName = name.trim();
    if (!nextName || nextName === organization.name) return;
    const saved = await perform(
      "save",
      async () => {
        const { error } = await balebase().auth.organization.update({
          data: { name: nextName },
          organizationId: organization.id,
        });
        throwIfRefused(error, "Could not update your organization.");
        await onWorkspaceChanged();
      },
      "Organization name updated.",
    );
    if (saved) setDraft(undefined);
  };
  const leave = async () => {
    if (!canLeave) return;
    if (!(await confirmLeave(organization.name))) return;
    await perform("leave", async () => {
      if (!(await canLeaveWorkspace())) return;
      const { error } = await balebase().auth.organization.leave({
        organizationId: organization.id,
      });
      throwIfRefused(error, "Could not leave this organization.");
      await onWorkspaceChanged();
    });
  };
  const remove = async () => {
    if (!(await confirmOrganizationDeletion(organization.name))) return;
    await perform("delete", async () => {
      if (!(await canLeaveWorkspace())) return;
      await balebase().api.organizationSettings.deleteCurrent();
      await onDeleted();
    });
  };
  return {
    action,
    error,
    leave,
    name,
    notice,
    remove,
    save,
    setName: setDraft,
  };
}

function OrganizationDetailsCard({
  busy,
  loadError,
  memberRole,
  name,
  onName,
  onSave,
  organization,
  saving,
}: {
  busy: boolean;
  loadError: string | undefined;
  memberRole: string | undefined;
  name: string;
  onName: (name: string) => void;
  onSave: (event: FormEvent) => Promise<void>;
  organization: WorkspaceOrganization;
  saving: boolean;
}) {
  const canManage = canManageOrganization(memberRole);
  return (
    <Card
      description={
        memberRole
          ? `Active workspace · your role is ${formatRoles(memberRole)}.`
          : loadError
            ? "Your organization role could not be loaded."
            : "Loading your organization role…"
      }
      footer={
        canManage && (
          <Button
            busy={saving}
            disabled={busy || !name.trim() || name.trim() === organization.name}
            type="submit"
            variant="primary"
          >
            {saving ? "Saving…" : "Save changes"}
          </Button>
        )
      }
      onSubmit={(event) => void onSave(event)}
      title="Organization details"
    >
      <Field label="Organization name">
        <input
          autoComplete="organization"
          className="input"
          disabled={busy || !canManage}
          maxLength={100}
          name="organization"
          onChange={(event) => onName(event.target.value)}
          required
          type="text"
          value={name}
        />
      </Field>
    </Card>
  );
}

function LeaveOrganizationCard({
  action,
  canLeave,
  hasAnotherOrganization,
  memberRole,
  onLeave,
}: {
  action: OrganizationGeneralAction | undefined;
  canLeave: boolean;
  hasAnotherOrganization: boolean;
  memberRole: string | undefined;
  onLeave: () => Promise<void>;
}) {
  const restriction = !memberRole
    ? "Loading membership controls…"
    : !hasAnotherOrganization
      ? "Join another organization before leaving this one."
      : !canLeave
        ? "Assign another owner before leaving this organization."
        : "Your account and your other organizations will remain available.";
  return (
    <Card
      actions={
        <Button
          busy={action === "leave"}
          disabled={action !== undefined || !canLeave}
          icon="signOut"
          onClick={() => void onLeave()}
          variant="danger"
        >
          {action === "leave" ? "Leaving…" : "Leave organization"}
        </Button>
      }
      className="organizationActionCard"
      description={restriction}
      title="Leave organization"
    />
  );
}

function DeleteOrganizationCard({
  action,
  onDelete,
  organizationName,
}: {
  action: OrganizationGeneralAction | undefined;
  onDelete: () => Promise<void>;
  organizationName: string;
}) {
  return (
    <Card
      actions={
        <Button
          busy={action === "delete"}
          disabled={action !== undefined}
          icon="trash"
          onClick={() => void onDelete()}
          variant="danger"
        >
          {action === "delete" ? "Deleting…" : "Delete organization"}
        </Button>
      }
      className="cardDanger organizationActionCard"
      description={`${organizationName} and all of its workspace data will become unavailable immediately. Permanent deletion occurs after 30 days.`}
      title="Delete organization"
    />
  );
}

function SettingsAccessDenied({
  onNavigate,
}: {
  onNavigate: (pathname: string) => void;
}) {
  return (
    <EmptyState
      actions={
        <Button icon="arrowLeft" onClick={() => onNavigate("/organization")}>
          Return to general settings
        </Button>
      }
      icon="lock"
      title="Organization manager access is required."
    />
  );
}

function confirmLeave(name: string) {
  return confirmDialog({
    confirmLabel: "Leave organization",
    message: "You’ll lose access to its files and workspace data.",
    title: `Leave ${name}?`,
    tone: "danger",
  });
}

function confirmOrganizationDeletion(name: string) {
  return confirmDialog({
    confirmLabel: "Delete organization",
    message:
      "All of its data will be scheduled for permanent deletion in 30 days.",
    title: `Delete ${name}?`,
    tone: "danger",
    typeToConfirm: name,
  });
}
