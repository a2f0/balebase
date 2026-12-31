import { describe, expect, it } from "bun:test";
import type { Route } from "@balebase/validators/route";
import { routes } from "@balebase/validators/routes";
import { z } from "zod";
import { app } from "../app";
import { apiKeyRouteDenial } from "../auth/apiKeys";
import {
  createApiKeyFixture,
  legacyInitialize,
  mcpHeaders,
  modernRequest,
  now,
  rpcMessage,
  rpcResult,
  type ToolListing,
} from "../testing/apiKeyFixture";
import { mcpTools } from "./mcp";
import { type McpTool, toolAccess } from "./mcpToolSchema";

describe("MCP endpoint", () => {
  it("requires an API key and a trusted origin", async () => {
    const fixture = await createApiKeyFixture();
    const anonymous = await fixture.mcp(undefined, legacyInitialize());
    expect(anonymous.status).toBe(401);
    expect(anonymous.headers.get("WWW-Authenticate")).toContain("Bearer");

    const cookie = await app.request(
      "/mcp",
      {
        body: JSON.stringify(legacyInitialize()),
        headers: { ...mcpHeaders(), cookie: fixture.cookie },
        method: "POST",
      },
      fixture.bindings,
      fixture.executionContext,
    );
    expect(cookie.status).toBe(401);

    const { token } = await fixture.createKey("read");
    const foreign = await fixture.mcp(token, legacyInitialize(), {
      Origin: "https://attacker.example",
    });
    expect(foreign.status).toBe(403);
  });

  it("serves clients that open with initialize", async () => {
    const fixture = await createApiKeyFixture();
    const { token } = await fixture.createKey("read");
    const initialized = await rpcResult<{
      protocolVersion: string;
      serverInfo: { name: string };
    }>(await fixture.mcp(token, legacyInitialize()));
    expect(initialized.protocolVersion).toBe("2025-06-18");
    expect(initialized.serverInfo.name).toBe("balebase");

    const legacyHeaders = { "MCP-Protocol-Version": "2025-06-18" };
    const notification = await fixture.mcp(
      token,
      { jsonrpc: "2.0", method: "notifications/initialized" },
      legacyHeaders,
    );
    expect(notification.status).toBe(202);

    const listing = await rpcResult<ToolListing>(
      await fixture.mcp(
        token,
        { id: 2, jsonrpc: "2.0", method: "tools/list", params: {} },
        legacyHeaders,
      ),
    );
    expect(listing.tools.map(({ name }) => name)).toContain("list_equipment");
  });

  it("lists only read tools for read keys", async () => {
    const fixture = await createApiKeyFixture();
    const read = await fixture.createKey("read");
    const write = await fixture.createKey("write");

    const readTools = await fixture.modernTools(read.token);
    const writeTools = await fixture.modernTools(write.token);
    expect(readTools.tools.length).toBe(
      mcpTools.filter((tool) => toolAccess(tool) === "read").length,
    );
    expect(writeTools.tools.length).toBe(mcpTools.length);
    expect(
      readTools.tools.every(({ annotations }) => annotations?.readOnlyHint),
    ).toBe(true);
    expect(readTools.tools.map(({ name }) => name)).not.toContain(
      "create_equipment",
    );
    const deletion = writeTools.tools.find(
      ({ name }) => name === "delete_equipment",
    );
    expect(deletion?.annotations).toMatchObject({
      destructiveHint: true,
      readOnlyHint: false,
    });
  });

  it("filters shared activity through MCP with the REST resource types", async () => {
    const fixture = await createApiKeyFixture();
    const read = await fixture.createKey("read");
    const write = await fixture.createKey("write");
    expect(
      (
        await fixture.withKey(write.token, "POST", "/api/equipment", {
          type: "computer",
          make: "Apple",
          model: "Audited laptop",
        })
      ).status,
    ).toBe(201);
    const listed = await fixture.callTool<{
      content: Array<{ text: string }>;
      isError?: boolean;
    }>(read.token, "list_activity", { resourceType: "equipment" });
    expect(listed.isError).toBeUndefined();
    const page = JSON.parse(listed.content[0]?.text ?? "");
    expect(page.events).toHaveLength(1);
    expect(page.events[0]).toMatchObject({
      action: "equipment.created",
      root: { type: "equipment" },
    });
  });

  it("calls REST routes with the key's permissions", async () => {
    const fixture = await createApiKeyFixture();
    fixture.addEquipment("laptop", fixture.organizationId, "MacBook Pro");
    const read = await fixture.createKey("read");
    const write = await fixture.createKey("write");

    const listed = await fixture.callTool<{ content: Array<{ text: string }> }>(
      read.token,
      "list_equipment",
      {},
    );
    expect(JSON.parse(listed.content[0]?.text ?? "").equipment[0].model).toBe(
      "MacBook Pro",
    );

    const unavailable = await rpcMessage(
      await fixture.mcp(
        read.token,
        modernRequest("tools/call", {
          arguments: { make: "Apple", model: "iPhone", type: "cell_phone" },
          name: "create_equipment",
        }),
        { "Mcp-Method": "tools/call", "Mcp-Name": "create_equipment" },
      ),
    );
    expect(unavailable.error).toMatchObject({
      message: "Tool create_equipment not found",
    });
    expect(
      fixture.database.query("SELECT COUNT(*) AS count FROM equipment").get(),
    ).toEqual({ count: 1 });

    const created = await fixture.callTool<{
      content: Array<{ text: string }>;
      isError?: boolean;
    }>(write.token, "create_equipment", {
      make: "Apple",
      model: "iPhone",
      type: "cell_phone",
    });
    expect(created.isError).toBeUndefined();
    const { equipment } = JSON.parse(created.content[0]?.text ?? "");

    const rejected = await fixture.callTool<{
      content: Array<{ text: string }>;
      isError?: boolean;
    }>(write.token, "update_equipment", { id: equipment.id, type: "tablet" });
    expect(rejected.isError).toBe(true);

    const invalid = await fixture.callTool<{
      content: Array<{ text: string }>;
      isError?: boolean;
    }>(write.token, "update_equipment", {
      id: equipment.id,
      purchaseDate: "2026-02-30",
    });
    expect(invalid.isError).toBe(true);
    expect(invalid.content[0]?.text).toContain("status 400");

    const deleted = await fixture.callTool<{
      content: Array<{ text: string }>;
    }>(write.token, "delete_equipment", { id: equipment.id });
    expect(deleted.content[0]?.text).toBe("Done.");
  });

  it("repeats a query parameter for each value in a list argument", async () => {
    const fixture = await createApiKeyFixture();
    const { token } = await fixture.createKey("read");
    const overview = (accountId: string[]) =>
      fixture.callTool<{ content: Array<{ text: string }>; isError?: boolean }>(
        token,
        "get_finance_overview",
        { accountId, year: "2026" },
      );
    const ids = Array.from({ length: 201 }, (_, index) => `account-${index}`);
    const allowed = await overview(ids.slice(0, 200));
    expect(allowed.isError).toBeUndefined();
    expect(JSON.parse(allowed.content[0]?.text ?? "").transactions).toEqual([]);
    // The listing refuses more than 200 accounts, so this only fails if each
    // id arrived as its own accountId parameter.
    const tooMany = await overview(ids);
    expect(tooMany.isError).toBe(true);
    expect(tooMany.content[0]?.text).toContain("status 400");
  });

  it("reads project and group history", async () => {
    const fixture = await createApiKeyFixture();
    const { token } = await fixture.createKey("write");
    const created = await fixture.session<{ project: { id: string } }>(
      "POST",
      "/api/projects",
      { name: "Warehouse" },
    );
    const { id } = created.body.project;
    const read = async (name: string, args: Record<string, unknown>) => {
      const result = await fixture.callTool<{
        content: Array<{ text: string }>;
      }>(token, name, args);
      return JSON.parse(result.content[0]?.text ?? "");
    };
    expect((await read("list_project_activity", { id })).events).toMatchObject([
      { action: "project.created" },
    ]);
    const { templates } = await read("list_form_templates", {});
    expect(
      await read("list_form_template_projects", {
        templateId: templates[0].id,
      }),
    ).toMatchObject({ projects: [{ enabled: false, id }] });
    await fixture.session("DELETE", `/api/projects/${id}`);
    expect((await read("list_deleted_projects", {})).projects).toMatchObject([
      { id, name: "Warehouse" },
    ]);

    const group = await read("create_group", {
      capabilities: [],
      name: "Drivers",
      userIds: [],
    });
    expect(
      (await read("list_group_activity", { id: group.id })).events,
    ).toHaveLength(1);
    expect(await read("list_group_activity", { id: "admins" })).toHaveProperty(
      "events",
    );
  });

  it("summarizes form templates without their full definitions", async () => {
    const fixture = await createApiKeyFixture();
    const { token } = await fixture.createKey("read");
    const result = await fixture.callTool<{ content: Array<{ text: string }> }>(
      token,
      "list_form_templates",
      {},
    );
    const { templates } = JSON.parse(result.content[0]?.text ?? "") as {
      templates: Array<{ definition?: unknown; questionCount?: number }>;
    };
    expect(templates.length).toBeGreaterThan(0);
    for (const template of templates) {
      expect(template).not.toHaveProperty("definition");
      expect(template.questionCount).toBeGreaterThan(0);
    }
  });

  it("queues MCP finance sync immediately and exposes saved status to readers", async () => {
    const f = await createApiKeyFixture();
    const read = await f.createKey("read");
    const write = await f.createKey("write");
    f.database
      .query(`INSERT INTO plaid_items
      (id, organization_id, plaid_item_id, access_token_ciphertext, access_token_iv, institution_name, created_by, created_at, updated_at)
      VALUES ('sync-item', ?, 'sync-plaid', '', '', 'Example bank', ?, ?, ?)`)
      .run(f.organizationId, f.userId, now(), now());
    const sent: { jobId: string }[] = [];
    f.bindings.FINANCE_SYNC_QUEUE = {
      send: async (body: { jobId: string }) => {
        sent.push(body);
      },
    } as unknown as Queue<{ jobId: string }>;
    const result = await f.callTool<{
      content: Array<{ text: string }>;
      isError?: boolean;
    }>(write.token, "sync_finance_connection", { id: "sync-item" });
    expect(result.content[0]?.text).toContain('"queued"');
    const job = JSON.parse(result.content[0]?.text ?? "");
    expect(job.status).toBe("queued");
    expect(sent).toEqual([{ jobId: job.id }]);
    const status = await f.callTool<{ content: Array<{ text: string }> }>(
      read.token,
      "get_finance_sync_status",
      { id: "sync-item" },
    );
    expect(JSON.parse(status.content[0]?.text ?? "")).toMatchObject({
      connection: { syncJob: { id: job.id, status: "queued" } },
    });
  });
});

