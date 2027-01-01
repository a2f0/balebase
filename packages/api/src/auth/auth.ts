import { productName } from "@balebase/ui/brand";
import {
  APIError,
  betterAuth,
  type GenericEndpointContext,
  type Session,
  type User,
} from "better-auth";
import {
  admin,
  multiSession,
  organization,
  twoFactor,
} from "better-auth/plugins";
import { organizationPlanLimits } from "../billing/billingEntitlements";
import { syncOrganizationSeats } from "../billing/billingSeats";
import {
  assignAcceptedInvitationRequirements,
  assignRenewedInvitationRequirements,
} from "../employeeForms/invitationRequirements";
import { groupCreatedActivity } from "../organizations/groupActivity";
import { sendMail } from "../shared/mailSender";
import type { Bindings } from "../types";
import { organizationActivity } from "./organizationActivity";

type WaitUntil = (promise: Promise<unknown>) => void;
type AuthUserRecord = User &
  Record<string, unknown> & { termsAccepted?: unknown };

const termsVersion = "2026-08-23";
const userAdditionalFields = {
  defaultOrganizationId: {
    input: false,
    references: { field: "id", model: "organization" },
    required: false,
    type: "string",
  },
  // Set on the account page; Finance's payee forms read it from the session.
  financeCategorizesAtOnce: {
    defaultValue: true,
    input: false,
    required: false,
    type: "boolean",
  },
  // Set on the account page; Finance's transactions read it from the session.
  financeOpensByPayee: {
    defaultValue: false,
    input: false,
    required: false,
    type: "boolean",
  },
  // Set on the account page; Finance's period filter starts from it.
  financeOpensPeriod: {
    defaultValue: "allTime",
    input: false,
    required: false,
    type: "string",
  },
  // Set on the account page; the app's sidebar reads it from the session.
  financeOpensUncategorized: {
    defaultValue: false,
    input: false,
    required: false,
    type: "boolean",
  },
  // Stamped by requireAuth; returned so root admins see it when listing users.
  lastActiveAt: {
    input: false,
    required: false,
    type: "date",
  },
  termsAccepted: {
    required: false,
    returned: false,
    type: "boolean",
  },
  termsAcceptedAt: {
    input: false,
    required: false,
    returned: false,
    type: "date",
  },
  termsVersion: {
    input: false,
    required: false,
    returned: false,
    type: "string",
  },
} as const;

// Better Auth 1.7.0 to 1.7.2 required `account.issuer`; later releases never
// write it, but the column is still NOT NULL. This is the value 1.7.2 stored
// for passwords, so either version can sign in every account. It is wrong for
// any other sign-in method: drop the column before adding one.
const accountAdditionalFields = {
  issuer: {
    defaultValue: "local:credential",
    input: false,
    required: true,
    returned: false,
    type: "string",
  },
} as const;

const sessionAdditionalFields = {
  twoFactorVerified: {
    defaultValue: false,
    input: false,
    required: true,
    type: "boolean",
  },
} as const;

// Platform roles change only through the guarded, recorded Users page routes
// or `auth:set-role`. These admin endpoints would let any admin set roles,
// including their own, with no history.
const roleChangePaths = [
  "/admin/set-role",
  "/admin/update-user",
  "/admin/create-user",
];

// Balebase has no screen for these. Each would change another person's account
// (password, ban, sessions, deletion) or act as them with no history, and
// remove-user would bypass the recorded deletion queue. Add a guarded,
// recorded /api/admin/users route before offering any of them.
const accountChangePaths = [
  "/admin/set-user-password",
  "/admin/ban-user",
  "/admin/unban-user",
  "/admin/revoke-user-session",
  "/admin/revoke-user-sessions",
  "/admin/remove-user",
  "/admin/impersonate-user",
  "/admin/stop-impersonating",
];

// Groups (Better Auth teams) change only through the recorded
// /api/organization-groups routes. These would grant and revoke group access,
// including Finance, with no history. Listing teams stays available.
const groupChangePaths = [
  "/organization/create-team",
  "/organization/update-team",
  "/organization/remove-team",
  "/organization/add-team-member",
  "/organization/remove-team-member",
];

const disabledPaths = [
  ...roleChangePaths,
  ...accountChangePaths,
  ...groupChangePaths,
];

