import { websiteUrl } from "../shared/config";

/*
 * The setup link's format has no standard logo field or size. Apps that read
 * the unofficial `image` parameter, such as FreeOTP, fetch the URL and scale
 * it to fit, so the website's opaque, square 180×180 icon (`bun run images`)
 * serves as is. Apps that ignore the parameter, such as Authy and Google
 * Authenticator, still choose a logo themselves.
 */
const authenticatorLogoUrl = `${websiteUrl}/apple-touch-icon.png`;

/** Appends the logo, leaving Better Auth's encoding of the rest untouched. */
export function withAuthenticatorLogo(totpURI: string) {
  const separator = totpURI.includes("?") ? "&" : "?";
  return `${totpURI}${separator}image=${encodeURIComponent(authenticatorLogoUrl)}`;
}
