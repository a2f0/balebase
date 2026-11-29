import { stillHasCapability } from "../organizations/organizationGroups";
import { paidFeaturesEnabled } from "../organizations/paidFeatureAccess";
import { type ActivityActor, activityBatch } from "../shared/activity";
import type { SystemActor } from "../shared/systemActivity";
import type { Bindings } from "../types";
import {
  CheckrRequestError,
  createCheckrCandidate,
  createCheckrReport,
  getCheckrCandidate,
  getCheckrReport,
  uploadCheckrConsent,
} from "./checkr";
import {
  AttemptChanged,
  type AttemptFence,
  claimSubmission,
  conflict,
  markAttempt,
  recordConsent,
  releaseSubmission,
  restartAttempt,
  type ScreeningSubject,
  type ScreeningSubmitResult,
  type StoredReport,
  type SubmitClaim,
  storeReport,
} from "./checkrAttemptStore";
import {
  jsonBoolean,
  requirementActivityStatement,
} from "./requirementActivity";
import type { ScreeningSubmission } from "./screeningSubmission";

// A canceled report frees the screening to be requested again.
export function isClosedReportStatus(status: string | null) {
  return status === "canceled" || status === "partially_canceled";
}

/**
 * Asks the person to complete a background check at a work location. The
 * request names who made it, who must still have Background checks access; a
 * re-request after a canceled report keeps the superseded report's ID in that
 * history.
 */
export async function requestCheckrScreening(
  database: D1Database,
  organizationId: string,
  requirementId: string,
  state: string,
  city: string | null,
  actor: ActivityActor,
) {
  const now = new Date().toISOString();
  const manages = stillHasCapability(
    organizationId,
    actor.userId,
    "background_checks",
  );
  const guard = {
    bindings: [requirementId, organizationId, ...manages.bindings],
    sql: `id = ? AND organization_id = ? AND kind = 'background_check'
         AND checkr_starting_at IS NULL AND checkr_start_nonce IS NULL
         AND (checkr_report_id IS NULL OR
              checkr_report_status IN ('canceled', 'partially_canceled'))
         AND EXISTS (SELECT 1 FROM organization
           WHERE organization.id = employee_requirements.organization_id
             AND paid_features_enabled = 1)
         AND ${manages.sql}`,
  };
  const [, updated] = await activityBatch(database, actor.apiKey, [
    requirementActivityStatement(
      database,
      {
        action: "employee_requirement.screening_requested",
        actorId: actor.userId,
        details: {
          bindings: [state, city],
          sql: `'workState', ?, 'workCity', ?,
            'rerequest', ${jsonBoolean("checkr_requested_at IS NOT NULL")},
            'previousReportId', checkr_report_id,
            'previousReportStatus', checkr_report_status`,
        },
        organizationId,
        requirementId,
      },
      guard,
    ),
    database
      .prepare(
        `UPDATE employee_requirements
         SET checkr_work_state = ?, checkr_work_city = ?,
             checkr_requested_at = ?, checkr_report_id = NULL,
             checkr_report_status = NULL, checkr_result = NULL,
             checkr_consent_id = NULL, checkr_candidate_id = NULL,
             checkr_start_package = NULL, checkr_refresh_requested_at = NULL,
             status = 'pending', completed_at = NULL,
             checkr_refresh_revision = checkr_refresh_revision + 1,
             updated_at = ?
         WHERE ${guard.sql}`,
      )
      .bind(state, city, now, now, ...guard.bindings),
  ]);
  return (updated?.meta.changes ?? 0) > 0;
}

/** How long a report request may take to reach Checkr after its response is lost. */
export const reportSettleMs = 10 * 60_000;

/**
 * Orders the person's report: records their signed authorization, creates the
 * Checkr candidate with their details, attaches the authorization, and creates
 * the report. Each Checkr call carries an idempotency key from this attempt, so
 * a retry after a lost response replays it. A retry first asks Checkr about
 * the attempt's candidate: it adopts a report the candidate already has, with
 * the authorization that ordered it; continues with the candidate when the
 * person sent the same details; and otherwise starts a new candidate once no
 * report request can still be on its way. When Checkr rejects the details, the
 * attempt is cleared so the person can correct them and submit again.
 */
