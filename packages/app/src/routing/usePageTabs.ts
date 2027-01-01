import { type SectionTab, useSectionTabs } from "@balebase/ui/react";
import { usePageQuery } from "./usePageQuery";

/**
 * A page's `useSectionTabs`, with the chosen tab in its address as `?tab=`:
 * Back from a record opened under a tab returns to that tab, and a reload or
 * a link opens it. The first tab is the default, so the address omits it.
 * Use it for the page's one strip of tabs, not for tabs within a section.
 */
export function usePageTabs<Id extends string>(
  entries: readonly (SectionTab<Id> | false | null | undefined)[],
) {
  const { change, query } = usePageQuery();
  const first = entries.find((entry) => Boolean(entry));
  return useSectionTabs(entries, {
    chosen: query.get("tab"),
    onChoose: (id) =>
      change({ tab: first && id === first.id ? undefined : id }),
  });
}
