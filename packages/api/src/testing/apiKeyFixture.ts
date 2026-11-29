import type { Database } from "bun:sqlite";
import { expect } from "bun:test";
import { app } from "../app";
import { createAuth } from "../auth/auth";
import type { Bindings } from "../types";
import {
  executionContext as createExecutionContext,
  post,
} from "./authFixture";
import { testBindings } from "./bindings";
import { toD1 } from "./d1";
import { createTestDatabase } from "./database";

export interface ApiKey {
  access: "read" | "write";
  createdBy: { email: string };
  expiresAt: string | null;
  id: string;
  lastUsedAt: string | null;
  name: string;
  prefix: string;
  revokedAt: string | null;
  status: "active" | "expired" | "inactive" | "revoked";
}

export interface ToolListing {
  tools: Array<{
    annotations?: { destructiveHint?: boolean; readOnlyHint?: boolean };
    inputSchema: { properties?: Record<string, unknown>; required?: string[] };
    name: string;
  }>;
}

const modernVersion = "2026-07-28";

export async function createApiKeyFixture() {
  const database = createTestDatabase();
  const bindings = testBindings({ DB: toD1(database) });
  const pending: Promise<unknown>[] = [];
  const executionContext = createExecutionContext(pending);
  const owner = await seedOwnerSession(database, bindings, pending);
  return buildApiKeyClient({
    bindings,
    database,
    executionContext,
    pending,
    ...owner,
  });
}

async function seedOwnerSession(
  database: Database,
  bindings: Bindings,
  pending: Promise<unknown>[],
) {
  const auth = createAuth(bindings, (promise) => pending.push(promise));
  const email = "owner@example.com";
  const password = "correct horse battery staple";
  const signUp = await post(auth, "/sign-up/email", {
    email,
    name: "Owner Person",
    password,
    termsAccepted: true,
  });
  if (signUp.status !== 200) {
    throw new Error(
      `Sign-up failed with status ${signUp.status}: ${await signUp.text()}`,
    );
  }
  await Promise.all(pending);
  const signIn = await post(auth, "/sign-in/email", { email, password });
  if (signIn.status !== 200) {
    throw new Error(
      `Sign-in failed with status ${signIn.status}: ${await signIn.text()}`,
    );
  }
  const cookie = signIn.headers.get("set-cookie") ?? "";
  const { organizationId, userId } = database
    .query(
      `SELECT member.organizationId, user.id AS userId
       FROM member JOIN user ON user.id = member.userId WHERE user.email = ?`,
    )
    .get(email) as { organizationId: string; userId: string };
  return { cookie, email, organizationId, userId };
}

function buildApiKeyClient({
  bindings,
  cookie,
  database,
  email,
  executionContext,
  organizationId,
  pending,
  userId,
}: {
  bindings: Bindings;
  cookie: string;
  database: Database;
  email: string;
  executionContext: ExecutionContext;
  organizationId: string;
  pending: Promise<unknown>[];
  userId: string;
}) {
  async function send<T>(
    path: string,
    method: string,
    headers: Record<string, string>,
    body?: unknown,
  ) {
    const init: RequestInit = { headers, method };
    if (body !== undefined) {
      init.body = JSON.stringify(body);
      init.headers = { ...headers, "content-type": "application/json" };
    }
    const response = await app.request(path, init, bindings, executionContext);
    const text = await response.text();
    return {
      body: (text ? JSON.parse(text) : null) as T,
      headers: response.headers,
      status: response.status,
    };
  }

  const fixture = {
    bindings,
    cookie,
    database,
    email,
    executionContext,
    organizationId,
    pending,
    userId,
    addEquipment: (id: string, organization: string, model: string) =>
      insertEquipment(database, id, organization, model),
    async callTool<T>(token: string, name: string, args: unknown) {
      return rpcResult<T>(
        await fixture.mcp(
          token,
          modernRequest("tools/call", { arguments: args, name }),
          { "Mcp-Method": "tools/call", "Mcp-Name": name },
        ),
      );
    },
    async createKey(access: "read" | "write") {
      const created = await fixture.session<{ apiKey: ApiKey; token: string }>(
        "POST",
        "/api/organization-settings/api-keys",
        { access, expiresInDays: 30, name: `${access} key` },
      );
      expect(created.status).toBe(201);
      return created.body;
    },
    /** Adds a second organization and makes it the user's default. */
    joinAnotherOrganization: () => joinOtherOrganization(database, userId),
    mcp: (
      token: string | undefined,
      message: unknown,
      headers: Record<string, string> = {},
    ) => sendMcp(bindings, executionContext, token, message, headers),
    async modernTools(token: string) {
      return rpcResult<ToolListing>(
        await fixture.mcp(token, modernRequest("tools/list", {}), {
          "Mcp-Method": "tools/list",
        }),
      );
    },
    session<T = unknown>(method: string, path: string, body?: unknown) {
      return send<T>(path, method, { cookie }, body);
    },
    setRole(role: string) {
      database
        .query("UPDATE member SET role = ? WHERE organizationId = ?")
        .run(role, organizationId);
    },
    withKey<T = unknown>(
      token: string,
      method: string,
      path: string,
      body?: unknown,
    ) {
      return send<T>(path, method, { Authorization: `Bearer ${token}` }, body);
    },
  };
  return fixture;
}

