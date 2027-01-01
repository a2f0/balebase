import { errorMessage } from "@balebase/client-sdk";
import { Button, Card, PageSection, Toast } from "@balebase/ui/react";
import { useEffect, useReducer, useRef } from "react";
import { ListRow } from "./ListRow";
import { countLabel, formatDate } from "./labels";
import { initialRestore, restoreTransition } from "./restoreState";
import { useLoad } from "./useLoad";

interface DeletedRecord {
  deletedAt: string;
  deletedBy: { name: string } | null;
  id: string;
}

interface DeletedRecordListing<T extends DeletedRecord> {
  canManage: boolean;
  items: T[];
}

interface DeletedRecordsSectionProps<T extends DeletedRecord> {
  countPlural?: string | undefined;
  countSingular: string;
  /** Counts deletions triggered from the sibling active list, causing a reload. */
  deletions?: number | undefined;
  description: string;
  itemTitle: (item: T) => string;
  /** Must be referentially stable (e.g., module-level) so `useLoad` does not re-fetch on re-render. */
  load: () => Promise<DeletedRecordListing<T>>;
  loadError: string;
  onNavigate: (pathname: string) => void;
  /** Reads the sibling active list again, which the record has joined. */
  onRestored: () => Promise<unknown>;
  /** Must be referentially stable so restore navigation effects do not re-fire. */
  pathFor: (id: string) => string;
  restore: (id: string) => Promise<string>;
  restoreError: string;
  title: string;
}

/**
 * Shared section for soft-deleted records that managers can restore. Shown only
 * while records exist or while a load/refresh failure needs a retry action.
 */
export function DeletedRecordsSection<T extends DeletedRecord>({
  countPlural,
  countSingular,
  deletions,
  description,
  itemTitle,
  load,
  loadError,
  onNavigate,
  onRestored,
  pathFor,
  restore,
  restoreError,
  title,
}: DeletedRecordsSectionProps<T>) {
  const loaded = useLoad(load, loadError);
  const { reload } = loaded;
  const counted = useRef(deletions);
  useEffect(() => {
    if (counted.current === deletions) return;
    counted.current = deletions;
    void reload();
  }, [deletions, reload]);
  const [restoreState, dispatch] = useReducer(
    restoreTransition,
    initialRestore,
  );
  const requests = useRef(0);
  // A restore that finishes after the person left opens nothing, even once
  // the list is shown again (see `PageStack`).
  useEffect(() => () => dispatch({ type: "left" }), []);
  // Entering `restored` opens the record.
  useEffect(() => {
    if (restoreState.status === "restored")
      onNavigate(pathFor(restoreState.id));
  }, [restoreState, onNavigate, pathFor]);
  const listing = loaded.data;
  const failure = loaded.error && (
    <>
      <Toast tone="danger">{loaded.error}</Toast>
      <Button icon="refresh" onClick={() => void reload()} size="sm">
        Retry
      </Button>
    </>
  );
  if (!listing?.items.length)
    return failure ? <PageSection title={title}>{failure}</PageSection> : null;

  const restoreDisabled =
    restoreState.status === "restoring" || restoreState.status === "restored";

  async function restoreRecord(id: string) {
    requests.current += 1;
    const request = requests.current;
    dispatch({ request, type: "restoreStarted" });
    try {
      const restoredId = await restore(id);
      dispatch({ id: restoredId, request, type: "restoreSucceeded" });
      // Both lists still show if the person left and came back meanwhile.
      void reload();
      void onRestored();
    } catch (cause) {
      dispatch({
        error: errorMessage(cause, restoreError),
        request,
        type: "restoreFailed",
      });
    }
  }

  return (
    <PageSection
      actions={
        <span className="sectionCount">
          {countLabel(listing.items.length, countSingular, countPlural)}
        </span>
      }
      description={description}
      title={title}
    >
      {failure}
      {restoreState.status === "failed" && (
        <Toast tone="danger">{restoreState.error}</Toast>
      )}
      <Card flush>
        <ul className="rowList">
          {listing.items.map((item) => (
            <ListRow
              icon="trash"
              items={
                listing.canManage
                  ? [
                      {
                        disabled: restoreDisabled,
                        icon: "restore",
                        id: "restore",
                        label: "Restore",
                        onSelect: () => void restoreRecord(item.id),
                      },
                    ]
                  : []
              }
              key={item.id}
              meta={deletedMeta(item)}
              title={itemTitle(item)}
            />
          ))}
        </ul>
      </Card>
    </PageSection>
  );
}

function deletedMeta(record: DeletedRecord) {
  return `Deleted ${formatDate(record.deletedAt)}${record.deletedBy ? ` by ${record.deletedBy.name}` : ""}`;
}
