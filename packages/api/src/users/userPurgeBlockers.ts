import type { JobItemDetails } from "@balebase/validators/jobItems";
import { deletedOrganizationRetentionDays } from "../organizations/organizationPurge";

type Blocker = Pick<JobItemDetails, "context" | "reason">;

/**
 * Every column that keeps a user row with `ON DELETE RESTRICT`, and how to
 * read the organization each of its rows belongs to. `userPurgeBlockers.test.ts`
 * checks this list against the migrated schema, so a new restrictive
 * reference cannot be left out.
 */
export const userRetainingColumns = [
  { table: "activity_events", column: "actor_user_id" },
  { table: "equipment", column: "activity_actor_id" },
  { table: "finance_transaction_annotations", column: "created_by" },
  { table: "finance_transaction_annotations", column: "updated_by" },
  {
    table: "form_issue_images",
    column: "uploaded_by",
    organization:
      "(SELECT issue.organization_id FROM issues AS issue WHERE issue.id = form_issue_images.issue_id)",
  },
  { table: "form_template_families", column: "created_by" },
  {
    table: "form_template_versions",
    column: "created_by",
    organization:
      "(SELECT family.organization_id FROM form_template_families AS family WHERE family.id = form_template_versions.template_id)",
  },
  { table: "forms", column: "activity_actor_id" },
  { table: "forms", column: "started_by" },
  {
    table: "invitation",
    column: "activity_actor_id",
    organization: '"organizationId"',
  },
  { table: "issues", column: "activity_actor_id" },
  { table: "issues", column: "created_by" },
  { table: "legacy_form_templates", column: "created_by" },
  {
    table: "member",
    column: "activity_actor_id",
    organization: '"organizationId"',
  },
  { table: "organization", column: "activity_actor_id", organization: "id" },
  { table: "plaid_items", column: "created_by" },
] as const satisfies {
  column: string;
  organization?: string;
  table: string;
}[];

// One statement: D1 refuses a compound SELECT of more than five terms. Each
// column's rows are grouped by organization; binds the user's ID as ?1.
const retainedRecordsSql = `SELECT json_array(${userRetainingColumns
  .map(
    (reference) => `json((SELECT json_group_array(json_object(
      'organizationId', held.organization_id, 'count', held.count,
      'organizationDeletedAt', (SELECT "deletedAt" FROM organization
                                WHERE organization.id = held.organization_id)))
    FROM (SELECT ${"organization" in reference ? reference.organization : "organization_id"} AS organization_id,
                 count(*) AS count
          FROM ${reference.table} WHERE ${reference.column} = ?1
          GROUP BY 1) AS held))`,
  )
  .join(",\n")}) AS records`;

interface HeldRecords {
  count: number;
  organizationDeletedAt: string | null;
  organizationId: string | null;
}

/**
 * The retained rows that keep a user, by column and organization, or null
 * when there are none. A deleted organization's rows go with it when it is
 * purged, from `organizationPurgeDueAt`.
 */
export async function retainedUserRecords(
  database: D1Database,
  userId: string,
): Promise<Blocker | null> {
  const row = await database
    .prepare(retainedRecordsSql)
    .bind(userId)
    .first<{ records: string }>();
  const held = JSON.parse(row?.records ?? "[]") as HeldRecords[][];
  const records = userRetainingColumns.flatMap(({ column, table }, index) =>
    (held[index] ?? []).map((group) => ({
      table,
      column,
      count: group.count,
      organizationId: group.organizationId,
      organizationDeletedAt: group.organizationDeletedAt,
      organizationPurgeDueAt: purgeDueAt(group.organizationDeletedAt),
    })),
  );
  return records.length
    ? { context: { records }, reason: "retainedRecords" }
    : null;
}

// When the organization purge removes a deleted organization's rows; null
// when the organization is active or its deletion time does not parse.
function purgeDueAt(deletedAt: string | null) {
  const deleted = deletedAt === null ? Number.NaN : Date.parse(deletedAt);
  return Number.isFinite(deleted)
    ? new Date(
        deleted + deletedOrganizationRetentionDays * 86400000,
      ).toISOString()
    : null;
}

/**
 * Why the purge's eligibility check keeps a requested account, in the order
 * that check reads: null when nothing it checks keeps the account.
 */
export async function userPurgeBlocker(
  database: D1Database,
  userId: string,
  cutoff: string,
): Promise<Blocker | null> {
  const row = await database
    .prepare(
      `SELECT request.requested_at AS requestedAt,
              julianday(request.requested_at) <= julianday(?) AS due,
              (user.id LIKE 'system:%' OR instr(',' ||
                replace(COALESCE(user.role, ''), ' ', '') || ',', ',admin,') > 0)
                AS protected,
              user.role,
              (SELECT json_group_array(json_object('id', organization.id, 'role', member.role))
               FROM member JOIN organization ON organization.id = member.organizationId
               WHERE member.userId = user.id AND organization.deletedAt IS NULL)
                AS organizations,
              (SELECT count(*) FROM contracts
               WHERE created_by = user.id OR sent_by = user.id) AS contracts,
              (SELECT count(*) FROM contract_events
               WHERE actor_user_id = user.id) AS contractEvents
       FROM user
       LEFT JOIN user_deletion_requests AS request ON request.user_id = user.id
       WHERE user.id = ?`,
    )
    .bind(cutoff, userId)
    .first<{
      contractEvents: number;
      contracts: number;
      due: number | null;
      organizations: string;
      protected: number;
      requestedAt: string | null;
      role: string | null;
    }>();
  if (!row) return { reason: "alreadyRemoved" };
  if (row.requestedAt === null) return { reason: "deletionCanceled" };
  if (!row.due)
    return {
      context: { requestedAt: row.requestedAt },
      reason: "noLongerEligible",
    };
  if (row.protected)
    return { context: { role: row.role }, reason: "protectedAccount" };
  const organizations = JSON.parse(row.organizations) as unknown[];
  if (organizations.length)
    return { context: { organizations }, reason: "activeOrganizationMember" };
  if (row.contracts || row.contractEvents)
    return {
      context: { contractEvents: row.contractEvents, contracts: row.contracts },
      reason: "contractAttribution",
    };
  return null;
}
