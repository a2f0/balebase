import {
  type FormDefinition,
  type FormIssue,
  formsRoutes,
} from "@balebase/validators/forms";
import type { Issue } from "@balebase/validators/issues";
import { type Context, Hono } from "hono";
import type { ApiEnv } from "../auth/apiEnv";
import {
  type IssueRow,
  issueInsert,
  issueSelect,
  issueUpdate,
  toIssue,
} from "../issues/issueRecords";
import {
  type ActivityRow,
  activityBatch,
  findActivity,
  formAnswerActivityStatement,
  toFormAnswerActivity,
} from "../shared/activity";
import {
  cursorPage,
  decodeCursor,
  encodeCursor,
} from "../shared/cursorPagination";
import { readBody, readQuery, respond } from "../shared/respond";
import { answerColumns, savedAnswers, storedAnswers } from "./formAnswers";
import { allRequiredAnswered, parseResponses } from "./formDefinition";
import {
  type FormIssueImageRow,
  findFormIssueImages,
  toFormIssueImage,
} from "./formIssueImageRecords";
import { formIssueImageRemoval } from "./formIssueImageRemoval";
import { formIssueImages } from "./formIssueImages";
import { formRunDiscard } from "./formRunDiscard";
import {
  discardedFormError,
  type FormRow,
  type FormSummaryRow,
  findForm,
  findIssueForUpdate,
  formProjectColumns,
  formStatement,
  toForm,
  toFormSummary,
} from "./formRunRecords";
import { formTemplateRoutes } from "./formTemplateRoutes";
import { storedDefinition } from "./formTemplates";

const forms = new Hono<ApiEnv>();

interface MemberRow {
  email: string;
  id: string;
  name: string;
}

const formRunPageSize = 100;

forms.route("/templates", formTemplateRoutes);

forms.get("/runs", async (context) => {
  const query = readQuery(context, formsRoutes.listRuns, "Invalid form view.");
  if (query instanceof Response) return query;
  const cursor =
    query.cursor === undefined ? undefined : decodeCursor(query.cursor, 2048);
  if (query.cursor !== undefined && !cursor) {
    return context.json({ error: "Invalid form cursor." }, 400);
  }
  const view = query.view ?? "active";
  const deletedFilter =
    view === "deleted"
      ? "form.deleted_at IS NOT NULL"
      : "form.deleted_at IS NULL";
  const result = await context.env.DB.prepare(
    `SELECT form.id, form.template_id, form.template_family_id,
            form.template_version, form.template_name, form.definition,
            form.responses, form.status, form.completed_at,
            form.revision, creator.id AS created_by_id,
            creator.name AS created_by_name, creator.email AS created_by_email,
            form.deleted_at, deleted_by.id AS deleted_by_id,
            deleted_by.name AS deleted_by_name,
            deleted_by.email AS deleted_by_email, ${formProjectColumns},
            form.created_at, form.updated_at, COUNT(issue.id) AS issue_count
     FROM forms AS form
     JOIN user AS creator ON creator.id = form.started_by
     JOIN projects AS project ON project.id = form.project_id
     LEFT JOIN user AS deleted_by ON deleted_by.id = form.deleted_by_user_id
     LEFT JOIN issues AS issue ON issue.organization_id = form.organization_id AND issue.target_id = form.id AND issue.target_type = 'form_run'
     WHERE form.organization_id = ? AND ${deletedFilter}
       AND (? IS NULL OR (form.created_at, form.id) < (?, ?))
     GROUP BY form.id
     ORDER BY form.created_at DESC, form.id DESC
     LIMIT ?`,
  )
    .bind(
      context.get("organizationId"),
      cursor?.[0] ?? null,
      cursor?.[0] ?? null,
      cursor?.[1] ?? null,
      formRunPageSize + 1,
    )
    .all<FormSummaryRow>();
  const page = cursorPage(result.results, formRunPageSize, (row) =>
    encodeCursor(row.created_at, row.id),
  );
  return respond(context, formsRoutes.listRuns, {
    forms: page.items.map(toFormSummary),
    nextCursor: page.nextCursor,
  });
});

forms.get("/runs/:id", async (context) => {
  const organizationId = context.get("organizationId");
  const formId = context.req.param("id");
  const [formRows, answerRows] = await context.env.DB.batch<
    FormRow | ActivityRow
  >([
    formStatement(context.env.DB, organizationId, formId),
    formAnswerActivityStatement(context.env.DB, organizationId, formId),
  ]);
  const form = formRows?.results[0] as FormRow | undefined;
  if (!form) return context.json({ error: "Form not found." }, 404);
  const answerActivity = toFormAnswerActivity(
    (answerRows?.results ?? []) as ActivityRow[],
  );
  const [issues, members, images] = await Promise.all([
    findIssues(context.env.DB, organizationId, form.id),
    findMembers(context.env.DB, organizationId),
    findFormIssueImages(context.env.DB, organizationId, form.id),
  ]);
  const imagesByIssue = groupImagesByIssue(images);
  return respond(context, formsRoutes.getRun, {
    form: { ...toForm(form), answerActivity },
    issues: issues.map((row) =>
      toFormIssue(toIssue(row), imagesByIssue.get(row.id) ?? []),
    ),
    members: members.map((member) => ({ ...member })),
  });
});