describe("MCP tool catalog", () => {
  const contractRoutes = new Set<Route>(
    Object.values(routes).flatMap((area) => Object.values(area)),
  );
  const served = new Set(
    app.routes.map(({ method, path }) => `${method} ${path}`),
  );

  it("names each tool once", () => {
    const names = mcpTools.map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^[a-z][a-z_]{2,63}$/);
  });

  it("calls a contract route the API serves", () => {
    for (const tool of mcpTools) {
      const { method, path } = tool.route;
      expect({
        contract: contractRoutes.has(tool.route),
        served: served.has(`${method} ${path}`),
        tool: tool.name,
      }).toEqual({ contract: true, served: true, tool: tool.name });
    }
  });

  it("advertises each route's own arguments, every one described", async () => {
    const fixture = await createApiKeyFixture();
    const { token } = await fixture.createKey("write");
    const { tools } = await fixture.modernTools(token);
    expect(tools.map(({ name }) => name).sort()).toEqual(
      mcpTools.map(({ name }) => name).sort(),
    );
    for (const tool of mcpTools) {
      const { inputSchema } =
        tools.find(({ name }) => name === tool.name) ?? {};
      expect({
        schema: withoutDescriptions(inputSchema),
        tool: tool.name,
      }).toEqual({ schema: routeArguments(tool), tool: tool.name });
      const undescribed = Object.entries(inputSchema?.properties ?? {})
        .filter(([, field]) => !(field as { description?: string }).description)
        .map(([name]) => name);
      expect({ tool: tool.name, undescribed }).toEqual({
        tool: tool.name,
        undescribed: [],
      });
    }
  });

  it("leaves out only optional route fields", () => {
    for (const tool of mcpTools) {
      const fields = [tool.route.query, tool.route.body].flatMap((schema) =>
        schema instanceof z.ZodType
          ? [z.toJSONSchema(schema, { io: "input" })]
          : [],
      );
      for (const name of tool.omit ?? []) {
        expect({
          offered: fields.some((field) => name in (field.properties ?? {})),
          required: fields.some((field) => field.required?.includes(name)),
          tool: `${tool.name}.${name}`,
        }).toEqual({
          offered: true,
          required: false,
          tool: `${tool.name}.${name}`,
        });
      }
    }
  });

  it("requires only optional route fields it offers", () => {
    for (const tool of mcpTools) {
      const fields = [tool.route.query, tool.route.body].flatMap((schema) =>
        schema instanceof z.ZodType
          ? [z.toJSONSchema(schema, { io: "input" })]
          : [],
      );
      for (const name of tool.require ?? []) {
        expect({
          offered: fields.some((field) => name in (field.properties ?? {})),
          required: fields.some((field) => field.required?.includes(name)),
          tool: `${tool.name}.${name}`,
        }).toEqual({
          offered: true,
          required: false,
          tool: `${tool.name}.${name}`,
        });
      }
    }
  });

  it("saves a form template only from the version a model last read", async () => {
    const fixture = await createApiKeyFixture();
    const { token } = await fixture.createKey("write");
    const created = await fixture.withKey<{
      template: { id: string; version: number };
    }>(token, "POST", "/api/forms/templates", { name: "Key form" });
    const { id, version } = created.body.template;
    const definition = {
      sections: [
        {
          id: "section",
          items: [
            {
              id: "check",
              prompt: "Check",
              required: true,
              responseType: "check",
            },
          ],
          title: "Checks",
        },
      ],
      version: 1,
    };
    const save = (args: Record<string, unknown>) =>
      fixture.callTool<{ content: Array<{ text: string }>; isError?: boolean }>(
        token,
        "save_form_template",
        { definition, id, name: "Key form", ...args },
      );
    const unversioned = await save({});
    expect(unversioned.isError).toBe(true);
    expect(unversioned.content[0]?.text).toContain("expectedCurrentVersion");

    expect((await save({ expectedCurrentVersion: version })).isError).toBe(
      undefined,
    );
    const stale = await save({ expectedCurrentVersion: version });
    expect(stale.isError).toBe(true);
    expect(stale.content[0]?.text).toContain("newer version");
  });

  it("only offers routes the key's access level can call", () => {
    for (const tool of mcpTools) {
      const path = tool.route.path.replace(/:\w+/g, "id");
      expect({
        denial: apiKeyRouteDenial(path, tool.route.method, toolAccess(tool)),
        tool: tool.name,
      }).toEqual({ denial: undefined, tool: tool.name });
    }
  });
});

