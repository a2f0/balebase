import { Avatar } from "@balebase/ui/react";
import { AppLink } from "../shared/AppLink";

export function AdminIdentity({
  avatar = false,
  detail,
  link,
  name,
}: {
  avatar?: boolean;
  detail?: string | undefined;
  /** Makes the name a link to this person's page. */
  link?: { href: string; onNavigate: (pathname: string) => void } | undefined;
  name: string;
}) {
  return (
    <div className="adminIdentity">
      {avatar && <Avatar name={name} size="sm" />}
      <div className="adminIdentityText">
        {link ? (
          <AppLink
            className="adminIdentityName adminLink"
            href={link.href}
            onNavigate={link.onNavigate}
          >
            {name}
          </AppLink>
        ) : (
          <span className="adminIdentityName">{name}</span>
        )}
        {detail && <span className="adminIdentityDetail">{detail}</span>}
      </div>
    </div>
  );
}
