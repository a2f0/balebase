import type { ActivityActor } from "../shared/activity";
import { trackedPut } from "../shared/storage";
import type { SystemActor } from "../shared/systemActivity";
import type { Bindings } from "../types";
import { jsonBoolean, screeningActivityStatement } from "./requirementActivity";
import { buildScreeningConsentPdf } from "./screeningConsentPdf";
import type { ScreeningDisclosures } from "./screeningDisclosures";
import type { ScreeningSubmission } from "./screeningSubmission";

export interface ScreeningSubject {
  /** The wording the person's form showed, which their signature records. */
  disclosures: ScreeningDisclosures;
  email: string;
  organizationId: string;
  organizationName: string;
  packageSlug: string;
  /** The request the person's form answered; a newer request supersedes it. */
  requestedAt: string;
  requirementId: string;
  requirementTitle: string;
  userId: string;
  workCity: string | null;
  workState: string;
}

export type ScreeningSubmitResult =
  | { kind: "conflict"; message: string }
  | { kind: "rejected"; message: string }
  | { kind: "submitted"; reportStatus: string };

export interface SubmitClaim {
  checkr_attempt_consent_id: string | null;
  checkr_attempt_digest: string | null;
  checkr_candidate_id: string | null;
  checkr_report_requested_at: string | null;
  checkr_start_lease: string;
  checkr_start_nonce: string;
  checkr_start_nonce_at: string;
  checkr_start_package: string;
}

/**
 * Fences an attempt's writes to the claim that holds it: the nonce names the
 * attempt and its idempotency keys, and the lease names this claim, so a
 * request whose claim expired cannot overwrite or release a newer one.
 */
export interface AttemptFence {
  lease: string;
  nonce: string;
}

export interface StoredReport {
  id: string;
  result: string | null;
  status: string;
}

/** The scope an attempt's database writes are limited to. */
type AttemptScope = Pick<ScreeningSubject, "organizationId" | "requirementId">;

/** Another request moved the attempt on, or the person left the organization. */
export class AttemptChanged extends Error {
  constructor() {
    super("The screening attempt changed.");
  }
}

export function conflict(message: string): ScreeningSubmitResult {
  return { kind: "conflict", message };
}

/** Records one step of an attempt, if the attempt is still this one. */
export async function markAttempt(
  database: D1Database,
  scope: AttemptScope,
  fence: AttemptFence,
  step: {
    candidateId?: string;
    consentId?: string;
    digest?: string;
    /** Also require this person to still be the requirement's member. */
    memberUserId?: string;
    requestedAt?: string;
  },
) {
  const marked = await database
    .prepare(
      `UPDATE employee_requirements
       SET checkr_attempt_digest = COALESCE(?, checkr_attempt_digest),
           checkr_candidate_id = COALESCE(?, checkr_candidate_id),
           checkr_attempt_consent_id = COALESCE(?, checkr_attempt_consent_id),
           checkr_report_requested_at = COALESCE(?, checkr_report_requested_at),
           updated_at = ?
       WHERE id = ? AND organization_id = ? AND checkr_start_nonce = ?
         AND checkr_start_lease = ?
         AND (? = 0 OR EXISTS (SELECT 1 FROM organization
           WHERE organization.id = employee_requirements.organization_id
             AND paid_features_enabled = 1))
         AND (? IS NULL OR EXISTS (
           SELECT 1 FROM member
           WHERE member.id = employee_requirements.member_id
             AND member.organizationId = employee_requirements.organization_id
             AND member.userId = ?
         ))`,
    )
    .bind(
      step.digest ?? null,
      step.candidateId ?? null,
      step.consentId ?? null,
      step.requestedAt ?? null,
      new Date().toISOString(),
      scope.requirementId,
      scope.organizationId,
      fence.nonce,
      fence.lease,
      step.digest !== undefined || step.requestedAt !== undefined ? 1 : 0,
      step.memberUserId ?? null,
      step.memberUserId ?? null,
    )
    .run();
  return marked.meta.changes > 0;
}

