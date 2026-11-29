import { formsRoutes } from "@balebase/validators/forms";
import { type Context, Hono } from "hono";
import type { ApiEnv } from "../auth/apiEnv";
import {
  freeFormTemplateLimit,
  organizationPlanLimits,
} from "../billing/billingEntitlements";
import { canManage } from "../organizations/organizationMembers";
import {
  type ActivityActor,
  activityBatch,
  findActivity,
  requestActor,
} from "../shared/activity";
import { readBody, respond } from "../shared/respond";
import {
  createTemplate,
  findTemplate,
  listTemplateVersions,
  positiveInteger,
  saveTemplateVersion,
  staleTemplateError,
  type TemplateRow,
  type TemplateSaveInput,
  templateSummarySelect,
  toTemplate,
  toTemplateSummary,
  visibleTemplateFilter,
} from "./formTemplates";

const formTemplateRoutes = new Hono<ApiEnv>();

formTemplateRoutes.get("/", async (context) => {
  const organizationId = context.get("organizationId");
  // Counts only this organization's forms, global templates included.
  const result = await context.env.DB.prepare(
    `${templateSummarySelect("?")}
     WHERE ${visibleTemplateFilter()}
     ORDER BY family.updated_at DESC`,
  )
    .bind(organizationId, organizationId)
    .all<TemplateRow & { form_count: number }>();
  return respond(context, formsRoutes.listTemplates, {
    templates: result.results.map(toTemplateSummary),
  });
});

formTemplateRoutes.post("/", async (context) => {
  const body = await readBody(
    context,
    formsRoutes.createTemplate,
    "A template name is required.",
  );
  if (body instanceof Response) return body;
  const organizationId = context.get("organizationId");
  const { formTemplates: templateLimit } = await organizationPlanLimits(
    context.env,
    organizationId,
  );
  const template = await createTemplate(context.env.DB, {
    actor: requestActor(context),
    name: body.name,
    organizationId,
    templateLimit,
  });
  if (!template) {
    return context.json(
      {
        code: "UPGRADE_REQUIRED",
        error: `The Free plan is limited to ${templateLimit} form templates. Upgrade to Pro for unlimited templates.`,
      },
      409,
    );
  }
  return respond(
    context,
    formsRoutes.createTemplate,
    { template: toTemplate(template) },
    201,
  );
});

formTemplateRoutes.post("/:id/copies", async (context) => {
  const source = await findTemplate(
    context.env.DB,
    context.get("organizationId"),
    context.req.param("id"),
  );
  if (source?.scope !== "global") {
    return context.json({ error: "Global template not found." }, 404);
  }
  const input = await readBody(
    context,
    formsRoutes.copyTemplate,
    "The template definition is invalid.",
  );
  if (input instanceof Response) return input;
  if (
    input.expectedCurrentVersion !== undefined &&
    input.expectedCurrentVersion !== source.current_version
  ) {
    return context.json({ error: staleTemplateError }, 409);
  }
  const { sourceVersion = null, ...copy } = input;
  if (
    sourceVersion !== null &&
    !(await findTemplate(
      context.env.DB,
      context.get("organizationId"),
      source.id,
      sourceVersion,
    ))
  ) {
    return context.json({ error: "Template version not found." }, 404);
  }
  const saved = await copyGlobalTemplate(
    context.env.DB,
    context.get("organizationId"),
    requestActor(context),
    copy,
    { current: source, version: sourceVersion },
    (await organizationPlanLimits(context.env, context.get("organizationId")))
      .formTemplates,
  );
  if (saved === "stale") {
    return context.json({ error: staleTemplateError }, 409);
  }
  if (!saved) {
    return context.json(
      {
        code: "UPGRADE_REQUIRED",
        error: `The Free plan is limited to ${freeFormTemplateLimit} form templates. Upgrade to Pro for unlimited templates.`,
      },
      409,
    );
  }
  return respond(
    context,
    formsRoutes.copyTemplate,
    { template: toTemplate(saved) },
    201,
  );
});

formTemplateRoutes.get("/:id/versions", async (context) => {
  const template = await requireTemplate(context);
  if (template instanceof Response) return template;
  return respond(context, formsRoutes.templateVersions, {
    versions: await listTemplateVersions(
      context.env.DB,
      template.id,
      template.scope === "global",
    ),
  });
});

formTemplateRoutes.get("/:id/versions/:version", async (context) => {
  const version = positiveInteger(context.req.param("version"));
  if (!version)
    return context.json({ error: "Template version is invalid." }, 400);
  const template = await findTemplate(
    context.env.DB,
    context.get("organizationId"),
    context.req.param("id"),
    version,
  );
  return template
    ? respond(context, formsRoutes.templateVersion, {
        template: toTemplate(template),
      })
    : context.json({ error: "Template version not found." }, 404);
});

formTemplateRoutes.get("/:id", async (context) => {
  const template = await requireTemplate(context);
  if (template instanceof Response) return template;
  return respond(context, formsRoutes.getTemplate, {
    template: toTemplate(template),
  });
});

formTemplateRoutes.get("/:id/activity", async (context) => {
  const organizationId = context.get("organizationId");
  const template = await requireTemplate(context);
  if (template instanceof Response) return template;
  const page = await findActivity(
    context.env.DB,
    template.scope === "global" ? null : organizationId,
    context.req.query("cursor"),
    {
      id: template.id,
      type: "form_template",
      publishedTemplateOnly: template.scope === "global",
    },
  );
  return page
    ? respond(context, formsRoutes.templateActivity, page)
    : context.json({ error: "Invalid activity cursor." }, 400);
});

