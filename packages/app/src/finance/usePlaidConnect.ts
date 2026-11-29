import { errorMessage, refused } from "@balebase/client-sdk";
import type { FinanceConnection } from "@balebase/validators/finance";
import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { balebase } from "../balebase";
import { syncNotice } from "./financeConnectionActions";
import {
  reportLoginRepair,
  retryPendingLoginRepairs,
} from "./loginRepairReports";
import {
  linkDiagnostics,
  linkErrorMessage,
  type PlaidLinkSession,
} from "./plaidLinkDiagnostics";

const linkTokenStorageKey = "balebase.plaid.linkToken";
/** Set while Link runs in update mode, so an OAuth return repairs that
 * connection instead of exchanging a token for a new one. It names the link
 * token it belongs to, so a flow started in another tab never adopts it. */
const updateConnectionStorageKey = "balebase.plaid.updateConnection";

export function usePlaidConnect(
  load: () => Promise<void>,
  onRefused: (cause: unknown) => Promise<void>,
  setError: (message: string | undefined) => void,
  setNotice: (message: string | undefined) => void,
) {
  const [busy, setBusy] = useState(false);
  const resumedOAuth = useRef(false);
  const complete = useCallback(
    async (
      publicToken: string,
      metadata: PlaidLinkMetadata,
      repairing: string | undefined,
      linkToken: string,
    ) => {
      setBusy(true);
      setError(undefined);
      try {
        // Update mode keeps the Item and its access token, so there is no
        // public token to exchange; the repair is recorded, then a sync
        // confirms the repaired login.
        const connectionId =
          repairing ??
          (
            await balebase().api.finance.exchangePlaidPublicToken(publicToken, {
              id: metadata.institution?.institution_id ?? null,
              name: metadata.institution?.name ?? null,
            })
          ).connectionId;
        // The Link session's token shows this report follows the update
        // session the API opened; it is accepted once. It is kept to retry
        // before the OAuth state goes, so a failure cannot lose it.
        const recorded = repairing
          ? await reportLoginRepair(repairing, linkToken)
          : true;
        clearOAuthState();
        const result = await balebase().api.finance.startSync(connectionId);
        await load();
        setNotice(syncNotice(result));
        if (!recorded)
          setError(
            "The login was repaired, but its history could not be saved yet. It will be retried.",
          );
      } catch (cause) {
        setError(errorMessage(cause, "Could not update finances."));
        await (refused(cause) ? onRefused(cause) : load());
      } finally {
        setBusy(false);
      }
    },
    [load, onRefused, setError, setNotice],
  );
  useOAuthResume(complete, resumedOAuth, setBusy, setError);
  useEffect(() => {
    void retryPendingLoginRepairs();
  }, []);

  const start = async (
    linkToken: () => Promise<{ linkToken: string }>,
    connectionId: string | undefined,
  ) => {
    setBusy(true);
    setError(undefined);
    setNotice(undefined);
    try {
      const result = await linkToken();
      localStorage.setItem(linkTokenStorageKey, result.linkToken);
      if (connectionId)
        localStorage.setItem(
          updateConnectionStorageKey,
          JSON.stringify({ connectionId, linkToken: result.linkToken }),
        );
      // This session's repair target is bound here, not read back from
      // storage another tab can overwrite.
      await launchPlaid(
        result.linkToken,
        undefined,
        { connectionId, oauthResume: false },
        (publicToken, metadata) =>
          complete(publicToken, metadata, connectionId, result.linkToken),
        (message) => {
          setError(message);
          setBusy(false);
        },
      );
    } catch (cause) {
      setError(errorMessage(cause, "Could not update finances."));
      setBusy(false);
      if (refused(cause)) await onRefused(cause);
    }
  };
  return {
    busy,
    connect: () =>
      start(() => balebase().api.finance.createPlaidLinkToken(), undefined),
    repair: (connection: FinanceConnection) =>
      start(
        () => balebase().api.finance.createPlaidUpdateLinkToken(connection.id),
        connection.id,
      ),
  };
}

