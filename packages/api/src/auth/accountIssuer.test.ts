// The fixed `account.issuer` default (auth.ts): who may set it, who may see
// it, and the sign-in methods it is right for.

import { expect, test } from "bun:test";
import {
  baseURL,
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
  await post(fixture.auth, "/sign-up/email", {
    account: { issuer },
    email,
    issuer,
    name: "Example Person",
    password: originalPassword,
    termsAccepted: true,
  });
  const cookies = new CookieJar();
  cookies.absorb(
    await post(fixture.auth, "/sign-in/email", {
      email,
      issuer,
      password: originalPassword,
    }),
  );
  await post(
    fixture.auth,
    "/update-user",
    { issuer, name: "Renamed Person" },
    cookies.header(),
  );
  await post(
    fixture.auth,
    "/change-password",
    {
      currentPassword: originalPassword,
      issuer,
      newPassword: "new correct horse battery staple",
    },
    cookies.header(),
  );

  expect(storedAccounts(fixture)).toEqual([
    { issuer: passwordIssuer, providerId: "credential" },
  ]);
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

test("a verification link works only for the account it was sent to", async () => {
  const fixture = await createFixture();
  const signUp = () =>
    post(fixture.auth, "/sign-up/email", {
      email,
      name: "Example Person",
      password: originalPassword,
      termsAccepted: true,
    });
  const links = () =>
    fixture.messages.flatMap(
      ({ text }) => text?.match(/https:\S+verify-email\S+/)?.[0] ?? [],
    );
  const verified = () =>
    fixture.database
      .query(
        "SELECT email, emailVerified FROM user WHERE name = 'Example Person' ORDER BY email",
      )
      .all();
  const open = (link = "") =>
    get(fixture.auth, link.replace(`${baseURL}/api/auth`, ""), null);

  await signUp();
  fixture.database
    .query("UPDATE user SET email = 'moved@example.com' WHERE email = ?")
    .run(email);
  await signUp();
  await Promise.all(fixture.pending);
  const [earlier, current] = links();
  await open(earlier);
  expect(verified()).toEqual([
    { email: "moved@example.com", emailVerified: 0 },
    { email, emailVerified: 0 },
  ]);
  await open(current);
  expect(verified()).toEqual([
    { email: "moved@example.com", emailVerified: 0 },
    { email, emailVerified: 1 },
  ]);
});