export async function submitCheckrScreening(
  env: Bindings,
  subject: ScreeningSubject,
  submission: ScreeningSubmission,
  signer: { ipAddress: string | null; userAgent: string | null },
): Promise<ScreeningSubmitResult> {
  const claim = await claimSubmission(env.DB, subject);
  if (!claim) {
    return conflict(
      "This background check is changing. Refresh and try again.",
    );
  }
  const fence = {
    lease: claim.checkr_start_lease,
    nonce: claim.checkr_start_nonce,
  };
  try {
    const digest = await attemptDigest(env, subject, submission);
    const plan = await planAttempt(env, subject, claim, fence, digest);
    if (plan.kind === "adopt") {
      return await storeReport(
        env.DB,
        subject,
        fence,
        plan.candidateId,
        claim.checkr_attempt_consent_id,
        plan.report,
        { actor: { userId: subject.userId }, adopted: true },
      );
    }
    if (plan.kind === "wait") {
      await releaseSubmission(env.DB, subject, fence, false);
      return conflict(
        "Your earlier submission may still be reaching Checkr. Wait a few minutes, then submit again.",
      );
    }
    fence.nonce = plan.nonce;
    // The report was already requested with this attempt's authorization;
    // ask again under the same key rather than attaching a newer one.
    if (plan.kind === "replay") {
      const report = await requestReport(
        env,
        subject,
        claim,
        plan.candidateId,
        fence,
      );
      return await storeReport(
        env.DB,
        subject,
        fence,
        plan.candidateId,
        claim.checkr_attempt_consent_id,
        report,
        { actor: { userId: subject.userId }, adopted: false },
      );
    }
    const consent = await recordConsent(env, subject, submission, signer);
    const candidateId =
      plan.candidateId ??
      (await createCandidate(env, subject, submission, fence, digest));
    if (!candidateId) {
      return conflict("This background check changed. Refresh and try again.");
    }
    await uploadConsent(env, subject, candidateId, consent, fence);
    const report = await requestReport(env, subject, claim, candidateId, fence);
    return await storeReport(
      env.DB,
      subject,
      fence,
      candidateId,
      consent.id,
      report,
      { actor: { userId: subject.userId }, adopted: false },
    );
  } catch (cause) {
    const rejected = cause instanceof RejectedDetails;
    await releaseSubmission(env.DB, subject, fence, rejected);
    if (cause instanceof AttemptChanged) {
      return conflict("This background check changed. Refresh and try again.");
    }
    if (rejected) {
      return {
        kind: "rejected",
        message: `Checkr couldn't accept these details: ${cause.detail}`,
      };
    }
    throw cause;
  }
}

/**
 * Checkr refused the person's details when creating the candidate or report.
 * Only this clears an attempt: an outage, a lookup failure, or a credentials
 * problem keeps it, so its keys still prevent a second report.
 */
class RejectedDetails extends Error {
  constructor(readonly detail: string) {
    super(detail);
  }
}

async function rejectingDetails<T>(request: () => Promise<T>) {
  try {
    return await request();
  } catch (cause) {
    if (
      cause instanceof CheckrRequestError &&
      (cause.status === 400 || cause.status === 422)
    ) {
      throw new RejectedDetails(cause.detail);
    }
    throw cause;
  }
}

type AttemptPlan =
  | { candidateId: string; kind: "adopt"; report: StoredReport }
  | { candidateId: string | null; kind: "continue"; nonce: string }
  | { candidateId: string; kind: "replay"; nonce: string }
  | { kind: "wait" };