forms.get("/runs/:id/activity", async (context) => {
  const organizationId = context.get("organizationId");
  const form = await requireForm(context);
  if (form instanceof Response) return form;
  const page = await findActivity(
    context.env.DB,
    organizationId,
    context.req.query("cursor"),
    {
      id: form.id,
      type: "form_run",
    },
  );
  return page
    ? respond(context, formsRoutes.runActivity, page)
    : context.json({ error: "Invalid activity cursor." }, 400);
});

forms.patch("/runs/:id", async (context) => {
  const organizationId = context.get("organizationId");
  const form = await requireActiveForm(context);
  if (form instanceof Response) return form;
  const body = await readBody(
    context,
    formsRoutes.saveRun,
    "Invalid form update.",
  );
  if (body instanceof Response) return body;
  if (body.expectedRevision !== form.revision) {
    return context.json(
      { error: "This form has changed. Reload it before saving." },
      409,
    );
  }
  const definition = storedDefinition(form.definition);
  const responses = parseResponses(body.responses, definition);
  if (!responses)
    return context.json({ error: "Invalid form responses." }, 400);
  const status = body.status ?? form.status;
  if (status === "completed" && !allRequiredAnswered(definition, responses)) {
    return context.json({ error: "Complete every required item first." }, 400);
  }
  const now = new Date().toISOString();
  const userId = context.get("authSession").user.id;
  // Answers this save changes take its time and a version of their own, so
  // devices merge against it.
  const saved = answerColumns(
    savedAnswers(storedAnswers(form), responses, {
      at: now,
      by: userId,
      version: crypto.randomUUID(),
    }),
  );
  const update = context.env.DB.prepare(
    `UPDATE forms SET responses = ?, answer_meta = ?, status = ?, completed_at = ?,
                       updated_at = ?, activity_actor_id = ?, revision = revision + 1
     WHERE revision = ? AND id = ? AND organization_id = ?
       AND deleted_at IS NULL`,
  ).bind(
    saved.responses,
    saved.answerMeta,
    status,
    status === "completed" ? (form.completed_at ?? now) : null,
    now,
    userId,
    form.revision,
    form.id,
    organizationId,
  );
  const [updated] = await activityBatch(context.env.DB, context.get("apiKey"), [
    update,
  ]);
  if (Number(updated?.meta.changes) === 0) {
    const exists = await findForm(context.env.DB, organizationId, form.id);
    if (!exists) return context.json({ error: "Form not found." }, 404);
    return context.json(
      {
        error: exists.deleted_at
          ? discardedFormError
          : "This form has changed. Reload it before saving.",
      },
      409,
    );
  }
  return respond(context, formsRoutes.saveRun, { status, updatedAt: now });
});

forms.post("/runs/:id/issues", async (context) => {
  const organizationId = context.get("organizationId");
  const form = await requireActiveForm(context);
  if (form instanceof Response) return form;
  const input = await readBody(
    context,
    formsRoutes.createIssue,
    "Invalid issue details.",
  );
  if (input instanceof Response) return input;
  if (!definitionItemIds(storedDefinition(form.definition)).has(input.itemId))
    return context.json({ error: "Invalid issue details." }, 400);
  const id = crypto.randomUUID();
  const target = {
    type: "form_run" as const,
    id: form.id,
    itemId: input.itemId,
  };
  try {
    const [inserted] = await activityBatch(
      context.env.DB,
      context.get("apiKey"),
      [issueInsert(context, { ...input, id, target })],
    );
    if (!Number(inserted?.meta.changes))
      return context.json({ error: "Issue assignee is not a member." }, 400);
  } catch (cause) {
    const current = await findForm(context.env.DB, organizationId, form.id);
    if (!current) return context.json({ error: "Form not found." }, 404);
    if (current.deleted_at)
      return context.json({ error: discardedFormError }, 409);
    throw cause;
  }
  return respond(context, formsRoutes.createIssue, { issueId: id }, 201);
});

