import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { prepareStagingApi } from "../deploy/prepareStagingApi";

const repo = resolve(import.meta.dir, "../..");
const realFetch = globalThis.fetch;
const environment = {
  CLOUDFLARE_ACCOUNT_ID: "fixture-account",
  CLOUDFLARE_API_TOKEN: "fixture-token",
  STAGING_STRIPE_PRO_PRICE_ID: "price_fixture",
};
let root: string;
let savedEnvironment: NodeJS.ProcessEnv;

beforeEach(async () => {
  savedEnvironment = { ...process.env };
  Object.assign(process.env, environment);
  root = await mkdtemp(join(tmpdir(), "balebase-staging-api-"));
  await mkdir(join(root, "packages/api/migrations"), { recursive: true });
  await copyFile(
    join(repo, "packages/api/wrangler.jsonc"),
    join(root, "packages/api/wrangler.jsonc"),
  );
  for (const name of ["0001_first.sql", "0002_second.sql"])
    await writeFile(join(root, "packages/api/migrations", name), "");
});

afterEach(async () => {
  globalThis.fetch = realFetch;
  for (const name of Object.keys(environment)) delete process.env[name];
  Object.assign(process.env, savedEnvironment);
  await rm(root, { recursive: true, force: true });
});

const live = {
  owner: "balebase-api-staging",
  databaseId: "staging-id",
  databaseIdField: "database_id",
  databaseName: "balebase-db-staging",
  bucket: "balebase-objects-staging",
  extraBindings: [] as { type: string; name: string; bucket_name: string }[],
  applied: ["0001_first.sql", "0002_second.sql"],
};

/** Answers Cloudflare's API for one live state and records each request. */
function cloudflare(state: Partial<typeof live> = {}) {
  const current = { ...live, ...state };
  const requests: string[] = [];
  const results: Record<string, unknown> = {
    "workers/domains": [
      { hostname: "api.balebase.com", service: "balebase-api" },
      { hostname: "api-staging.balebase.com", service: current.owner },
    ],
    "workers/scripts/balebase-api-staging/settings": {
      bindings: [
        {
          type: "d1",
          name: "DB",
          [current.databaseIdField]: current.databaseId,
        },
        { type: "r2_bucket", name: "STORAGE", bucket_name: current.bucket },
        ...current.extraBindings,
      ],
    },
    [`d1/database/${current.databaseId}`]: { name: current.databaseName },
    [`d1/database/${current.databaseId}/query`]: [
      { results: current.applied.map((name) => ({ name })) },
    ],
  };
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const path = input.split("/accounts/fixture-account/")[1] ?? "";
    requests.push(`${init?.method ?? "GET"} ${path} ${init?.body ?? ""}`);
    return Response.json({ success: path in results, result: results[path] });
  }) as typeof fetch;
  return requests;
}

const written = () =>
  Bun.file(join(root, "packages/api/wrangler.staging.jsonc"));

test("the config keeps the live staging Worker's own database and bucket", async () => {
  const requests = cloudflare({ applied: ["0001_first.sql"] });
  expect(await prepareStagingApi(root)).toEqual(["0002_second.sql"]);
  expect(await written().json()).toMatchObject({
    name: "balebase-api-staging",
    vars: { BETTER_AUTH_URL: "https://api-staging.balebase.com" },
    d1_databases: [
      { database_id: "staging-id", database_name: "balebase-db-staging" },
    ],
    r2_buckets: [{ bucket_name: "balebase-objects-staging" }],
  });
  // Its one POST only reads which migrations staging has.
  expect(requests.filter((request) => !request.startsWith("GET "))).toEqual([
    'POST d1/database/staging-id/query {"sql":"SELECT name FROM d1_migrations"}',
  ]);
});

test("Cloudflare may name the database ID either way", async () => {
  cloudflare({ databaseIdField: "id" });
  expect(await prepareStagingApi(root)).toEqual([]);
});

test.each<[string, Partial<typeof live>, string]>([
  [
    "a domain served by production",
    { owner: "balebase-api" },
    "must already belong",
  ],
  [
    "production's database",
    { databaseId: "c661323d-a9f3-4658-9001-59591cea9208" },
    "not bound to staging",
  ],
  [
    "a database without a staging name",
    { databaseName: "balebase-db" },
    "not bound to staging",
  ],
  [
    "production's bucket",
    { bucket: "balebase-objects" },
    "not bound to staging",
  ],
  ["a Worker without a database", { databaseId: "" }, "must have one D1"],
  [
    "a second bucket",
    {
      extraBindings: [
        { type: "r2_bucket", name: "OTHER", bucket_name: "balebase-objects" },
      ],
    },
    "must have one D1",
  ],
])(
  "%s stops the deploy before a config is written",
  async (_, state, message) => {
    cloudflare(state);
    await expect(prepareStagingApi(root)).rejects.toThrow(message);
    expect(await written().exists()).toBe(false);
  },
);

test.each<[Response, string]>([
  [
    Response.json(
      { success: false, errors: [{ message: "Authentication error" }] },
      { status: 403 },
    ),
    "workers/domains (403, Authentication error)",
  ],
  [
    new Response("<html>Bad gateway</html>", { status: 502 }),
    "workers/domains (502)",
  ],
])(
  "a failed Cloudflare request %# names its status",
  async (response, message) => {
    globalThis.fetch = (async () => response) as unknown as typeof fetch;
    await expect(prepareStagingApi(root)).rejects.toThrow(message);
    expect(await written().exists()).toBe(false);
  },
);