export function createAuth(env: Bindings, waitUntil: WaitUntil) {
  return betterAuth({
    account: { additionalFields: accountAdditionalFields },
    advanced: {
      database: { generateId: "uuid" },
      ipAddress: {
        ipAddressHeaders: ["cf-connecting-ip", "x-forwarded-for"],
      },
    },
    baseURL: env.BETTER_AUTH_URL,
    database: env.DB,
    databaseHooks: authDatabaseHooks(env),
    disabledPaths,
    emailAndPassword: {
      autoSignIn: false,
      customSyntheticUser: ({ coreFields, additionalFields, id }) => ({
        ...coreFields,
        role: "user",
        banned: false,
        banReason: null,
        banExpires: null,
        ...additionalFields,
        id,
      }),
      enabled: true,
      maxPasswordLength: 128,
      minPasswordLength: 12,
      resetPasswordTokenExpiresIn: 60 * 60,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        waitUntil(
          sendMail(env, {
            subject: `Reset your ${productName} password`,
            text: [
              `Hi ${user.name},`,
              "",
              `Use this link to reset your ${productName} password:`,
              url,
              "",
              "The link expires in one hour. If you did not request this, you can ignore this email.",
            ].join("\n"),
            to: user.email,
          }),
        );
      },
    },
    emailVerification: {
      expiresIn: 60 * 60,
      sendOnSignUp: true,
      sendVerificationEmail: async ({ user, url }) => {
        waitUntil(
          sendMail(env, {
            subject: `Verify your ${productName} email`,
            text: [
              `Hi ${user.name},`,
              "",
              `Verify your email address for ${productName}:`,
              url,
              "",
              "The link expires in one hour. You can still sign in before verifying.",
            ].join("\n"),
            to: user.email,
          }),
        );
      },
    },
    plugins: [
      admin({ adminRoles: ["admin"], defaultRole: "user" }),
      twoFactor({
        issuer: productName,
      }),
      multiSession({ maximumSessions: 5 }),
      configuredOrganizationPlugin(env, waitUntil),
      organizationActivity(env.DB),
    ],
    rateLimit: {
      enabled: true,
      storage: "database",
    },
    secret: env.BETTER_AUTH_SECRET,
    session: {
      additionalFields: sessionAdditionalFields,
    },
    trustedOrigins: [env.CORS_ORIGIN],
    user: {
      additionalFields: userAdditionalFields,
    },
  });
}

function authDatabaseHooks(env: Bindings) {
  return {
    session: { create: { before: prepareSession } },
    user: {
      create: {
        before: recordTermsAcceptance,
        after: (user: User, context: GenericEndpointContext | null) =>
          provisionDefaultOrganization(user, context, env.DB),
      },
      update: { before: preventTermsAcceptanceChange },
    },
  };
}

async function recordTermsAcceptance(
  user: AuthUserRecord,
  context: GenericEndpointContext | null,
) {
  if (context?.path !== "/sign-up/email") return;
  if (user.termsAccepted !== true) {
    throw new APIError("BAD_REQUEST", {
      message: "You must agree to the Terms of Service to create an account.",
    });
  }
  return {
    data: {
      termsAccepted: true,
      termsAcceptedAt: new Date(),
      termsVersion,
    },
  };
}

async function preventTermsAcceptanceChange(user: Partial<AuthUserRecord>) {
  if (!Object.hasOwn(user, "termsAccepted")) return;
  throw new APIError("BAD_REQUEST", {
    message: "Terms acceptance cannot be changed after account creation.",
  });
}

