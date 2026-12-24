import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseJsoncObject } from "../lib/parseJsonc";

const required = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required for staging.`);
  return value;
};

export interface WorkerConfig extends Record<string, unknown> {
  name?: string;
  vars?: Record<string, unknown>;
  d1_databases?: {
    binding: string;
    database_name: string;
    database_id: string;
    migrations_dir: string;
  }[];
  r2_buckets?: { binding: string; bucket_name: string }[];
  triggers?: unknown;
  queues?: {
    producers: { binding: string; queue: string }[];
    consumers: { queue: string; [key: string]: unknown }[];
  };
}

export async function workerConfig(
  root: string,
  app: string,
): Promise<WorkerConfig> {
  const source = resolve(root, "packages", app, "wrangler.jsonc");
  const parsed = parseJsoncObject(await readFile(source, "utf8"));
  if (!parsed) throw new Error(`Could not parse ${source}`);
  return parsed as WorkerConfig;
}

async function save(root: string, app: string, value: WorkerConfig) {
  const path = resolve(root, "packages", app, "wrangler.staging.jsonc");
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  console.log(`Created ${path}`);
}

export interface StagingResources {
  databaseId: string;
  databaseName: string;
  bucketName: string;
}

/** Turns production's API config into staging's and writes it. */
export async function createStagingApiConfig(
  root: string,
  api: WorkerConfig,
  resources: StagingResources,
) {
  api.name = "balebase-api-staging";
  api.vars = {
    ...api.vars,
    BETTER_AUTH_URL: "https://api-staging.balebase.com",
    CORS_ORIGIN: "https://app-staging.balebase.com",
    CHECKR_ENV: "staging",
    INBOUND_EMAIL_DOMAIN: "inbox-staging.balebase.com",
    PLAID_ENV: "sandbox",
    PLAID_REDIRECT_URI: "https://app-staging.balebase.com/finance",
    // Sandbox connections are free.
    PLAID_TRANSACTIONS_MONTHLY_USD: "0",
    STRIPE_PORTAL_CONFIGURATION_ID:
      Reflect.get(process.env, "STAGING_STRIPE_PORTAL_CONFIGURATION_ID") ?? "",
    STRIPE_PRO_LEGACY_PRICE_IDS: "",
    STRIPE_PRO_PRICE_ID: required("STAGING_STRIPE_PRO_PRICE_ID"),
    STRIPE_PUBLISHABLE_KEY:
      Reflect.get(process.env, "STAGING_STRIPE_PUBLISHABLE_KEY") ?? "",
  };
  api.d1_databases = [
    {
      binding: "DB",
      database_name: resources.databaseName,
      database_id: resources.databaseId,
      migrations_dir: "migrations",
    },
  ];
  api.r2_buckets = [{ binding: "STORAGE", bucket_name: resources.bucketName }];
  // Staging keeps production's Cron Triggers: maintenance follows the schedules
  // saved in staging's own D1 database, and its queue is the sandbox one below.
  if (api.queues) {
    for (const queue of [...api.queues.producers, ...api.queues.consumers]) {
      queue.queue = "balebase-api-staging-finance-sync";
    }
  }
  await save(root, "api", api);
}

if (import.meta.main) {
  const root = resolve(import.meta.dir, "../..");
  await createStagingApiConfig(root, await workerConfig(root, "api"), {
    databaseId: required("STAGING_D1_DATABASE_ID"),
    databaseName: required("STAGING_D1_DATABASE_NAME"),
    bucketName: required("STAGING_R2_BUCKET_NAME"),
  });
  const client = await workerConfig(root, "app-web");
  client.name = "balebase-client-staging";
  await save(root, "app-web", client);

  const website = await workerConfig(root, "website");
  website.name = "balebase-website-staging";
  await save(root, "website", website);
}
