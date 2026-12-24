export interface WorkerDomain {
  hostname: string;
  service: string;
}

/** Calls the account's Cloudflare API with the loaded tier's credentials. */
export async function cloudflareResult<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } =
    process.env;
  if (!account || !token)
    throw new Error("Cloudflare credentials are required");
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${account}/${path}`,
    {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(10_000),
    },
  );
  const body = (await response.json()) as { success?: boolean; result?: T };
  if (!response.ok || !body.success || !body.result)
    throw new Error(`Cloudflare API request failed: ${path}`);
  return body.result;
}
