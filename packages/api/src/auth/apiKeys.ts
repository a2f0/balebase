import {
  type ApiKey,
  type ApiKeyAccess,
  apiKeysRoutes,
} from "@balebase/validators/apiKeys";
import { type Context, Hono } from "hono";
import {
  canManageOrganization,
  requireManager,
  stillManages,
} from "../organizations/organizationMembers";
import { readBody, respond } from "../shared/respond";
import type { ApiEnv, ApiKeyChannel, ApiKeyPrincipal } from "./apiEnv";
import type { AuthSession } from "./auth";

type ApiKeysContext = Context<ApiEnv>;

interface ApiKeyRow {
  access: ApiKeyAccess;
  created_at: string;
  creator_email: string;
  creator_id: string;
  creator_name: string;
  creator_role: string | null;
  expires_at: string | null;
  id: string;
  last_used_at: string | null;
  name: string;
  revoked_at: string | null;
  revoked_reason: ApiKey["revokedReason"];
  revoker_email: string | null;
  revoker_id: string | null;
  revoker_name: string | null;
  token_prefix: string;
}

interface CredentialRow {
  access: ApiKeyAccess;
  banExpires: string | number | null;
  banned: number | boolean | null;
  createdAt: string | number;
  defaultOrganizationId: string | null;
  email: string;
  emailVerified: number | boolean;
  financeCategorizesAtOnce: number | boolean;
  financeOpensByPayee: number | boolean;
  financeOpensPeriod: string;
  financeOpensUncategorized: number | boolean;
  expires_at: string | null;
  id: string;
  image: string | null;
  last_used_at: string | null;
  member_role: string | null;
  name: string;
  organization_id: string;
  revoked_at: string | null;
  twoFactorEnabled: number | boolean | null;
  two_factor_verified: number;
  updatedAt: string | number;
  user_id: string;
}

export type ApiKeyAuthentication =
  | {
      ok: true;
      principal: Omit<ApiKeyPrincipal, "channel">;
      session: AuthSession;
      /** Whether `last_used_at` is stale enough to be worth a write. */
      stale: boolean;
    }
  | { error: string; ok: false; status: 401 | 403 };

const tokenPrefix = "tlk_";
const tokenPattern = /^tlk_[0-9a-f]{64}$/;
// "tlk_" and eight hex digits: enough to tell keys apart, useless to guess.
const displayPrefixLength = 12;
const maxActiveKeys = 50;
const lastUsedPrecisionMs = 60 * 1000;
const dayMs = 24 * 60 * 60 * 1000;

/**
 * Workspace routes an API key may call. Account, billing, platform admin,
 * Better Auth, and API key management stay session-only, so a leaked key
 * cannot mint more keys, change sign-in security, or touch billing.
 */
const apiKeyRoutes: Array<{ prefix: string; writable: boolean }> = [
  { prefix: "/api/me", writable: false },
  { prefix: "/api/activity", writable: false },
  { prefix: "/api/issues", writable: true },
  { prefix: "/api/forms", writable: true },
  { prefix: "/api/businesses", writable: true },
  { prefix: "/api/contracts", writable: true },
  { prefix: "/api/employee-forms", writable: true },
  { prefix: "/api/equipment", writable: true },
  { prefix: "/api/finance", writable: true },
  { prefix: "/api/inbox", writable: true },
  { prefix: "/api/library/folders", writable: true },
  { prefix: "/api/objects", writable: true },
  { prefix: "/api/organization-groups", writable: true },
  { prefix: "/api/organization-settings/people", writable: false },
  // Read-only, so a key can name the project a form is started for.
  { prefix: "/api/projects", writable: false },
];

const safeMethods = new Set(["GET", "HEAD"]);

// MCP tools call REST routes in-process. Membership is by object identity, so
// a request from outside the Worker can never pass itself off as a tool call.
const mcpToolRequests = new WeakSet<Request>();

/** Marks a request an MCP tool is about to dispatch to a REST route. */
export function mcpToolRequest(request: Request) {
  mcpToolRequests.add(request);
  return request;
}