// Decides how a submission continues the attempt it claimed. A report the
// candidate already has is adopted. The same details continue the attempt, or
// replay its report request. Corrected details start a new attempt, waiting
// out a report request that may still reach Checkr; a candidate request that
// lost its response may already have created a candidate with the old details
// under this attempt's key.
async function planAttempt(
  env: Bindings,
  subject: ScreeningSubject,
  claim: SubmitClaim,
  fence: AttemptFence,
  digest: string,
): Promise<AttemptPlan> {
  const nonce = fence.nonce;
  const candidateId = claim.checkr_candidate_id;
  const sameDetails = claim.checkr_attempt_digest === digest;
  if (!candidateId) {
    return sameDetails || !claim.checkr_attempt_digest
      ? { candidateId: null, kind: "continue", nonce }
      : {
          candidateId: null,
          kind: "continue",
          nonce: await restartAttempt(env.DB, subject, fence),
        };
  }
  const report = await candidateReport(env, candidateId);
  if (report) return { candidateId, kind: "adopt", report };
  if (sameDetails) {
    return claim.checkr_report_requested_at && claim.checkr_attempt_consent_id
      ? { candidateId, kind: "replay", nonce }
      : { candidateId, kind: "continue", nonce };
  }
  if (reportMayArrive(claim.checkr_report_requested_at))
    return { kind: "wait" };
  return {
    candidateId: null,
    kind: "continue",
    nonce: await restartAttempt(env.DB, subject, fence),
  };
}

async function candidateReport(env: Bindings, candidateId: string) {
  const candidate = await getCheckrCandidate(env, candidateId);
  const reportId = candidate.report_ids?.at(-1);
  if (!reportId) return null;
  const report = await getCheckrReport(env, reportId);
  return {
    id: report.id,
    result: report.result ?? null,
    status: report.status,
  };
}

function reportMayArrive(requestedAt: string | null) {
  const at = Date.parse(requestedAt ?? "");
  return Number.isFinite(at) && at > Date.now() - reportSettleMs;
}

export interface CheckrAttemptRow {
  checkr_attempt_consent_id: string | null;
  checkr_candidate_id: string | null;
  checkr_report_requested_at: string | null;
  checkr_start_nonce: string;
  id: string;
  organization_id: string;
}

/**
 * Settles an attempt its person did not finish, without them: adopts a report
 * Checkr made for its candidate, with the authorization that ordered it, or
 * clears the attempt once no report request can still arrive, so the manager
 * can request the check again or remove it. Returns what happened.
 */
export async function recoverCheckrAttempt(
  env: Bindings,
  row: CheckrAttemptRow,
  actor: SystemActor,
) {
  const scope = { organizationId: row.organization_id, requirementId: row.id };
  const now = new Date();
  // The claim returns the attempt as it is now; a retry may have moved it on
  // since the row was read.
  const lease = crypto.randomUUID();
  const attempt = await env.DB.prepare(
    `UPDATE employee_requirements
     SET checkr_starting_at = ?1, checkr_checked_at = ?1,
         checkr_start_lease = ?6
     WHERE id = ?2 AND organization_id = ?3 AND checkr_start_nonce = ?4
       AND checkr_report_id IS NULL
       AND (checkr_starting_at IS NULL OR checkr_starting_at < ?5)
     RETURNING checkr_attempt_consent_id, checkr_candidate_id,
               checkr_report_requested_at, checkr_start_nonce`,
  )
    .bind(
      now.toISOString(),
      row.id,
      row.organization_id,
      row.checkr_start_nonce,
      new Date(now.getTime() - 5 * 60_000).toISOString(),
      lease,
    )
    .first<
      Pick<
        CheckrAttemptRow,
        | "checkr_attempt_consent_id"
        | "checkr_candidate_id"
        | "checkr_report_requested_at"
        | "checkr_start_nonce"
      >
    >();
  if (!attempt) return "busy";
  const fence = { lease, nonce: attempt.checkr_start_nonce };
  try {
    const report = attempt.checkr_candidate_id
      ? await candidateReport(env, attempt.checkr_candidate_id)
      : null;
    if (report && attempt.checkr_candidate_id) {
      const stored = await storeReport(
        env.DB,
        scope,
        fence,
        attempt.checkr_candidate_id,
        attempt.checkr_attempt_consent_id,
        report,
        { actor, adopted: true },
      );
      if (stored.kind === "submitted") return "adopted";
      // Moved on, or this cause already adopted a report here: let go, so a
      // later refresh settles it under its own cause.
      await releaseSubmission(env.DB, scope, fence, false);
      return "busy";
    }
    const waiting = reportMayArrive(attempt.checkr_report_requested_at);
    await releaseSubmission(env.DB, scope, fence, !waiting);
    return waiting ? "waiting" : "cleared";
  } catch (cause) {
    await releaseSubmission(env.DB, scope, fence, false);
    throw cause;
  }
}

