import { type PlaidRequest, plaidRequest } from "../finance/plaid";
import { disconnectOrganizationItems } from "../finance/plaidItemRemoval";
import { explainItem, type MaintenanceRun } from "../jobs/jobItems";
import { MaintenanceFailure } from "../jobs/maintenanceFailure";
import {
  maintenanceActor,
  type SystemActor,
  systemActivityRowsStatement,
} from "../shared/systemActivity";
import type { Bindings } from "../types";

const purgeBatchSize = 25;

/** Days a deleted organization stays restorable before the purge removes it. */
export const deletedOrganizationRetentionDays = 30;
const retentionMilliseconds = deletedOrganizationRetentionDays * 86400000;

/** A deleted organization past its 30-day restoration window. */
const purgeable = `organization.id = ? AND organization.deletedAt IS NOT NULL
  AND julianday(organization.deletedAt) <= julianday(?)`;

/**
 * An organization with no bank left at Plaid. Deleting a connection deletes
 * the only token that can remove its Item, which Plaid would bill forever.
 */
const banksRemoved = `NOT EXISTS (SELECT 1 FROM plaid_items
  WHERE plaid_items.organization_id = organization.id
    AND plaid_items.status <> 'disconnected')`;

/**
 * Each organization's banks are disconnected at Plaid first; one that Plaid
 * refuses to remove fails the organization, which a later run tries again.
 * Each organization's cascades, durable file cleanup, and purge record commit
 * together. The record (`organization.purged`, platform activity that root
 * admins read) outlives the organization's own activity: it keeps who asked
 * for the deletion and how, from the organization's latest deletion event,
 * but not the organization's name.
 */
export async function purgeDeletedOrganizations(
  environment: Bindings,
  run: MaintenanceRun,
  now = new Date(),
  requestPlaid: PlaidRequest = plaidRequest,
) {
  const actor = maintenanceActor("purgeDeletedOrganizations", run.id);
  const cutoff = new Date(now.getTime() - retentionMilliseconds).toISOString();
  const { results } = await environment.DB.prepare(
    `SELECT id FROM organization
     WHERE deletedAt IS NOT NULL AND julianday(deletedAt) <= julianday(?)
     ORDER BY purgeAttemptedAt IS NOT NULL, purgeAttemptedAt, julianday(deletedAt), id
     LIMIT ?`,
  )
    .bind(cutoff, purgeBatchSize)
    .all<{ id: string }>();
  const output = { purged: 0, skipped: 0, failed: 0 };
  let firstFailure: unknown;
  for (const { id } of results) {
    try {
      await environment.DB.prepare(
        "UPDATE organization SET purgeAttemptedAt = ? WHERE id = ?",
      )
        .bind(now.toISOString(), id)
        .run();
      await disconnectOrganizationItems(environment, requestPlaid, actor, id, {
        bindings: [id, cutoff],
        sql: `EXISTS (SELECT 1 FROM organization WHERE ${purgeable})`,
      });
      // Recheck eligibility atomically with this organization's cascades. A
      // restore committed first wins, and no R2 writes precede this decision.
      const [, result] = await environment.DB.batch<{ id: string }>([
        purgeRecord(environment.DB, actor, now, id, cutoff),
        environment.DB.prepare(
          `DELETE FROM organization WHERE ${purgeable} AND ${banksRemoved} RETURNING id`,
        ).bind(id, cutoff),
      ]);
      if (result?.results.length) {
        output.purged++;
        console.log({ event: "organization_purged", organizationId: id });
      } else {
        output.skipped++;
        const { context, reason } = await explainItem(
          () => skippedOrganization(environment.DB, id, cutoff),
          { reason: "noLongerEligible" as const },
        );
        run.report.skipped({ id, type: "organization" }, reason, context);
      }
    } catch (cause) {
      output.failed++;
      firstFailure ??= cause;
      run.report.threw({ id, type: "organization" }, cause);
      console.error(
        { event: "organization_purge_failed", organizationId: id },
        cause,
      );
    }
  }
  if (output.failed) throw new MaintenanceFailure(output, firstFailure);
  return output;
}

/** What `purgeDeletedOrganizations` would purge now; it changes nothing. */
export async function previewDeletedOrganizationPurge(
  environment: Pick<Bindings, "DB">,
  now = new Date(),
) {
  const cutoff = new Date(now.getTime() - retentionMilliseconds).toISOString();
  const row = await environment.DB.prepare(
    `SELECT count(*) AS eligible FROM organization
     WHERE deletedAt IS NOT NULL AND julianday(deletedAt) <= julianday(?)`,
  )
    .bind(cutoff)
    .first<{ eligible: number }>();
  const eligible = row?.eligible ?? 0;
  return { eligible, wouldPurge: Math.min(eligible, purgeBatchSize) };
}

// Why the purge's recheck kept an organization it selected: it changed after
// it was selected, or one of its banks is still being disconnected.
async function skippedOrganization(
  database: D1Database,
  id: string,
  cutoff: string,
): Promise<{
  context?: { deletedAt: string };
  reason:
    | "alreadyRemoved"
    | "claimedElsewhere"
    | "noLongerEligible"
    | "restored";
}> {
  const current = await database
    .prepare(`SELECT "deletedAt" AS deletedAt FROM organization WHERE id = ?`)
    .bind(id)
    .first<{ deletedAt: string | null }>();
  if (!current) return { reason: "alreadyRemoved" };
  if (!current.deletedAt) return { reason: "restored" };
  // Still due, so a bank that something else was disconnecting kept it.
  const due = await database
    .prepare(`SELECT id FROM organization WHERE ${purgeable}`)
    .bind(id, cutoff)
    .first();
  if (due) return { reason: "claimedElsewhere" };
  return {
    context: { deletedAt: current.deletedAt },
    reason: "noLongerEligible",
  };
}

function purgeRecord(
  database: D1Database,
  actor: SystemActor,
  now: Date,
  organizationId: string,
  cutoff: string,
) {
  const fromDeletion = (value: string) => `(SELECT ${value}
    FROM activity_events AS event
    WHERE event.organization_id = organization.id
      AND event.action = 'organization.deletion_requested'
    ORDER BY event.id DESC LIMIT 1)`;
  return systemActivityRowsStatement(database, actor, now.toISOString(), {
    bindings: [organizationId, cutoff],
    sql: `SELECT NULL AS organization_id, 'organization' AS root_type,
                 organization.id AS root_id, organization.id AS root_label,
                 'organization' AS subject_type, organization.id AS subject_id,
                 'organization.purged' AS action,
                 json_object(
                   'deletedAt', organization.deletedAt,
                   'deletedBy', organization.deletedByUserId,
                   'deletedByName', ${fromDeletion("event.actor_name")},
                   'deletedByEmail', ${fromDeletion("event.actor_email")},
                   'via', ${fromDeletion("json_extract(event.details, '$.via')")}
                 ) AS details
          FROM organization WHERE ${purgeable} AND ${banksRemoved}`,
  });
}