function useOAuthResume(
  complete: (
    token: string,
    metadata: PlaidLinkMetadata,
    repairing: string | undefined,
    linkToken: string,
  ) => Promise<void>,
  resumed: { current: boolean },
  setBusy: Dispatch<SetStateAction<boolean>>,
  setError: (message: string | undefined) => void,
) {
  useEffect(() => {
    if (!hasOAuthState() || resumed.current) return;
    resumed.current = true;
    const token = localStorage.getItem(linkTokenStorageKey);
    if (!token) {
      setError("The bank connection expired. Please start again.");
      clearOAuthState();
      return;
    }
    const repairing = updateConnectionFor(token);
    setBusy(true);
    void launchPlaid(
      token,
      window.location.href,
      { connectionId: repairing, oauthResume: true },
      (publicToken, metadata) =>
        complete(publicToken, metadata, repairing, token),
      (message) => {
        setError(message);
        setBusy(false);
      },
    );
  }, [complete, resumed, setBusy, setError]);
}

/** The connection an update-mode Link session repairs, if `token` started one. */
function updateConnectionFor(token: string) {
  try {
    const stored: unknown = JSON.parse(
      localStorage.getItem(updateConnectionStorageKey) ?? "null",
    );
    if (
      stored &&
      typeof stored === "object" &&
      "linkToken" in stored &&
      "connectionId" in stored &&
      stored.linkToken === token &&
      typeof stored.connectionId === "string"
    )
      return stored.connectionId;
  } catch {
    // A malformed marker cannot name a connection; treat it as a new one.
  }
  return undefined;
}

let plaidScript: Promise<boolean> | undefined;

/**
 * Loads Plaid Link on first use rather than on every page, so its script
 * never runs on pages that carry secrets in the URL, such as signing links.
 */
function loadPlaid() {
  plaidScript ??= new Promise<boolean>((resolve) => {
    if (window.Plaid) return resolve(true);
    const script = document.createElement("script");
    script.async = true;
    script.src = "https://cdn.plaid.com/link/v2/stable/link-initialize.js";
    script.onload = () => resolve(Boolean(window.Plaid));
    script.onerror = () => {
      plaidScript = undefined;
      script.remove();
      resolve(false);
    };
    document.head.append(script);
  });
  return plaidScript;
}

async function launchPlaid(
  token: string,
  receivedRedirectUri: string | undefined,
  session: PlaidLinkSession,
  onSuccess: (token: string, metadata: PlaidLinkMetadata) => Promise<void>,
  onExit: (message: string | undefined) => void,
) {
  if (!(await loadPlaid()) || !window.Plaid) {
    onExit("Plaid Link could not load. Check your connection and try again.");
    return;
  }
  let handler: PlaidLinkHandler | undefined;
  const diagnostics = linkDiagnostics(session);
  const configuration = {
    onEvent: diagnostics.onEvent,
    onExit: (error: PlaidLinkError | null, metadata: PlaidLinkExitMetadata) => {
      handler?.destroy();
      clearOAuthState();
      diagnostics.report("exit", error, metadata ?? {});
      onExit(linkErrorMessage(error, metadata ?? {}));
    },
    onSuccess: (publicToken: string, metadata: PlaidLinkMetadata) => {
      handler?.destroy();
      diagnostics.report("success", null, metadata);
      void onSuccess(publicToken, metadata);
    },
    token,
    ...(receivedRedirectUri ? { receivedRedirectUri } : {}),
  };
  handler = window.Plaid.create(configuration);
  handler.open();
}

function hasOAuthState() {
  return new URLSearchParams(window.location.search).has("oauth_state_id");
}

function clearOAuthState() {
  localStorage.removeItem(linkTokenStorageKey);
  localStorage.removeItem(updateConnectionStorageKey);
  if (hasOAuthState())
    window.history.replaceState(window.history.state, "", "/finance");
}
