import { readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { cloudflareResult, type WorkerDomain } from "../lib/cloudflareApi";
import {
  createStagingApiConfig,
  type StagingResources,
  type WorkerConfig,
  workerConfig,
} from "./createStagingConfigs";

const worker = "balebase-api-staging";
const hostname = "api-staging.balebase.com";

interface Binding {
  type: string;
  name: string;
  database_id?: string;
  id?: string;
  bucket_name?: string;
}

/**
 * The database and bucket the live staging Worker already uses. Production
 * shares the Cloudflare account, so its resources are refused by ID and name.
 */
async function stagingResources(
  production: WorkerConfig,
): Promise<StagingResources> {
  const domains = await cloudflareResult<WorkerDomain[]>("workers/domains");
  const owners = domains.filter((domain) => domain.hostname === hostname);
  if (owners.length !== 1 || owners[0]?.service !== worker)
    throw new Error(
      `Staging domain must already belong to ${worker}: ${hostname}`,
    );

  const { bindings } = await cloudflareResult<{ bindings: Binding[] }>(
    `workers/scripts/${worker}/settings`,
  );
  const databases = bindings.filter(({ type }) => type === "d1");
  const buckets = bindings.filter(({ type }) => type === "r2_bucket");
  // Cloudflare has returned the ID under either name (verifyInboundEmail.sh).
  const databaseId = databases[0]?.database_id ?? databases[0]?.id;
  const bucketName = buckets[0]?.bucket_name;
  if (
    databases.length !== 1 ||
    buckets.length !== 1 ||
    !databaseId ||
    !bucketName
  )
    throw new Error(`${worker} must have one D1 database and one R2 bucket`);
  const { name: databaseName } = await cloudflareResult<{ name: string }>(
    `d1/database/${databaseId}`,
  );

  if (
    !databaseName.endsWith("-staging") ||
    !bucketName.endsWith("-staging") ||
    production.d1_databases?.some((db) => db.database_id === databaseId) ||
    production.r2_buckets?.some((bucket) => bucket.bucket_name === bucketName)
  )
    throw new Error(
      `${worker} is not bound to staging resources: ${databaseName}, ${bucketName}`,
    );
  return { databaseId, databaseName, bucketName };
}

async function pendingMigrations(root: string, databaseId: string) {
  const [applied] = await cloudflareResult<{ results: { name: string }[] }[]>(
    `d1/database/${databaseId}/query`,
    {
      method: "POST",
      body: JSON.stringify({ sql: "SELECT name FROM d1_migrations" }),
    },
  );
  if (!applied) throw new Error("Could not read staging's applied migrations");
  const names = new Set(applied.results.map(({ name }) => name));
  const files = await readdir(resolve(root, "packages/api/migrations"));
  return files.filter((file) => file.endsWith(".sql") && !names.has(file));
}

/** Writes the staging API's Wrangler config for its existing resources. */
export async function prepareStagingApi(root: string) {
  const api = await workerConfig(root, "api");
  const resources = await stagingResources(api);
  const pending = await pendingMigrations(root, resources.databaseId);
  await createStagingApiConfig(root, api, resources);
  console.log(
    `Pending staging migrations: ${pending.sort().join(", ") || "none"}`,
  );
  return pending;
}

if (import.meta.main)
  await prepareStagingApi(resolve(import.meta.dir, "../.."));
