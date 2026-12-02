import type { JobItemReport } from "../jobs/jobItems";
import { findContractById, listRecipients } from "./contractRecords";
import {
  advanceContract,
  type ContractEnvironment,
  notifyRecipients,
  type Undelivered,
} from "./contractWorkflow";

const reminderBatchSize = 50;
const resumeBatchSize = 5;
const maxResumeAttempts = 5;
const resumeLeaseMs = 30 * 60 * 1000;

/**
 * The hourly contract upkeep. Reminders go first, so a stalled contract that
 * exhausts the Worker cannot hold them up. Both report each signer or
 * contract they selected and did not finish.
 */
export async function maintainContracts(
  environment: ContractEnvironment,
  report: JobItemReport,
  now = new Date(),
) {
  const reminded = await sendContractReminders(environment, report, now);
  await resumeStalledContracts(environment, report, now);
  return reminded;
}

/** Sent contracts with no signer left to email; binds the attempt limit. */
const stalledContracts = `FROM contracts AS contract
  JOIN organization ON organization.id = contract.organization_id
  WHERE contract.status = 'sent' AND organization.deletedAt IS NULL
    AND contract.resume_attempts < ?
    AND NOT EXISTS (
      SELECT 1 FROM contract_recipients
      WHERE contract_id = contract.id AND status IN ('sent', 'viewed')
    )`;

/** Signers whose reminder interval has passed; binds the current time. */
const dueReminders = `FROM contract_recipients AS recipient
  JOIN contracts AS contract ON contract.id = recipient.contract_id
  JOIN organization ON organization.id = contract.organization_id
  WHERE contract.status = 'sent' AND organization.deletedAt IS NULL
    AND contract.reminder_interval_days IS NOT NULL
    AND recipient.status IN ('sent', 'viewed')
    AND julianday(?) - julianday(
      COALESCE(recipient.last_reminded_at, recipient.notified_at)
    ) >= contract.reminder_interval_days`;

/**
 * What `maintainContracts` would do now; it changes nothing and sends no
 * email. `wouldRemind` counts signers due a reminder, `wouldResume` the
 * stalled contracts a run would try to advance.
 */
export async function previewContractMaintenance(
  environment: Pick<ContractEnvironment, "DB">,
  now = new Date(),
) {
  const [due, stalled] = await environment.DB.batch<{ count: number }>([
    environment.DB.prepare(
      `SELECT count(*) AS count FROM (SELECT recipient.id ${dueReminders} LIMIT ?)`,
    ).bind(now.toISOString(), reminderBatchSize),
    environment.DB.prepare(
      `SELECT count(*) AS count FROM (SELECT contract.id ${stalledContracts} LIMIT ?)`,
    ).bind(maxResumeAttempts, resumeBatchSize),
  ]);
  return {
    wouldRemind: due?.results[0]?.count ?? 0,
    wouldResume: stalled?.results[0]?.count ?? 0,
  };
}

/**
 * Finishes what a signature started when it could not: emails the next
 * sequential signers, or completes a contract everyone has signed. Each
 * attempt is claimed before it is made, so a document that exhausts the
 * Worker moves to the back of the queue and is abandoned after a few tries;
 * a failed attempt is reported with its number, and so is each next signer
 * it could not email.
 */
export async function resumeStalledContracts(
  environment: ContractEnvironment,
  report: JobItemReport,
  now = new Date(),
) {
  const database = environment.DB;
  const stalled = await database
    .prepare(
      `SELECT contract.id ${stalledContracts}
       ORDER BY contract.resume_attempted_at IS NOT NULL,
                contract.resume_attempted_at ASC
       LIMIT ?`,
    )
    .bind(maxResumeAttempts, resumeBatchSize)
    .all<{ id: string }>();
  const leaseExpired = new Date(now.getTime() - resumeLeaseMs).toISOString();
  let resumed = 0;
  for (const { id } of stalled.results) {
    const subject = { id, type: "contract" } as const;
    const claim = await database
      .prepare(
        `UPDATE contracts
         SET resume_attempts = resume_attempts + 1, resume_attempted_at = ?
         WHERE id = ? AND status = 'sent'
           AND (resume_attempted_at IS NULL OR resume_attempted_at < ?)
         RETURNING resume_attempts`,
      )
      .bind(now.toISOString(), id, leaseExpired)
      .first<{ resume_attempts: number }>();
    if (!claim) {
      report.skipped(subject, "claimedElsewhere");
      continue;
    }
    try {
      const { undelivered } = await advanceContract(environment, id);
      reportUndelivered(report, id, undelivered);
      resumed += 1;
    } catch (cause) {
      console.error("A stalled contract could not be resumed.", cause);
      report.threw(subject, cause, {
        attempt: claim.resume_attempts,
        maxAttempts: maxResumeAttempts,
      });
    }
  }
  return resumed;
}

/**
 * Reminds signers whose contract's reminder interval has passed since they
 * were last emailed. Each recipient is claimed before sending, so overlapping
 * runs cannot remind anyone twice. Reports each signer it did not remind.
 */
export async function sendContractReminders(
  environment: ContractEnvironment,
  report: JobItemReport,
  now = new Date(),
) {
  const database = environment.DB;
  const due = await database
    .prepare(
      `SELECT recipient.id, recipient.contract_id,
              COALESCE(recipient.last_reminded_at, recipient.notified_at)
                AS last_emailed_at
       ${dueReminders}
       ORDER BY last_emailed_at ASC
       LIMIT ?`,
    )
    .bind(now.toISOString(), reminderBatchSize)
    .all<{ contract_id: string; id: string; last_emailed_at: string }>();
  const claimed = new Map<string, Set<string>>();
  for (const recipient of due.results) {
    const claim = await database
      .prepare(
        `UPDATE contract_recipients SET last_reminded_at = ?
         WHERE id = ?
           AND COALESCE(last_reminded_at, notified_at) = ?`,
      )
      .bind(now.toISOString(), recipient.id, recipient.last_emailed_at)
      .run();
    if (!claim.meta.changes) {
      report.skipped(
        { id: recipient.id, type: "contract_recipient" },
        "claimedElsewhere",
      );
      continue;
    }
    const ids = claimed.get(recipient.contract_id) ?? new Set<string>();
    ids.add(recipient.id);
    claimed.set(recipient.contract_id, ids);
  }
  let reminded = 0;
  for (const [contractId, ids] of claimed) {
    const contract = await findContractById(database, contractId);
    if (contract?.status !== "sent") {
      reportUndelivered(
        report,
        contractId,
        [...ids].map((recipientId) => ({
          reason: "noLongerEligible",
          recipientId,
        })),
      );
      continue;
    }
    const recipients = (await listRecipients(database, contractId)).filter(
      ({ id }) => ids.has(id),
    );
    const { delivered, undelivered } = await notifyRecipients(
      environment,
      contract,
      recipients,
      true,
      now,
    );
    reminded += delivered;
    reportUndelivered(report, contractId, undelivered);
  }
  return reminded;
}

// A failed send failed its signer; a signer who no longer awaits an email was
// skipped.
function reportUndelivered(
  report: JobItemReport,
  contractId: string,
  undelivered: readonly Undelivered[],
) {
  for (const { reason, recipientId } of undelivered) {
    const subject = { id: recipientId, type: "contract_recipient" } as const;
    if (reason === "deliveryFailed")
      report.failed(subject, reason, { contractId });
    else report.skipped(subject, reason, { contractId });
  }
}
