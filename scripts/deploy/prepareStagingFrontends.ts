import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { cloudflareResult, type WorkerDomain } from "../lib/cloudflareApi";
import { parseJsoncObject } from "../lib/parseJsonc";

interface FrontendConfig extends Record<string, unknown> {
  name?: unknown;
  assets?: unknown;
}
const frontends = [
  {
    package: "app-web",
    worker: "balebase-client",
    hostname: "app-staging.balebase.com",
  },
  {
    package: "website",
    worker: "balebase-website",
    hostname: "website-staging.balebase.com",
  },
];

export async function prepareStagingFrontends(
  root: string,
  domains: WorkerDomain[],
) {
  const configs = await Promise.all(
    frontends.map(async (frontend) => {
      const name = `${frontend.worker}-staging`;
      const matches = domains.filter(
        (domain) => domain.hostname === frontend.hostname,
      );
      if (matches.length !== 1 || matches[0]?.service !== name) {
        throw new Error(
          `Staging domain must already belong to ${name}: ${frontend.hostname}`,
        );
      }
      const file = resolve(
        root,
        "packages",
        frontend.package,
        "wrangler.jsonc",
      );
      const config: FrontendConfig | undefined = parseJsoncObject(
        await readFile(file, "utf8"),
      );
      if (!config) throw new Error(`Invalid JSONC: ${file}`);
      const allowed = new Set([
        "$schema",
        "name",
        "compatibility_date",
        "workers_dev",
        "preview_urls",
        "assets",
      ]);
      if (
        config.name !== frontend.worker ||
        Object.keys(config).some((key) => !allowed.has(key))
      ) {
        throw new Error(
          `Expected asset-only frontend config for ${frontend.worker}`,
        );
      }
      const assets = config.assets as { directory?: unknown } | undefined;
      if (assets?.directory !== "./dist")
        throw new Error(`Unexpected assets for ${frontend.worker}`);
      return { frontend, config: { ...config, name } };
    }),
  );
  for (const { frontend, config } of configs) {
    const file = resolve(
      root,
      "packages",
      frontend.package,
      "wrangler.staging.jsonc",
    );
    await writeFile(file, `${JSON.stringify(config, null, 2)}\n`, {
      mode: 0o600,
    });
    console.log(`Prepared ${config.name} for ${frontend.hostname}`);
  }
}

if (import.meta.main) {
  await prepareStagingFrontends(
    resolve(import.meta.dir, "../.."),
    await cloudflareResult<WorkerDomain[]>("workers/domains"),
  );
}
