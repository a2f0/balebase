import type { DeletedBusiness } from "@balebase/validators/businesses";
import { balebase } from "../balebase";
import { DeletedRecordsSection } from "../shared/DeletedRecordsSection";
import { businessPath } from "../workspace/workspacePaths";

async function loadDeletedBusinesses() {
  const { businesses, canManage } =
    await balebase().api.businesses.listDeleted();
  return { canManage, items: businesses };
}

async function restoreBusiness(id: string) {
  return (await balebase().api.businesses.restore(id)).id;
}

function businessTitle(business: DeletedBusiness) {
  return business.name;
}

/**
 * Deleted businesses, which keep their history and identifiers, and which
 * managers can restore. Shown only while there are some.
 */
export function DeletedBusinesses({
  deletions,
  onNavigate,
  onRestored,
}: {
  /** Counts businesses deleted from the list above, each of which joins this. */
  deletions: number;
  onNavigate: (pathname: string) => void;
  /** Reads the list above again. */
  onRestored: () => Promise<unknown>;
}) {
  return (
    <DeletedRecordsSection
      countPlural="businesses"
      countSingular="business"
      deletions={deletions}
      description="They keep their EIN and DUNS number, so restore a business rather than adding it again."
      itemTitle={businessTitle}
      load={loadDeletedBusinesses}
      loadError="Could not load deleted businesses."
      onNavigate={onNavigate}
      onRestored={onRestored}
      pathFor={businessPath}
      restore={restoreBusiness}
      restoreError="Could not restore the business."
      title="Deleted businesses"
    />
  );
}