function configuredOrganizationPlugin(env: Bindings, waitUntil: WaitUntil) {
  return organization({
    allowUserToCreateOrganization: true,
    cancelPendingInvitationsOnReInvite: true,
    disableOrganizationDeletion: true,
    invitationExpiresIn: 60 * 60 * 48,
    invitationLimit: async ({ organization }) =>
      (await organizationPlanLimits(env, organization.id)).invitations,
    membershipLimit: async (_user, organization) =>
      (await organizationPlanLimits(env, organization.id)).seats,
    organizationHooks: {
      // Invitations never carry group access: accepting one would add the
      // invitee to the group with no history. Managers add people to groups
      // from Organization access once they join.
      beforeCreateInvitation: async ({ invitation }) => {
        if (invitation.teamId) {
          throw new APIError("BAD_REQUEST", {
            message: "Invitations cannot add people to groups.",
          });
        }
      },
      // Better Auth reads the invitation's groups back after this hook, so
      // clearing them here keeps an older invitation from granting access.
      beforeAcceptInvitation: async ({ invitation }) => {
        if (invitation.teamId) {
          await env.DB.prepare(
            'UPDATE invitation SET "teamId" = NULL WHERE id = ?',
          )
            .bind(invitation.id)
            .run();
        }
      },
      afterCreateInvitation: async ({ invitation, organization }) => {
        await assignRenewedInvitationRequirements(
          env.DB,
          organization.id,
          invitation.id,
          invitation.email,
        );
      },
      afterCreateOrganization: async ({ organization, user }) => {
        await updateDefaultOrganization(env.DB, user.id, organization.id);
        await createDefaultGroups(env.DB, organization.id, user.id);
      },
      afterAcceptInvitation: async ({
        invitation,
        member,
        organization,
        user,
      }) => {
        await assignAcceptedInvitationRequirements(
          env.DB,
          organization.id,
          invitation.id,
          member.id,
        );
        await updateDefaultOrganization(env.DB, user.id, organization.id);
        queueSeatSync(env, waitUntil, organization.id);
      },
      afterAddMember: async ({ organization }) => {
        queueSeatSync(env, waitUntil, organization.id);
      },
      afterRemoveMember: async ({ organization }) => {
        queueSeatSync(env, waitUntil, organization.id);
      },
    },
    sendInvitationEmail: async (data) => {
      queueInvitationEmail(env, waitUntil, data);
    },
    teams: {
      allowRemovingAllTeams: true,
      // Better Auth's default team, named after the organization, granted no
      // access and had no history; the Finance group is the starting group.
      defaultTeam: { enabled: false },
      enabled: true,
      maximumTeams: 50,
    },
  });
}

function queueSeatSync(
  env: Bindings,
  waitUntil: WaitUntil,
  organizationId: string,
) {
  waitUntil(
    syncOrganizationSeats(env, organizationId).catch((cause) => {
      console.error("Could not synchronize Stripe seat quantity.", cause);
    }),
  );
}

function queueInvitationEmail(
  env: Bindings,
  waitUntil: WaitUntil,
  data: {
    email: string;
    id: string;
    inviter: { user: { email: string; name: string } };
    organization: { name: string };
    role: string;
  },
) {
  const invitationURL = new URL("/invite", env.CORS_ORIGIN);
  invitationURL.searchParams.set("id", data.id);
  waitUntil(
    sendMail(env, {
      subject: `You're invited to ${data.organization.name}`,
      text: [
        "Hi,",
        "",
        `${data.inviter.user.name} (${data.inviter.user.email}) invited you to join ${data.organization.name} on ${productName} with the ${data.role} role.`,
        "",
        "Accept the invitation:",
        invitationURL.toString(),
        "",
        "This invitation expires in 48 hours. Sign in or create an account using this email address to accept it.",
      ].join("\n"),
      to: data.email,
    }),
  );
}

async function provisionDefaultOrganization(
  user: User,
  context: GenericEndpointContext | null,
  database: D1Database,
) {
  if (!context) {
    throw new Error(
      "An auth context is required to provision an organization.",
    );
  }

  const adapter = context.context.adapter;
  // The new person founds it; migration 0085's trigger records the creation.
  const organizationRecord = await adapter.create<
    {
      activityActorId: string;
      activityCreatedVia: "signup";
      createdAt: Date;
      name: string;
      slug: string;
    },
    { id: string }
  >({
    data: {
      activityActorId: user.id,
      activityCreatedVia: "signup",
      createdAt: new Date(),
      name: defaultOrganizationName(user.name),
      slug: `personal-${user.id.toLowerCase()}`,
    },
    model: "organization",
  });

  try {
    await adapter.create({
      data: {
        createdAt: new Date(),
        organizationId: organizationRecord.id,
        role: "owner",
        userId: user.id,
      },
      model: "member",
    });
    await adapter.update({
      model: "user",
      update: { defaultOrganizationId: organizationRecord.id },
      where: [{ field: "id", value: user.id }],
    });
    await createDefaultGroups(database, organizationRecord.id, user.id);
  } catch (error) {
    await adapter.delete({
      model: "organization",
      where: [{ field: "id", value: organizationRecord.id }],
    });
    throw error;
  }
}