export function apiKeyChannel(request: Request): ApiKeyChannel {
  return mcpToolRequests.has(request) ? "mcp" : "rest";
}

/** The bearer token, when the Authorization header carries an API key. */
export function apiKeyFromHeader(header: string | undefined) {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header ?? "");
  return match?.[1]?.startsWith(tokenPrefix) ? match[1] : undefined;
}

/** Why this key may not make this request, or undefined when it may. */
export function apiKeyRouteDenial(
  path: string,
  method: string,
  access: ApiKeyAccess,
) {
  const route = apiKeyRoutes.find(
    ({ prefix }) => path === prefix || path.startsWith(`${prefix}/`),
  );
  if (!route) return "API keys cannot access this endpoint.";
  if (safeMethods.has(method)) return undefined;
  if (!route.writable) return "This endpoint is read-only for API keys.";
  return access === "write" ? undefined : "This API key is read-only.";
}

/**
 * Resolves a bearer token to its key and its creator. The creator must still
 * own or administer the organization; the organization middleware then
 * applies the same seat and two-factor rules as a session.
 */
export async function authenticateApiKey(
  database: D1Database,
  token: string,
  now: Date,
): Promise<ApiKeyAuthentication> {
  const invalid = {
    error: "Invalid API key.",
    ok: false,
    status: 401,
  } as const;
  if (!tokenPattern.test(token)) return invalid;
  const row = await database
    .prepare(
      `SELECT api_key.id, api_key.organization_id, api_key.access,
              api_key.expires_at, api_key.last_used_at, api_key.revoked_at,
              api_key.two_factor_verified,
              member.role AS member_role,
              user.id AS user_id, user.name, user.email, user.emailVerified,
              user.image, user.createdAt, user.updatedAt, user.banned,
              user.banExpires, user.twoFactorEnabled,
              user.defaultOrganizationId, user.financeOpensUncategorized,
              user.financeOpensByPayee, user.financeOpensPeriod,
              user.financeCategorizesAtOnce
       FROM organization_api_keys AS api_key
       JOIN organization ON organization.id = api_key.organization_id
       JOIN user ON user.id = api_key.created_by
       LEFT JOIN member
         ON member.organizationId = api_key.organization_id
        AND member.userId = api_key.created_by
       WHERE api_key.token_hash = ? AND organization.deletedAt IS NULL`,
    )
    .bind(await hashToken(token))
    .first<CredentialRow>();
  if (!row) return invalid;
  if (row.revoked_at) {
    return { error: "This API key has been revoked.", ok: false, status: 401 };
  }
  if (row.expires_at && Date.parse(row.expires_at) <= now.getTime()) {
    return { error: "This API key has expired.", ok: false, status: 401 };
  }
  if (!row.member_role || !canManageOrganization(row.member_role)) {
    return {
      error:
        "This API key is inactive because the person who created it no longer manages this organization.",
      ok: false,
      status: 403,
    };
  }
  if (isBanned(row, now)) {
    return {
      error: "This API key's creator is banned.",
      ok: false,
      status: 403,
    };
  }
  return {
    ok: true,
    principal: {
      access: row.access,
      id: row.id,
      organizationId: row.organization_id,
    },
    session: apiKeySession(row, now),
    stale:
      !row.last_used_at ||
      now.getTime() - Date.parse(row.last_used_at) >= lastUsedPrecisionMs,
  };
}

/** Records use at minute precision so busy keys do not write every call. */
export async function recordApiKeyUse(
  database: D1Database,
  keyId: string,
  usedAt: Date,
) {
  const threshold = new Date(usedAt.getTime() - lastUsedPrecisionMs);
  try {
    await database
      .prepare(
        `UPDATE organization_api_keys SET last_used_at = ?
         WHERE id = ? AND (last_used_at IS NULL OR last_used_at < ?)`,
      )
      .bind(usedAt.toISOString(), keyId, threshold.toISOString())
      .run();
  } catch (cause) {
    console.error("Could not record API key use.", cause);
  }
}

