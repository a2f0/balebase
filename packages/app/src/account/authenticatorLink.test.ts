import { describe, expect, it } from "bun:test";
import { websiteUrl } from "../shared/config";
import { withAuthenticatorLogo } from "./authenticatorLink";

// The shape Better Auth returns from /two-factor/enable.
const setupLink =
  "otpauth://totp/Balebase:someone%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=Balebase&digits=6&period=30";

describe("authenticator setup link", () => {
  it("adds the website's icon without changing the account details", () => {
    const link = withAuthenticatorLogo(setupLink);
    expect(link.startsWith(`${setupLink}&image=`)).toBe(true);

    const params = new URL(link).searchParams;
    expect(params.get("image")).toBe(`${websiteUrl}/apple-touch-icon.png`);
    expect(params.get("secret")).toBe("JBSWY3DPEHPK3PXP");
    expect(params.get("issuer")).toBe("Balebase");
  });

  it("starts a query when the link has none", () => {
    expect(withAuthenticatorLogo("otpauth://totp/Balebase:a")).toBe(
      `otpauth://totp/Balebase:a?image=${encodeURIComponent(`${websiteUrl}/apple-touch-icon.png`)}`,
    );
  });
});
