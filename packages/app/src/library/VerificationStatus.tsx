import { productName } from "@balebase/ui/brand";
import { Banner, Button, Toast } from "@balebase/ui/react";
import { useState } from "react";
import { useAction } from "../shared/useAction";

interface VerificationStatusProps {
  email: string;
  emailVerified: boolean;
  initialNotice?: string | undefined;
  onResend: () => Promise<void>;
}

export function VerificationStatus({
  email,
  emailVerified,
  initialNotice,
  onResend,
}: VerificationStatusProps) {
  const { busy, error, notice, run } = useAction(
    "Could not send the verification email.",
  );
  const [openingNotice, setOpeningNotice] = useState(initialNotice);

  async function resend() {
    setOpeningNotice(undefined);
    await run(onResend, "Verification email sent. Check your inbox.");
  }

  const shown = notice ?? openingNotice;
  if (!shown && emailVerified) return null;
  return (
    <>
      {error && <Toast tone="danger">{error}</Toast>}
      {shown && <Toast tone="success">{shown}</Toast>}
      {!emailVerified && (
        <Banner
          actions={
            <Button busy={busy} onClick={() => void resend()} size="sm">
              {busy ? "Sending…" : "Resend email"}
            </Button>
          }
          announce={false}
          icon="mail"
          title="Verify your email"
          tone="warning"
        >
          <p>
            You can use {productName} now, but confirming {email} helps secure
            your account.
          </p>
        </Banner>
      )}
    </>
  );
}