/**
 * The creator's identity, limited to this organization. API keys never carry
 * the platform admin role. A key counts as two-factor verified only if the
 * session that created it was, and only while its creator keeps two-factor
 * authentication enabled; otherwise a later requirement needs a new key.
 */
function apiKeySession(row: CredentialRow, now: Date): AuthSession {
  const twoFactorEnabled = Boolean(row.twoFactorEnabled);
  const twoFactorVerified = twoFactorEnabled && row.two_factor_verified === 1;
  return {
    session: {
      activeOrganizationId: row.organization_id,
      activeTeamId: null,
      createdAt: now,
      expiresAt: now,
      id: `api-key:${row.id}`,
      impersonatedBy: null,
      ipAddress: null,
      token: "",
      twoFactorVerified,
      updatedAt: now,
      userAgent: null,
      userId: row.user_id,
    },
    user: {
      banned: false,
      banExpires: null,
      banReason: null,
      createdAt: new Date(row.createdAt),
      defaultOrganizationId: row.defaultOrganizationId,
      email: row.email,
      emailVerified: Boolean(row.emailVerified),
      financeCategorizesAtOnce: Boolean(row.financeCategorizesAtOnce),
      financeOpensByPayee: Boolean(row.financeOpensByPayee),
      financeOpensPeriod: row.financeOpensPeriod,
      financeOpensUncategorized: Boolean(row.financeOpensUncategorized),
      id: row.user_id,
      image: row.image,
      name: row.name,
      role: "user",
      twoFactorEnabled,
      updatedAt: new Date(row.updatedAt),
    },
  };
}

function isBanned(row: CredentialRow, now: Date) {
  if (!row.banned) return false;
  if (row.banExpires === null) return true;
  return new Date(row.banExpires).getTime() > now.getTime();
}

const apiKeys = new Hono<ApiEnv>();

apiKeys.use("*", requireManager());

apiKeys.get("/", async (context) => {
  const result = await context.env.DB.prepare(
    `${apiKeySelect} WHERE api_key.organization_id = ?
     ORDER BY api_key.created_at DESC, api_key.id DESC`,
  )
    .bind(context.get("organizationId"))
    .all<ApiKeyRow>();
  const now = new Date();
  return respond(context, apiKeysRoutes.list, {
    apiKeys: result.results.map((row) => toApiKey(row, now)),
  });
});

apiKeys.post("/", async (context) => {
  const session = context.get("authSession");
  // A key would outlive the impersonation that created it.
  if (session.session.impersonatedBy) {
    return context.json(
      { error: "API keys cannot be created while impersonating a user." },
      403,
    );
  }
  const input = await readBody(
    context,
    apiKeysRoutes.create,
    "A name, access level, and expiration are required.",
  );
  if (input instanceof Response) return input;
  const organizationId = context.get("organizationId");
  const now = new Date();
  const id = crypto.randomUUID();
  const token = newToken();
  const expiresAt =
    input.expiresInDays === null
      ? null
      : new Date(now.getTime() + input.expiresInDays * dayMs).toISOString();
  // The limit is checked in the INSERT itself so concurrent requests cannot
  // both pass a separate count. So is the creator's role: a key made after a
  // concurrent demotion or removal would escape the revocation it makes.
  const manages = stillManages(organizationId, session.user.id);
  const inserted = await context.env.DB.prepare(
    `INSERT INTO organization_api_keys
       (id, organization_id, name, access, token_prefix, token_hash,
        created_by, created_at, two_factor_verified, expires_at)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
     WHERE (SELECT COUNT(*) FROM organization_api_keys
            WHERE organization_id = ? AND revoked_at IS NULL
              AND (expires_at IS NULL OR expires_at > ?)) < ?
       AND ${manages.sql}`,
  )
    .bind(
      id,
      organizationId,
      input.name,
      input.access,
      token.slice(0, displayPrefixLength),
      await hashToken(token),
      session.user.id,
      now.toISOString(),
      session.session.twoFactorVerified ? 1 : 0,
      expiresAt,
      organizationId,
      now.toISOString(),
      maxActiveKeys,
      ...manages.bindings,
    )
    .run();
  if (inserted.meta.changes === 0) {
    const current = await context.env.DB.prepare(
      `SELECT ${manages.sql} AS manages`,
    )
      .bind(...manages.bindings)
      .first<{ manages: number }>();
    if (!current?.manages) {
      return context.json(
        { error: "Organization manager access required." },
        403,
      );
    }
    return context.json(
      {
        error: `An organization can have at most ${maxActiveKeys} active API keys. Revoke one before creating another.`,
      },
      409,
    );
  }
  const created = await findApiKey(context.env.DB, organizationId, id);
  if (!created) throw new Error("The new API key could not be read back.");
  return respond(
    context,
    apiKeysRoutes.create,
    { apiKey: toApiKey(created, now), token },
    201,
  );
});