/**
 * A keyed fingerprint of the details an attempt sends to Checkr, so a retry
 * can tell corrected details from the same ones without keeping them: an
 * HMAC under the Worker's secret, cleared when the attempt ends.
 */
async function attemptDigest(
  env: Bindings,
  subject: ScreeningSubject,
  { candidate, copyRequested }: ScreeningSubmission,
) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(`checkr-attempt:${env.BETTER_AUTH_SECRET}`),
    { hash: "SHA-256", name: "HMAC" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(
      JSON.stringify([
        subject.requirementId,
        subject.email,
        candidate.firstName,
        candidate.middleName,
        candidate.lastName,
        candidate.dob,
        candidate.ssn,
        candidate.zipcode,
        candidate.phone,
        candidate.driverLicenseNumber,
        candidate.driverLicenseState,
        copyRequested,
      ]),
    ),
  );
  return [...new Uint8Array(signature)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function createCandidate(
  env: Bindings,
  subject: ScreeningSubject,
  submission: ScreeningSubmission,
  fence: AttemptFence,
  digest: string,
) {
  // Recorded first: if this request's response is lost, a retry with other
  // details must not replay its key and receive the old candidate.
  if (!(await markAttempt(env.DB, subject, fence, { digest }))) return null;
  const created = await rejectingDetails(() =>
    createCheckrCandidate(
      env,
      { ...submission.candidate, email: subject.email },
      subject.requirementId,
      submission.copyRequested,
      `${fence.nonce}:candidate`,
    ),
  );
  if (!created.id) throw new Error("Checkr did not return a candidate ID.");
  return (await markAttempt(env.DB, subject, fence, {
    candidateId: created.id,
  }))
    ? created.id
    : null;
}

async function uploadConsent(
  env: Bindings,
  subject: ScreeningSubject,
  candidateId: string,
  consent: { id: string; pdf: Uint8Array },
  fence: AttemptFence,
) {
  // An upload already in flight may finish after a disable. This read avoids
  // starting one; markAttempt's requestedAt step fences the later report order.
  if (!(await paidFeaturesEnabled(env.DB, subject.organizationId))) {
    throw new AttemptChanged();
  }
  await uploadCheckrConsent(
    env,
    candidateId,
    consent.pdf,
    "background-check-authorization.pdf",
    `${fence.nonce}:consent:${consent.id}`,
  );
  if (!(await markAttempt(env.DB, subject, fence, { consentId: consent.id }))) {
    throw new AttemptChanged();
  }
}

async function requestReport(
  env: Bindings,
  subject: ScreeningSubject,
  claim: SubmitClaim,
  candidateId: string,
  fence: AttemptFence,
): Promise<StoredReport> {
  // Recorded before asking, so a retry adopts any report and waits for a
  // request whose response was lost.
  const requestedAt = new Date().toISOString();
  if (
    !(await markAttempt(env.DB, subject, fence, {
      memberUserId: subject.userId,
      requestedAt,
    }))
  ) {
    throw new AttemptChanged();
  }
  const report = await rejectingDetails(() =>
    createCheckrReport(
      env,
      candidateId,
      claim.checkr_start_package,
      subject.workState,
      subject.workCity ?? "",
      `${fence.nonce}:report`,
    ),
  );
  if (!report.id) throw new Error("Checkr did not return a report ID.");
  return {
    id: report.id,
    result: report.result ?? null,
    status: report.status,
  };
}
