import { balebase } from "../balebase";
import { DeletedRecordsSection } from "../shared/DeletedRecordsSection";
import { equipmentPath } from "../workspace/workspacePaths";
import { equipmentName } from "./equipmentLabels";

async function loadDeletedEquipment() {
  const { canManage, equipment } = await balebase().api.equipment.listDeleted();
  return { canManage, items: equipment };
}

async function restoreEquipment(id: string) {
  return (await balebase().api.equipment.restore(id)).id;
}

/**
 * Deleted equipment, which keeps its assignee, email links, and history, and
 * which managers can restore. Shown only while there is some.
 */
export function DeletedEquipment({
  onNavigate,
}: {
  onNavigate: (pathname: string) => void;
}) {
  return (
    <DeletedRecordsSection
      countSingular="item"
      description="Restoring an item brings back its assignee and linked emails."
      itemTitle={equipmentName}
      load={loadDeletedEquipment}
      loadError="Could not load deleted equipment."
      onNavigate={onNavigate}
      pathFor={equipmentPath}
      restore={restoreEquipment}
      restoreError="Could not restore the equipment."
      title="Deleted equipment"
    />
  );
}