// Holds the screening for one submission at a time, while the person is still
// a member and the request they answered is still current. An attempt keeps its
// nonce, package, and candidate until it succeeds or Checkr rejects it, so a
// retry after a lost response reuses its idempotency keys.
export async function claimSubmission(
  database: D1Database,
  subject: ScreeningSubject,
) {
  const now = new Date();
  return database
    .prepare(
      `UPDATE employee_requirements
       SET checkr_start_nonce = COALESCE(checkr_start_nonce, ?),
           checkr_start_nonce_at = COALESCE(checkr_start_nonce_at, ?),
           checkr_start_package = COALESCE(checkr_start_package, ?),
           checkr_start_lease = ?, checkr_starting_at = ?, updated_at = ?
       WHERE id = ? AND organization_id = ? AND kind = 'background_check'
         AND checkr_requested_at = ? AND checkr_report_id IS NULL
         AND status <> 'complete'
         AND (checkr_starting_at IS NULL OR checkr_starting_at < ?)
         AND EXISTS (SELECT 1 FROM organization
           WHERE organization.id = employee_requirements.organization_id
             AND paid_features_enabled = 1)
         AND EXISTS (
           SELECT 1 FROM member
           WHERE member.id = employee_requirements.member_id
             AND member.organizationId = employee_requirements.organization_id
             AND member.userId = ?
         )
       RETURNING checkr_attempt_consent_id, checkr_attempt_digest,
                 checkr_candidate_id, checkr_report_requested_at,
                 checkr_start_lease, checkr_start_nonce,
                 checkr_start_nonce_at, checkr_start_package`,
    )
    .bind(
      crypto.randomUUID(),
      now.toISOString(),
      subject.packageSlug,
      crypto.randomUUID(),
      now.toISOString(),
      now.toISOString(),
      subject.requirementId,
      subject.organizationId,
      subject.requestedAt,
      new Date(now.getTime() - 5 * 60_000).toISOString(),
      subject.userId,
    )
    .first<SubmitClaim>();
}

// Replaces an attempt whose candidate holds other details and never got a
// report, so corrected details go to a new candidate under new keys.
export async function restartAttempt(
  database: D1Database,
  scope: AttemptScope,
  fence: AttemptFence,
) {
  const next = crypto.randomUUID();
  const now = new Date().toISOString();
  const restarted = await database
    .prepare(
      `UPDATE employee_requirements
       SET checkr_start_nonce = ?, checkr_start_nonce_at = ?,
           checkr_candidate_id = NULL, checkr_attempt_consent_id = NULL,
           checkr_attempt_digest = NULL, checkr_report_requested_at = NULL,
           updated_at = ?
       WHERE id = ? AND organization_id = ? AND checkr_start_nonce = ?
         AND checkr_start_lease = ?`,
    )
    .bind(
      next,
      now,
      now,
      scope.requirementId,
      scope.organizationId,
      fence.nonce,
      fence.lease,
    )
    .run();
  if (!restarted.meta.changes) throw new AttemptChanged();
  return next;
}

