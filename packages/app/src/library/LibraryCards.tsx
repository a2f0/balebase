import {
  Button,
  ContextMenu,
  EmptyState,
  Icon,
  MenuButton,
} from "@balebase/ui/react";
import type { LibraryFolder } from "@balebase/validators/libraryFolders";
import type { StoredObject } from "@balebase/validators/objects";
import { balebase } from "../balebase";
import { ApiDownload } from "../shared/ApiDownload";
import { AppButtonLink, AppLink } from "../shared/AppLink";
import { countLabel, formatBytes, formatShortDate } from "../shared/labels";
import { libraryFilePath, libraryPath } from "../workspace/workspacePaths";

export function FolderGrid({
  folders,
  onNavigate,
}: {
  folders: LibraryFolder[];
  onNavigate: (pathname: string) => void;
}) {
  return (
    <div className="gridAuto folderGrid">
      {folders.map((folder) => {
        const path = libraryPath(folder.id);
        return (
          <AppLink
            className="card cardInteractive folderCard"
            href={path}
            key={folder.id}
            onNavigate={onNavigate}
          >
            <span className="iconTile">
              <Icon name="folder" size={20} />
            </span>
            <span className="folderCardText">
              <strong className="truncate">{folder.name}</strong>
              <span>
                {countLabel(folder.fileCount, "file")}
                {folder.emailCount > 0 &&
                  ` · ${countLabel(folder.emailCount, "email")}`}
              </span>
            </span>
          </AppLink>
        );
      })}
    </div>
  );
}

interface Destination {
  id: string | null;
  name: string;
}

export function FileGrid({
  busy,
  destinations,
  objects,
  onMove,
  onNavigate,
  onRemove,
}: {
  busy: boolean;
  destinations: Destination[];
  objects: StoredObject[];
  onMove: (object: StoredObject, destination: string | null) => void;
  onNavigate: (pathname: string) => void;
  onRemove: (object: StoredObject) => void;
}) {
  return (
    <div className="gridAuto fileGrid">
      {objects.map((object) => (
        <FileCard
          busy={busy}
          destinations={destinations}
          key={object.id}
          object={object}
          onNavigate={onNavigate}
          onMove={(destination) => onMove(object, destination)}
          onRemove={() => onRemove(object)}
        />
      ))}
    </div>
  );
}

function FileCard({
  busy,
  destinations,
  object,
  onMove,
  onNavigate,
  onRemove,
}: {
  busy: boolean;
  destinations: Destination[];
  object: StoredObject;
  onMove: (destination: string | null) => void;
  onNavigate: (pathname: string) => void;
  onRemove: () => void;
}) {
  const moveItems = destinations.map((destination) => ({
    disabled: busy,
    icon: destination.id ? ("folder" as const) : ("library" as const),
    id: `move-${destination.id ?? "root"}`,
    label: `Move to ${destination.name}`,
    onSelect: () => onMove(destination.id),
  }));
  return (
    <ContextMenu
      items={[
        ...moveItems,
        {
          icon: "history",
          id: "history",
          label: "View history",
          onSelect: () => onNavigate(libraryFilePath(object.id)),
        },
        {
          disabled: busy,
          icon: "trash",
          id: "delete",
          label: "Delete",
          onSelect: onRemove,
        },
      ]}
      label={`Actions for ${object.filename}`}
    >
      {(card) => (
        <article className="card cardInteractive fileCard" {...card}>
          <ApiDownload
            plain
            filename={object.filename}
            className="fileCardLink"
            href={balebase().api.objects.downloadUrl(object.id)}
          >
            <div className="filePreview">
              <Icon name="document" size={28} strokeWidth={1.5} />
              <span className="filePreviewExtension">
                {extensionFor(object.filename)}
              </span>
            </div>
            <div className="fileMeta">
              <strong className="truncate">{object.filename}</strong>
              <span>
                {formatBytes(object.size)} · {formatShortDate(object.createdAt)}
              </span>
            </div>
          </ApiDownload>
          <div className="fileActions">
            {moveItems.length > 0 && (
              <ContextMenu
                disabled={busy}
                items={moveItems}
                label={`Move ${object.filename}`}
              >
                {(_, menuButton) => (
                  <MenuButton
                    {...menuButton}
                    disabled={busy}
                    icon="move"
                    label={`Move ${object.filename}`}
                    variant="secondary"
                  />
                )}
              </ContextMenu>
            )}
            <AppButtonLink
              aria-label={`History of ${object.filename}`}
              href={libraryFilePath(object.id)}
              icon="history"
              iconOnly
              onNavigate={onNavigate}
              size="sm"
            />
            <Button
              aria-label={`Delete ${object.filename}`}
              disabled={busy}
              icon="trash"
              iconOnly
              onClick={onRemove}
              size="sm"
            />
          </div>
        </article>
      )}
    </ContextMenu>
  );
}

export function LibraryEmptyState({ onUpload }: { onUpload: () => void }) {
  return (
    <EmptyState
      actions={
        <Button icon="upload" onClick={onUpload} variant="primary">
          Choose a file
        </Button>
      }
      icon="library"
      title="A quiet place for important things"
    >
      Upload your first file, or create a folder to keep related documents
      together.
    </EmptyState>
  );
}

function extensionFor(filename: string) {
  const extension = filename.split(".").pop();
  return extension && extension !== filename ? extension.slice(0, 4) : "file";
}
