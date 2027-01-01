import { AppButtonLink } from "../shared/AppLink";
import { useReturn } from "./PageRoute";
import type { IsPage } from "./route";

/**
 * The way from a record up to the list it belongs to. It goes back to the
 * list as it was left when the record was opened from it, and opens the list
 * otherwise, as a new tab does. `isList` says which paths show the list, if
 * more than `href`.
 */
export function BackLink({
  children,
  className,
  href,
  isList,
  onNavigate,
}: {
  children: string;
  className?: string;
  href: string;
  isList?: IsPage | undefined;
  onNavigate: (path: string) => void;
}) {
  const goBack = useReturn(onNavigate);
  return (
    <AppButtonLink
      className={className}
      href={href}
      icon="arrowLeft"
      onNavigate={() => goBack(href, isList)}
      size="sm"
      variant="ghost"
    >
      {children}
    </AppButtonLink>
  );
}