const stub = `#!/usr/bin/env bash
if [[ "$*" == *"secret put"* ]]; then cat >/dev/null; fi
if [[ "\${0##*/}" == git ]]; then printf '%s' "\${MOCK_CHANGES:-}"; exit 0; fi
printf '%s %s token=%s\\n' "\${0##*/}" "$*" "\${CLOUDFLARE_API_TOKEN:-}" >> "$MOCK_LOG"
if [[ "$*" == "\${MOCK_FAIL:-none}" ]]; then exit 1; fi
`;

async function runLane(
  env: Record<string, string> = {},
  stripeKey = "sk_test_fixture",
) {
  for (const directory of [
    "scripts/deploy",
    "scripts/lib",
    ".secrets/staging",
    "bin",
  ])
    await mkdir(join(root, directory), { recursive: true });
  for (const script of [
    "deploy/deployStagingApi.sh",
    "lib/cloudflareEnv.sh",
    "lib/workerDeploy.sh",
  ])
    await copyFile(
      join(repo, "scripts", script),
      join(root, "scripts", script),
    );
  await writeFile(
    join(root, "scripts/deploy/verifyDeployment.sh"),
    'printf "verify %s\\n" "$DEPLOY_TIER" >> "$MOCK_LOG"\n',
  );
  await writeFile(
    join(root, ".secrets/staging/app.env"),
    `TF_VAR_cloudflare_api_token=staging-token
TF_VAR_cloudflare_account_id=staging-account
BETTER_AUTH_SECRET=fixture
PLAID_CLIENT_ID=fixture
PLAID_SECRET=fixture
PLAID_TOKEN_ENCRYPTION_KEY=fixture
STRIPE_SECRET_KEY=${stripeKey}
STRIPE_WEBHOOK_SECRET=whsec_fixture
STAGING_STRIPE_PRO_PRICE_ID=price_fixture
`,
  );
  for (const command of ["bun", "bunx", "git", "terraform"]) {
    await writeFile(join(root, "bin", command), stub);
    await chmod(join(root, "bin", command), 0o700);
  }
  const log = join(root, "commands.log");
  await writeFile(log, "");
  const { PATH: executablePath } = process.env;
  const child = Bun.spawn(
    ["/bin/bash", join(root, "scripts/deploy/deployStagingApi.sh")],
    {
      env: {
        ...process.env,
        PATH: `${join(root, "bin")}:${executablePath}`,
        MOCK_LOG: log,
        // Neither may redirect the lane or approve anything in it.
        TF_VAR_cloudflare_api_token: "production-token",
        AUTO_APPROVE: "1",
        // `DRY_RUN=1 bun run deploy` runs these tests too.
        DRY_RUN: "0",
        ...env,
      },
      stdout: "ignore",
      stderr: "pipe",
    },
  );
  const [code, stderr] = await Promise.all([
    child.exited,
    new Response(child.stderr).text(),
  ]);
  const commands = (await readFile(log, "utf8"))
    .trim()
    .replaceAll(root, "")
    .split("\n")
    .filter(Boolean);
  // Whatever the outcome: no Terraform, no production config or credentials.
  for (const command of commands)
    expect(command).not.toMatch(/terraform|wrangler\.jsonc|production-token/);
  return { code, stderr, commands };
}

const prepared = [
  "bun scripts/deploy/prepareStagingApi.ts token=staging-token",
  "bun --bun run --cwd /packages/api deploy staging --check token=staging-token",
];
const publish =
  "bun --bun run --cwd /packages/api deploy staging token=staging-token";
const config = "--config /packages/api/wrangler.staging.jsonc";

test("the staging API lane migrates, updates secrets, publishes, and verifies", async () => {
  const { code, commands } = await runLane();
  expect(code).toBe(0);
  expect(commands).toEqual([
    ...prepared,
    `bunx --bun --no-install wrangler d1 migrations apply DB --remote ${config} token=staging-token`,
    ...[
      "BETTER_AUTH_SECRET",
      "PLAID_CLIENT_ID",
      "PLAID_SECRET",
      "PLAID_TOKEN_ENCRYPTION_KEY",
      "STRIPE_SECRET_KEY",
      "STRIPE_WEBHOOK_SECRET",
    ].map(
      (name) =>
        `bunx --bun --no-install wrangler secret put ${name} ${config} token=staging-token`,
    ),
    publish,
    "verify staging",
  ]);
});

test("a dry run of the staging API lane only checks and packages", async () => {
  const { code, commands } = await runLane({
    DRY_RUN: "1",
    MOCK_CHANGES: " M file",
  });
  expect(code).toBe(0);
  expect(commands).toEqual([...prepared, publish]);
});

test("the staging API lane refuses local changes, live keys, and wrong resources", async () => {
  const changed = await runLane({ MOCK_CHANGES: " M file" });
  expect(changed.code).not.toBe(0);
  expect(changed.stderr).toContain("local changes");
  expect(changed.commands).toEqual([]);

  const live = await runLane({}, "sk_live_fixture");
  expect(live.code).not.toBe(0);
  expect(live.stderr).toContain("test-mode");
  expect(live.commands).toEqual([]);

  const refused = await runLane({
    MOCK_FAIL: "scripts/deploy/prepareStagingApi.ts",
  });
  expect(refused.code).not.toBe(0);
  expect(refused.commands).toEqual(prepared.slice(0, 1));
});