function insertEquipment(
  database: Database,
  id: string,
  organization: string,
  model: string,
) {
  database
    .query(
      `INSERT INTO equipment
       (id, organization_id, type, make, model, created_at, updated_at)
       VALUES (?, ?, 'computer', 'Apple', ?, ?, ?)`,
    )
    .run(id, organization, model, now(), now());
}

function joinOtherOrganization(database: Database, userId: string) {
  const otherId = "other-organization";
  database
    .query(
      `INSERT INTO organization (id, name, slug, createdAt)
       VALUES (?, 'Other', 'other', ?)`,
    )
    .run(otherId, now());
  database
    .query(
      `INSERT INTO member (id, organizationId, userId, role, createdAt)
       VALUES ('other-member', ?, ?, 'owner', ?)`,
    )
    .run(otherId, userId, now());
  database
    .query(`UPDATE user SET defaultOrganizationId = ? WHERE id = ?`)
    .run(otherId, userId);
  return otherId;
}

function sendMcp(
  bindings: Bindings,
  executionContext: ExecutionContext,
  token: string | undefined,
  message: unknown,
  headers: Record<string, string>,
) {
  return app.request(
    "/mcp",
    {
      body: JSON.stringify(message),
      headers: {
        ...mcpHeaders(),
        ...(isModern(message) ? { "MCP-Protocol-Version": modernVersion } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      method: "POST",
    },
    bindings,
    executionContext,
  );
}

export function legacyInitialize() {
  return {
    id: 1,
    jsonrpc: "2.0",
    method: "initialize",
    params: {
      capabilities: {},
      clientInfo: { name: "test-client", version: "1.0.0" },
      protocolVersion: "2025-06-18",
    },
  };
}

export function modernRequest(method: string, params: Record<string, unknown>) {
  return {
    id: crypto.randomUUID(),
    jsonrpc: "2.0",
    method,
    params: {
      ...params,
      _meta: {
        "io.modelcontextprotocol/clientCapabilities": {},
        "io.modelcontextprotocol/clientInfo": {
          name: "test-client",
          version: "1.0.0",
        },
        "io.modelcontextprotocol/protocolVersion": modernVersion,
      },
    },
  };
}

export function mcpHeaders(): Record<string, string> {
  return {
    Accept: "application/json, text/event-stream",
    "Content-Type": "application/json",
  };
}

function isModern(message: unknown) {
  const params = (message as { params?: { _meta?: unknown } }).params;
  return params?._meta !== undefined;
}

/** Reads a JSON-RPC result from a JSON or single-event SSE response. */
export async function rpcResult<T>(response: Response): Promise<T> {
  const message = await rpcMessage<T>(response);
  expect(message.error).toBeUndefined();
  return message.result as T;
}

export async function rpcMessage<T = unknown>(response: Response) {
  const text = await response.text();
  expect({ status: response.status, text }).toMatchObject({ status: 200 });
  const payload = response.headers
    .get("content-type")
    ?.startsWith("text/event-stream")
    ? (text
        .split("\n")
        .filter((line) => line.startsWith("data: "))
        .map((line) => line.slice(6))
        .at(-1) ?? "")
    : text;
  return JSON.parse(payload) as { error?: unknown; result?: T };
}

export function now() {
  return new Date().toISOString();
}
