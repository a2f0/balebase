import { Button, Card, Field } from "@balebase/ui/react";
import { libraryFolderNameMaxLength } from "@balebase/validators/rules";
import { type FormEvent, useState } from "react";
import { useFocusOnOpen } from "../shared/useFocusOnOpen";

export type FolderForm = "create" | "rename";

export function FolderNameForm({
  busy,
  initialName = "",
  mode,
  onCancel,
  onSave,
}: {
  busy: boolean;
  initialName?: string | undefined;
  mode: FolderForm;
  onCancel: () => void;
  onSave: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState(initialName);
  const input = useFocusOnOpen<HTMLInputElement>({ select: true });
  const trimmed = name.trim();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void onSave(trimmed);
  }
  return (
    <Card
      footer={
        <div className="cluster">
          <Button onClick={onCancel} variant="ghost">
            Cancel
          </Button>
          <Button
            busy={busy}
            disabled={!trimmed || trimmed === initialName}
            icon={mode === "create" ? "folderAdd" : undefined}
            type="submit"
            variant="primary"
          >
            {mode === "create" ? "Create folder" : "Save"}
          </Button>
        </div>
      }
      onSubmit={submit}
      title={mode === "create" ? "New folder" : "Rename folder"}
    >
      <Field label="Folder name">
        <input
          className="input"
          maxLength={libraryFolderNameMaxLength}
          onChange={(event) => setName(event.target.value)}
          placeholder="Tax returns"
          ref={input}
          required
          value={name}
        />
      </Field>
    </Card>
  );
}