/**
 * The groups every organization starts with, both built in: Finance, which
 * grants Finance, and HR, which grants Background checks. The creator joins
 * both, so they can use and hand out each feature.
 */
async function createDefaultGroups(
  database: D1Database,
  organizationId: string,
  userId: string,
) {
  const now = new Date().toISOString();
  await database.batch(
    (
      [
        { capability: "finance", kind: "finance", name: "Finance" },
        { capability: "background_checks", kind: "hr", name: "HR" },
      ] as const
    ).flatMap(({ capability, kind, name }) => {
      const groupId = crypto.randomUUID();
      return [
        database
          .prepare(
            `INSERT INTO "team"
             ("id", "name", "organizationId", "memberCount", "createdAt", "updatedAt")
             VALUES (?, ?, ?, 1, ?, ?)`,
          )
          .bind(groupId, name, organizationId, now, now),
        database
          .prepare(
            `INSERT INTO "teamMember"
             ("id", "teamId", "userId", "membershipKey", "createdAt")
             VALUES (?, ?, ?, NULL, ?)`,
          )
          .bind(crypto.randomUUID(), groupId, userId, now),
        database
          .prepare(
            `INSERT INTO "organization_group_capability"
             ("organization_id", "team_id", "capability") VALUES (?, ?, ?)`,
          )
          .bind(organizationId, groupId, capability),
        // A starting group is kept: it can change, not be deleted.
        database
          .prepare(
            `INSERT INTO organization_builtin_group (team_id, organization_id, kind)
             VALUES (?, ?, ?)`,
          )
          .bind(groupId, organizationId, kind),
        // The organization's creator grants themselves the group's access.
        groupCreatedActivity(database, {
          actorId: userId,
          groupId,
          occurredAt: now,
          organizationId,
        }),
      ];
    }),
  );
}

async function prepareSession(
  session: Session & { twoFactorVerified?: boolean },
  context: GenericEndpointContext | null,
) {
  if (!context) return;
  const user = await context.context.adapter.findOne<{
    defaultOrganizationId: string | null;
    twoFactorEnabled: boolean;
  }>({
    model: "user",
    select: ["defaultOrganizationId", "twoFactorEnabled"],
    where: [{ field: "id", value: session.userId }],
  });
  const twoFactorVerified =
    twoFactorVerificationPaths.has(context.path) ||
    (twoFactorSignInPaths.has(context.path) &&
      Boolean(user?.twoFactorEnabled)) ||
    session.twoFactorVerified === true;
  return {
    data: {
      ...session,
      ...(user?.defaultOrganizationId
        ? { activeOrganizationId: user.defaultOrganizationId }
        : {}),
      twoFactorVerified,
    },
  };
}

const twoFactorVerificationPaths = new Set([
  "/two-factor/verify-backup-code",
  "/two-factor/verify-otp",
  "/two-factor/verify-totp",
]);

const twoFactorSignInPaths = new Set([
  "/sign-in/email",
  "/sign-in/phone-number",
  "/sign-in/username",
]);

function defaultOrganizationName(userName: string) {
  const name = userName.trim();
  return name ? `${name}'s Organization` : "My Organization";
}

async function updateDefaultOrganization(
  database: D1Database,
  userId: string,
  organizationId: string,
) {
  const statement = database.prepare(
    'UPDATE "user" SET "defaultOrganizationId" = ? WHERE "id" = ? AND ("defaultOrganizationPinned" = 0 OR "defaultOrganizationId" IS NULL)',
  );
  await statement.bind(organizationId, userId).run();
}

type Auth = ReturnType<typeof createAuth>;
type BaseAuthSession = NonNullable<
  Awaited<ReturnType<Auth["api"]["getSession"]>>
>;
export type AuthSession = Omit<BaseAuthSession, "session" | "user"> & {
  session: BaseAuthSession["session"] & { twoFactorVerified: boolean };
  user: BaseAuthSession["user"] & {
    role: string;
    defaultOrganizationId?: string | null | undefined;
    twoFactorEnabled: boolean;
  };
};