apiKeys.delete("/:id", async (context) => {
  const organizationId = context.get("organizationId");
  const id = context.req.param("id");
  await context.env.DB.prepare(
    `UPDATE organization_api_keys SET revoked_at = ?, revoked_by = ?
     WHERE id = ? AND organization_id = ? AND revoked_at IS NULL`,
  )
    .bind(
      new Date().toISOString(),
      context.get("authSession").user.id,
      id,
      organizationId,
    )
    .run();
  const revoked = await findApiKey(context.env.DB, organizationId, id);
  if (!revoked) return notFound(context);
  return respond(context, apiKeysRoutes.revoke, {
    apiKey: toApiKey(revoked, new Date()),
  });
});

const apiKeySelect = `
  SELECT api_key.id, api_key.name, api_key.access, api_key.token_prefix,
         api_key.created_at, api_key.expires_at, api_key.last_used_at,
         api_key.revoked_at, api_key.revoked_reason,
         creator.id AS creator_id, creator.name AS creator_name,
         creator.email AS creator_email, creator_member.role AS creator_role,
         revoker.id AS revoker_id, revoker.name AS revoker_name,
         revoker.email AS revoker_email
  FROM organization_api_keys AS api_key
  JOIN user AS creator ON creator.id = api_key.created_by
  LEFT JOIN member AS creator_member
    ON creator_member.organizationId = api_key.organization_id
   AND creator_member.userId = api_key.created_by
  LEFT JOIN user AS revoker ON revoker.id = api_key.revoked_by`;

function findApiKey(database: D1Database, organizationId: string, id: string) {
  return database
    .prepare(
      `${apiKeySelect} WHERE api_key.organization_id = ? AND api_key.id = ?`,
    )
    .bind(organizationId, id)
    .first<ApiKeyRow>();
}

function toApiKey(row: ApiKeyRow, now: Date): ApiKey {
  return {
    access: row.access,
    createdAt: row.created_at,
    createdBy: {
      email: row.creator_email,
      id: row.creator_id,
      name: row.creator_name,
    },
    expiresAt: row.expires_at,
    id: row.id,
    lastUsedAt: row.last_used_at,
    name: row.name,
    prefix: row.token_prefix,
    revokedAt: row.revoked_at,
    revokedReason: row.revoked_reason,
    revokedBy: row.revoker_id
      ? {
          email: row.revoker_email ?? "",
          id: row.revoker_id,
          name: row.revoker_name ?? "",
        }
      : null,
    status: apiKeyStatus(row, now),
  };
}

function apiKeyStatus(row: ApiKeyRow, now: Date): ApiKey["status"] {
  if (row.revoked_at) return "revoked";
  if (row.expires_at && Date.parse(row.expires_at) <= now.getTime()) {
    return "expired";
  }
  if (!row.creator_role || !canManageOrganization(row.creator_role)) {
    return "inactive";
  }
  return "active";
}

function newToken() {
  return `${tokenPrefix}${hex(crypto.getRandomValues(new Uint8Array(32)))}`;
}

async function hashToken(token: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );
  return hex(new Uint8Array(digest));
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

function notFound(context: ApiKeysContext) {
  return context.json({ error: "API key not found." }, 404);
}

export { apiKeys };