forms.patch("/issues/:id", async (context) => {
  const organizationId = context.get("organizationId");
  const issue = await findIssueForUpdate(
    context.env.DB,
    organizationId,
    context.req.param("id"),
  );
  if (!issue) return context.json({ error: "Issue not found." }, 404);
  if (issue.form_deleted_at)
    return context.json({ error: discardedFormError }, 409);
  const changes = await readBody(
    context,
    formsRoutes.updateIssue,
    "Invalid issue update.",
  );
  if (changes instanceof Response) return changes;
  const now = new Date().toISOString();
  const [result] = await activityBatch(context.env.DB, context.get("apiKey"), [
    issueUpdate(
      context,
      issue.id,
      { ...changes, updatedAt: now },
      {
        bindings: [],
        sql: `target_type = 'form_run' AND NOT EXISTS (
        SELECT 1 FROM forms
        WHERE forms.id = issues.target_id AND forms.deleted_at IS NOT NULL
      )`,
      },
    ),
  ]);
  if (Number(result?.meta.changes) > 0) {
    return respond(context, formsRoutes.updateIssue, {
      assignedTo:
        changes.assignedTo === undefined
          ? issue.assigned_to
          : changes.assignedTo,
      status: changes.status ?? issue.status,
      updatedAt: now,
    });
  }
  const rejected = await rejectedIssueUpdate(
    context.env.DB,
    organizationId,
    issue.id,
    changes.assignedTo,
  );
  return context.json({ error: rejected.error }, rejected.status);
});

/** Why an issue update changed nothing: a non-member assignee, a discard, or a deletion. */
async function rejectedIssueUpdate(
  database: D1Database,
  organizationId: string,
  issueId: string,
  newAssignee: string | null | undefined,
) {
  if (newAssignee && !(await isMember(database, organizationId, newAssignee))) {
    return { error: "Issue assignee is not a member.", status: 400 as const };
  }
  const current = await findIssueForUpdate(database, organizationId, issueId);
  return current?.form_deleted_at
    ? { error: discardedFormError, status: 409 as const }
    : { error: "Issue not found.", status: 404 as const };
}

forms.route("/runs", formRunDiscard);
forms.route("/issues", formIssueImages);
forms.route("/issues", formIssueImageRemoval);

async function requireForm(context: Context<ApiEnv>) {
  const form = await findForm(
    context.env.DB,
    context.get("organizationId"),
    context.req.param("id") ?? "",
  );
  return form ?? context.json({ error: "Form not found." }, 404);
}

async function requireActiveForm(context: Context<ApiEnv>) {
  const form = await requireForm(context);
  if (form instanceof Response) return form;
  return form.deleted_at
    ? context.json({ error: discardedFormError }, 409)
    : form;
}

async function findIssues(
  database: D1Database,
  organizationId: string,
  formId: string,
) {
  const result = await database
    .prepare(
      `${issueSelect}
       WHERE issue.target_type = 'form_run' AND issue.target_id = ? AND issue.organization_id = ?
       ORDER BY issue.created_at DESC`,
    )
    .bind(formId, organizationId)
    .all<IssueRow>();
  return result.results;
}

async function findMembers(database: D1Database, organizationId: string) {
  const result = await database
    .prepare(
      `SELECT user.id, user.name, user.email
       FROM member JOIN user ON user.id = member.userId
       WHERE member.organizationId = ? ORDER BY user.name ASC`,
    )
    .bind(organizationId)
    .all<MemberRow>();
  return result.results;
}

async function isMember(
  database: D1Database,
  organizationId: string,
  userId: string,
) {
  return Boolean(
    await database
      .prepare(`SELECT id FROM member WHERE organizationId = ? AND userId = ?`)
      .bind(organizationId, userId)
      .first(),
  );
}

function definitionItemIds(definition: FormDefinition) {
  return new Set(
    definition.sections.flatMap((section) =>
      section.items.map((item) => item.id),
    ),
  );
}

function groupImagesByIssue(images: FormIssueImageRow[]) {
  const grouped = new Map<string, FormIssueImageRow[]>();
  for (const image of images) {
    const issueImages = grouped.get(image.issue_id) ?? [];
    issueImages.push(image);
    grouped.set(image.issue_id, issueImages);
  }
  return grouped;
}

/** A form lists its issues with the assignee flattened and their images. */
function toFormIssue(issue: Issue, images: FormIssueImageRow[]): FormIssue {
  return {
    assignedTo: issue.assignedTo?.id ?? null,
    assigneeEmail: issue.assignedTo?.email ?? null,
    assigneeName: issue.assignedTo?.name ?? null,
    createdAt: issue.createdAt,
    createdBy: issue.createdBy,
    description: issue.description,
    id: issue.id,
    images: images.map(toFormIssueImage),
    itemId: issue.target.itemId ?? "",
    priority: issue.priority,
    status: issue.status,
    title: issue.title,
    updatedAt: issue.updatedAt,
  };
}

export { forms };