/**
 * What a tool should advertise for its route, without descriptions: path
 * parameters, then the query and body fields as zod converts them.
 */
function routeArguments(tool: McpTool) {
  const { body, path, query } = tool.route;
  const params = [...path.matchAll(/:(\w+)/g)].map(([, name]) => name ?? "");
  const omitted = new Set(tool.omit);
  const fields = [query, body].flatMap((schema) =>
    schema instanceof z.ZodType
      ? [z.toJSONSchema(schema, { io: "input" })]
      : [],
  );
  return {
    additionalProperties: false,
    properties: Object.fromEntries([
      ...params.map((name) => [name, { minLength: 1, type: "string" }]),
      ...fields
        .flatMap((field) => Object.entries(field.properties ?? {}))
        .filter(([name]) => !omitted.has(name)),
    ]),
    required: [
      ...params,
      ...fields
        .flatMap((field) => field.required ?? [])
        .filter((name) => !omitted.has(name)),
      ...(tool.require ?? []),
    ],
    type: "object",
  };
}

/** Drops `description` keywords, keeping fields that happen to share the name. */
function withoutDescriptions(value: unknown, fields = false): unknown {
  if (Array.isArray(value))
    return value.map((item) => withoutDescriptions(item));
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => fields || key !== "description")
      .map(([key, entry]) => [
        key,
        withoutDescriptions(entry, !fields && key === "properties"),
      ]),
  );
}