/** Stores the signed authorization before anything is sent to Checkr. */
export async function recordConsent(
  env: Bindings,
  subject: ScreeningSubject,
  submission: ScreeningSubmission,
  signer: { ipAddress: string | null; userAgent: string | null },
) {
  const id = crypto.randomUUID();
  const signedAt = new Date().toISOString();
  const disclosures = subject.disclosures;
  const pdf = await buildScreeningConsentPdf(
    {
      consentId: id,
      copyRequested: submission.copyRequested,
      email: subject.email,
      ipAddress: signer.ipAddress,
      organizationName: subject.organizationName,
      requirementTitle: subject.requirementTitle,
      residenceState: submission.residenceState,
      signatureName: submission.signatureName,
      signedAt,
      stateNotices: submission.stateNotices,
      userAgent: signer.userAgent,
      workCity: subject.workCity,
      workState: subject.workState,
    },
    disclosures,
  );
  const key = `organizations/${subject.organizationId}/screening-consents/${subject.requirementId}/${id}.pdf`;
  await trackedPut(
    env,
    {
      cleanupId: `screening-consent-upload:${id}`,
      key,
      organizationId: subject.organizationId,
    },
    pdf,
    { httpMetadata: { contentType: "application/pdf" } },
  );
  await env.DB.prepare(
    `INSERT INTO employee_screening_consents
     (id, organization_id, requirement_id, user_id, signature_name,
      signed_at, ip_address, user_agent, disclosure_version, state_notices,
      copy_requested, document_key, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      subject.organizationId,
      subject.requirementId,
      subject.userId,
      submission.signatureName,
      signedAt,
      signer.ipAddress,
      signer.userAgent?.slice(0, 500) ?? null,
      disclosures.version,
      JSON.stringify(submission.stateNotices),
      submission.copyRequested ? 1 : 0,
      key,
      signedAt,
    )
    .run();
  return { id, pdf };
}

/**
 * Who stored a report: the person whose submission ordered (or, after a lost
 * response, found) it, or Checkr when a webhook or the hourly refresh adopted
 * a report for an attempt its person did not finish.
 */
type ReportStore =
  | { actor: ActivityActor; adopted: boolean }
  | { actor: SystemActor; adopted: true };

/**
 * Stores the attempt's report and records it in the same transaction:
 * `employee_requirement.screening_submitted` by the person, or
 * `employee_requirement.screening_report_adopted` by Checkr. The details name
 * the authorization and the report's status, never the person's details or
 * the report's contents. The write needs its event (`changes() > 0`).
 */
export async function storeReport(
  database: D1Database,
  scope: AttemptScope,
  fence: AttemptFence,
  candidateId: string,
  consentId: string | null,
  report: StoredReport,
  store: ReportStore,
): Promise<ScreeningSubmitResult> {
  const guard = {
    bindings: [fence.nonce, fence.lease],
    sql: "checkr_start_nonce = ? AND checkr_start_lease = ?",
  };
  const [, stored] = await database.batch([
    screeningActivityStatement(
      database,
      store.actor,
      {
        action:
          "type" in store.actor
            ? "employee_requirement.screening_report_adopted"
            : "employee_requirement.screening_submitted",
        details: {
          bindings: [consentId, report.status, store.adopted ? 1 : 0],
          sql: `'consentId', ?, 'reportStatus', ?,
            'adopted', ${jsonBoolean("? = 1")}`,
        },
        organizationId: scope.organizationId,
        requirementId: scope.requirementId,
      },
      guard,
    ),
    database
      .prepare(
        `UPDATE employee_requirements
         SET checkr_candidate_id = ?, checkr_report_id = ?,
             checkr_report_status = ?, checkr_result = ?, checkr_consent_id = ?,
             status = 'in_progress', checkr_starting_at = NULL,
             checkr_start_lease = NULL, checkr_start_nonce = NULL,
             checkr_start_nonce_at = NULL,
             checkr_attempt_consent_id = NULL, checkr_attempt_digest = NULL,
             checkr_report_requested_at = NULL,
             checkr_refresh_requested_at = ?,
             checkr_refresh_revision = checkr_refresh_revision + 1,
             updated_at = ?
         WHERE id = ? AND organization_id = ? AND ${guard.sql}
           AND changes() > 0`,
      )
      .bind(
        candidateId,
        report.id,
        report.status,
        report.result,
        consentId,
        // An adopted report may already be finished; the next refresh settles it.
        report.status === "pending" ? null : new Date().toISOString(),
        new Date().toISOString(),
        scope.requirementId,
        scope.organizationId,
        ...guard.bindings,
      ),
  ]);
  if (!stored?.meta.changes)
    return conflict("This background check changed. Refresh and try again.");
  return { kind: "submitted", reportStatus: report.status };
}

// Ends this attempt's hold on the screening. After a definitive rejection the
// attempt is cleared, including its candidate, so corrected details start a
// new candidate; otherwise a retry resumes it.
export async function releaseSubmission(
  database: D1Database,
  scope: AttemptScope,
  fence: AttemptFence,
  clear: boolean,
) {
  await database
    .prepare(
      `UPDATE employee_requirements
       SET checkr_starting_at = NULL, checkr_start_lease = NULL,
           checkr_start_nonce = CASE WHEN ?1 = 1 THEN NULL ELSE checkr_start_nonce END,
           checkr_start_nonce_at = CASE WHEN ?1 = 1 THEN NULL ELSE checkr_start_nonce_at END,
           checkr_start_package = CASE WHEN ?1 = 1 THEN NULL ELSE checkr_start_package END,
           checkr_candidate_id = CASE WHEN ?1 = 1 THEN NULL ELSE checkr_candidate_id END,
           checkr_attempt_consent_id = CASE WHEN ?1 = 1 THEN NULL ELSE checkr_attempt_consent_id END,
           checkr_attempt_digest = CASE WHEN ?1 = 1 THEN NULL ELSE checkr_attempt_digest END,
           checkr_report_requested_at = CASE WHEN ?1 = 1 THEN NULL ELSE checkr_report_requested_at END,
           updated_at = ?2
       WHERE id = ?3 AND organization_id = ?4 AND checkr_start_nonce = ?5
         AND checkr_start_lease = ?6`,
    )
    .bind(
      clear ? 1 : 0,
      new Date().toISOString(),
      scope.requirementId,
      scope.organizationId,
      fence.nonce,
      fence.lease,
    )
    .run();
}