formTemplateRoutes.put("/:id", async (context) => {
  const organizationId = context.get("organizationId");
  const current = await requireTemplate(context);
  if (current instanceof Response) return current;
  if (current.scope === "global") {
    return context.json(
      { error: "Global templates are managed from Global templates." },
      403,
    );
  }
  const body = await readBody(
    context,
    formsRoutes.updateTemplate,
    "The template definition is invalid.",
  );
  if (body instanceof Response) return body;
  const { status, ...input } = body;
  if (status !== undefined && !canManage(context)) {
    return context.json(
      {
        error: "Only organization managers can publish or unpublish templates.",
      },
      403,
    );
  }
  if (status === "unpublished" && current.status !== "published") {
    return context.json(
      { error: "Only published templates can be unpublished." },
      409,
    );
  }
  const saved = await saveTemplateVersion(
    context.env.DB,
    organizationId,
    current,
    requestActor(context),
    input,
    status,
  );
  return saved === "stale"
    ? context.json({ error: staleTemplateError }, 409)
    : respond(context, formsRoutes.updateTemplate, {
        template: toTemplate(saved),
      });
});

// A form starts for a project, from a template turned on for it that is still
// usable; both are checked again in the insert itself.
formTemplateRoutes.post("/:id/runs", async (context) => {
  const body = await readBody(
    context,
    formsRoutes.start,
    "Name the project to start the form for.",
  );
  if (body instanceof Response) return body;
  const organizationId = context.get("organizationId");
  const template = await requireTemplate(context);
  if (template instanceof Response) return template;
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const insert = context.env.DB.prepare(
    `INSERT INTO forms
     (id, organization_id, project_id, template_id, template_family_id,
      template_version_id, template_version, template_name, definition,
      responses, status, started_by, created_at, updated_at)
     SELECT ?, ?, project.id, NULL, ?, ?, ?, ?, ?, '{}', 'in_progress', ?, ?, ?
     FROM projects AS project
     JOIN project_form_templates AS enabled
       ON enabled.project_id = project.id AND enabled.template_id = ?
     WHERE project.id = ? AND project.organization_id = ?
       AND project.deleted_at IS NULL`,
  ).bind(
    id,
    organizationId,
    template.id,
    template.version_id,
    template.version,
    template.name,
    template.definition,
    context.get("authSession").user.id,
    now,
    now,
    template.id,
    body.projectId,
    organizationId,
  );
  const [inserted] = await activityBatch(
    context.env.DB,
    context.get("apiKey"),
    [insert],
  );
  if (!inserted?.meta.changes)
    return context.json(
      { error: "This template is not turned on for that project." },
      404,
    );
  return respond(context, formsRoutes.start, { formId: id }, 201);
});

async function requireTemplate(context: Context<ApiEnv>) {
  const template = await findTemplate(
    context.env.DB,
    context.get("organizationId"),
    context.req.param("id") ?? "",
  );
  return template ?? context.json({ error: "Template not found." }, 404);
}

/**
 * Matches while global template ? is still published at current version ?, and
 * when version ? is given, that version of it is published.
 */
const publishedSourceSql = `
  SELECT 1 FROM form_template_families AS source
  JOIN form_template_versions AS sourceVersion
    ON sourceVersion.template_id = source.id
   AND sourceVersion.version = source.current_version
  WHERE source.id = ? AND source.scope = 'global'
    AND sourceVersion.version = ? AND sourceVersion.status = 'published'
    AND (? IS NULL OR EXISTS (
      SELECT 1 FROM form_template_versions AS copied
      WHERE copied.template_id = source.id AND copied.version = ?
        AND copied.status = 'published'
    ))`;

/**
 * Copies a published global template into the organization as a new draft that
 * records its source: the template, and the published version the definition came
 * from when the caller names one. Returns "stale" when the template is no longer
 * published at the current version read, and null when the plan limit is
 * reached; both checks run in the inserting statement.
 */
async function copyGlobalTemplate(
  database: D1Database,
  organizationId: string,
  actor: ActivityActor,
  input: TemplateSaveInput,
  source: { current: TemplateRow; version: number | null },
  templateLimit: number | null,
) {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const { current } = source;
  const results = await activityBatch(database, actor.apiKey, [
    database
      .prepare(
        `INSERT INTO form_template_families
         (id, scope, organization_id, current_version, created_by, created_at,
          updated_at)
         SELECT ?, 'organization', ?, 1, ?, ?, ?
         WHERE (? IS NULL OR (
           SELECT COUNT(*) FROM form_template_families
           WHERE scope = 'organization' AND organization_id = ?
         ) < ?)
           AND EXISTS (${publishedSourceSql})`,
      )
      .bind(
        id,
        organizationId,
        actor.userId,
        now,
        now,
        templateLimit,
        organizationId,
        templateLimit,
        current.id,
        current.current_version,
        source.version,
        source.version,
      ),
    database
      .prepare(
        `INSERT INTO form_template_versions
         (id, template_id, version, name, description, definition, status,
          created_by, created_at, copied_from_template_id, copied_from_version)
         SELECT ?, ?, 1, ?, ?, ?, 'draft', ?, ?, ?, ?
         WHERE EXISTS (
           SELECT 1 FROM form_template_families WHERE id = ?
         )`,
      )
      .bind(
        crypto.randomUUID(),
        id,
        input.name,
        input.description,
        JSON.stringify(input.definition),
        actor.userId,
        now,
        current.id,
        source.version,
        id,
      ),
  ]);
  if (!Number(results[0]?.meta.changes)) {
    const latest = await findTemplate(database, organizationId, current.id);
    return latest?.current_version === current.current_version ? null : "stale";
  }
  const saved = await findTemplate(database, organizationId, id);
  if (!saved) throw new Error("Copied template could not be loaded.");
  return saved;
}

export { formTemplateRoutes };
