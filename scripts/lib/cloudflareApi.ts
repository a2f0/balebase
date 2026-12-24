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
  // An error page from the edge is not JSON; its status still says enough.
  const body = (await response.json().catch(() => ({}))) as {
    success?: boolean;
    result?: T;
    errors?: { message?: string }[];
  };
  if (!response.ok || !body.success || !body.result) {
    const reasons = body.errors?.map(({ message }) => message).join("; ");
    throw new Error(
      `Cloudflare API request failed: ${path} (${response.status}${reasons ? `, ${reasons}` : ""})`,
    );
  }
  return body.result;
}
