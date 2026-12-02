import {
  Badge,
  Banner,
  Button,
  EmptyState,
  LoadingState,
  Page,
  PageBody,
  PageHeader,
  PageSection,
  useSectionTabs,
} from "@balebase/ui/react";
import type { AdminUserOrganization } from "@balebase/validators/adminUsers";
import { useCallback } from "react";
import { balebase } from "../balebase";
import { formatRoles } from "../organizations/organizationState";
import { AppLink } from "../shared/AppLink";
import { countLabel, formatDate } from "../shared/labels";
import { useLoad } from "../shared/useLoad";
import {
  adminOrganizationPath,
  adminUserPath,
} from "../workspace/workspacePaths";
import { AdminUserHistory } from "./AdminUserHistory";

/** One person for root admins: the organizations they belong to, and their platform history. */
export function AdminUserDetails({
  onNavigate,
  userId,
}: {
  onNavigate: (pathname: string) => void;
  userId: string;
}) {
  const { data, error } = useLoad(
    useCallback(
      () => balebase().api.adminUsers.organizations(userId),
      [userId],
    ),
    "Could not load the user's organizations.",
  );
  const sections = useSectionTabs([
    { id: "organizations", label: "Organizations" },
    { id: "history", label: "History" },
  ]);
  const user = data?.user;
  return (
    <Page>
      <PageHeader
        back={
          <Button
            icon="arrowLeft"
            onClick={() => onNavigate(adminUserPath())}
            size="sm"
            variant="ghost"
          >
            Users
          </Button>
        }
        description={user?.name ? user.email : undefined}
        eyebrow="Root Admin"
        tabs={sections.tabs}
        tabsKind="panels"
        tabsLabel="User sections"
        title={user ? user.name || user.email : "User details"}
      />
      <PageBody>
        {sections.panel(
          "organizations",
          <UserOrganizations
            error={error}
            onNavigate={onNavigate}
            organizations={data?.organizations}
          />,
        )}
        {sections.panel("history", <AdminUserHistory userId={userId} />)}
      </PageBody>
    </Page>
  );
}

function UserOrganizations({
  error,
  onNavigate,
  organizations,
}: {
  error: string | undefined;
  onNavigate: (pathname: string) => void;
  organizations: AdminUserOrganization[] | undefined;
}) {
  return (
    <PageSection
      actions={
        organizations && (
          <span className="sectionCount">
            {countLabel(organizations.length, "organization", "organizations")}
          </span>
        )
      }
      description="Organizations this person belongs to. Organizations marked for deletion are not listed."
      title="Active organizations"
    >
      {error && <Banner tone="danger">{error}</Banner>}
      {organizations?.length ? (
        <div className="tableWrap tableStack">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Organization</th>
                <th scope="col">Role</th>
                <th className="adminNumeric" scope="col">
                  Members
                </th>
                <th scope="col">Joined</th>
              </tr>
            </thead>
            <tbody>
              {organizations.map((organization) => (
                <OrganizationRow
                  key={organization.id}
                  onNavigate={onNavigate}
                  organization={organization}
                />
              ))}
            </tbody>
          </table>
        </div>
      ) : organizations ? (
        <EmptyState compact icon="organization" title="No active organizations">
          This person does not belong to any organization that is not marked for
          deletion.
        </EmptyState>
      ) : (
        !error && <LoadingState label="Loading organizations…" />
      )}
    </PageSection>
  );
}

function OrganizationRow({
  onNavigate,
  organization,
}: {
  onNavigate: (pathname: string) => void;
  organization: AdminUserOrganization;
}) {
  return (
    <tr>
      <td data-label="Organization">
        <div className="adminIdentityText adminOrganization">
          <span className="cluster">
            <AppLink
              className="adminOrganizationName adminLink"
              href={adminOrganizationPath(organization.id)}
              onNavigate={onNavigate}
            >
              {organization.name}
            </AppLink>
            {organization.isDefault && <Badge tone="info">Default</Badge>}
          </span>
          <span className="adminSlug mono">{organization.slug}</span>
        </div>
      </td>
      <td data-label="Role">{formatRoles(organization.role)}</td>
      <td className="adminNumeric tabular" data-label="Members">
        {organization.memberCount}
      </td>
      <td className="adminDate tabular" data-label="Joined">
        {formatDate(organization.joinedAt)}
      </td>
    </tr>
  );
}
