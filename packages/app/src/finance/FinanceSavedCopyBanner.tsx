import { productName } from "@balebase/ui/brand";
import { Banner, Button } from "@balebase/ui/react";
import { formatDateTime } from "../shared/labels";

/** Says the transactions shown are the device's copy, and how old it is. */
export function FinanceSavedCopyBanner({
  onReload,
  savedCopy,
}: {
  onReload: () => Promise<void>;
  /** When the copy was last current; absent while the server answers. */
  savedCopy: string | undefined;
}) {
  if (!savedCopy) return null;
  return (
    <Banner
      actions={
        <Button onClick={() => void onReload()} size="sm">
          Retry
        </Button>
      }
      title="Showing transactions saved on this device"
      tone="warning"
    >
      {productName} can’t be reached right now. These were last updated{" "}
      {formatDateTime(savedCopy)}; changes made here may not save.
    </Banner>
  );
}
