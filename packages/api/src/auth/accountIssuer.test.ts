// The fixed `account.issuer` default (auth.ts): who may set it, who may see
// it, and the sign-in methods it is right for.

import { expect, test } from "bun:test";
import {
  CookieJar,
  createFixture,
  email,
  get,
  originalPassword,
  post,
  signUpPerson,
} from "../testing/authFixture";

const passwordIssuer = "local:credential";

type Fixture = Awaited<ReturnType<typeof createFixture>>;

function storedAccounts({ database }: Fixture) {
  return database.query("SELECT issuer, providerId FROM account").all();
}

/** Every key and string in a JSON value. */
function contents(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, item]) => [
    key,
    ...contents(item),
  ]);
}

test("passwords are the only way to sign in", async () => {
  const { auth } = await createFixture();
  const context = await auth.$context;

  // Accounts from any other method would get the password issuer. Before
  // adding a provider, or a plugin that creates accounts, drop the column as
  // docs/dependency-upgrades.md describes. Only then change this test.
  expect(context.socialProviders.map(({ id }) => id)).toEqual([]);
  expect(context.options.plugins.map(({ id }) => id)).toEqual([
    "admin",
    "two-factor",
    "multi-session",
    "organization",
    "organization-activity",
  ]);
});

test("a client cannot choose the issuer", async () => {
  const fixture = await createFixture();
  const issuer = "https://issuer.test";
  const cookies = new CookieJar();
  const send = async (path: string, body: Record<string, unknown>) => {
    const response = await post(
      fixture.auth,
      path,
      { ...body, account: { issuer }, issuer },
      cookies.header(),
    );
    cookies.absorb(response);
    // Each request must succeed, or it would prove nothing.
    expect([path, response.status]).toEqual([path, 200]);
    expect(storedAccounts(fixture)).toEqual([
      { issuer: passwordIssuer, providerId: "credential" },
    ]);
  };

  await send("/sign-up/email", {
    email,
    name: "Example Person",
    password: originalPassword,
    termsAccepted: true,
  });
  await send("/sign-in/email", { email, password: originalPassword });
  await send("/update-user", { name: "Renamed Person" });
  await send("/change-password", {
    currentPassword: originalPassword,
    newPassword: "new correct horse battery staple",
  });
});

test("no response returns the issuer", async () => {
  const fixture = await createFixture();
  const { cookie, organizationId } = await signUpPerson(
    fixture,
    email,
    "Example Person",
  );
  const responses = {
    signUp: await post(fixture.auth, "/sign-up/email", {
      email: "other@example.com",
      name: "Other Person",
      password: originalPassword,
      termsAccepted: true,
    }),
    signIn: await post(fixture.auth, "/sign-in/email", {
      email: "other@example.com",
      password: originalPassword,
    }),
    session: await get(fixture.auth, "/get-session", cookie),
    sessions: await get(fixture.auth, "/list-sessions", cookie),
    deviceSessions: await get(
      fixture.auth,
      "/multi-session/list-device-sessions",
      cookie,
    ),
    accounts: await get(fixture.auth, "/list-accounts", cookie),
    organization: await get(
      fixture.auth,
      `/organization/get-full-organization?organizationId=${organizationId}`,
      cookie,
    ),
    passwordChange: await post(
      fixture.auth,
      "/change-password",
      {
        currentPassword: originalPassword,
        newPassword: "new correct horse battery staple",
      },
      cookie,
    ),
  };

  for (const [name, response] of Object.entries(responses)) {
    expect([name, response.status]).toEqual([name, 200]);
    const found = contents(await response.json());
    expect(found.length).toBeGreaterThan(0);
    expect(found).not.toContain("issuer");
    expect(found).not.toContain(passwordIssuer);
  }
});
