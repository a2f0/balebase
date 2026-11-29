import {
  Button,
  confirmDialog,
  EmptyState,
  LoadingState,
  Page,
  PageBody,
  PageHeader,
  PageSection,
  Toast,
  useSectionTabs,
} from "@balebase/ui/react";
import type { LinkedEmail } from "@balebase/validators/inbox";
import type {
  LibraryFolder,
  LibraryFolderDetail,
} from "@balebase/validators/libraryFolders";
import type { StoredObject } from "@balebase/validators/objects";
import { type ReactNode, useCallback, useRef, useState } from "react";
import { ActivityFeed } from "../activity/ActivityFeed";
import { balebase } from "../balebase";
import { LinkedEmailList } from "../inbox/LinkedEmailList";
import { countLabel } from "../shared/labels";
import { useAction } from "../shared/useAction";
import { useLoad } from "../shared/useLoad";
import type { WorkspaceUser } from "../workspace/WorkspaceShell";
import {
  libraryFileIdForPath,
  libraryFolderIdForPath,
  libraryPath,
} from "../workspace/workspacePaths";
import { type FolderForm, FolderNameForm } from "./FolderNameForm";
import { FileGrid, FolderGrid, LibraryEmptyState } from "./LibraryCards";
import { VerificationStatus } from "./VerificationStatus";

interface LibraryProps {
  initialNotice?: string | undefined;
  onNavigate: (pathname: string) => void;
  onResendVerification: () => Promise<void>;
  pathname: string;
  user: WorkspaceUser;
}

/** The library, one folder in it, or one file's history. */
export function Library(props: LibraryProps) {
  const fileId = libraryFileIdForPath(props.pathname);
  return fileId ? (
    <LibraryFileHistory
      fileId={fileId}
      key={fileId}
      onNavigate={props.onNavigate}
    />
  ) : (
    <LibraryBrowser {...props} />
  );
}

/**
 * A file's upload, moves, and deletion. The history stays readable after the
 * file is deleted, so the shared feed can link here for any file event.
 */
function LibraryFileHistory({
  fileId,
  onNavigate,
}: {
  fileId: string;
  onNavigate: (pathname: string) => void;
}) {
  return (
    <Page>
      <PageHeader
        back={
          <Button
            icon="arrowLeft"
            onClick={() => onNavigate(libraryPath())}
            size="sm"
            variant="ghost"
          >
            Library
          </Button>
        }
        description="Who uploaded, moved, or deleted this file, newest first. The history is kept after the file is deleted."
        eyebrow="File"
        title="File history"
      />
      <PageBody>
        <ActivityFeed source={{ id: fileId, type: "library_file" }} />
      </PageBody>
    </Page>
  );
}

function LibraryBrowser({
  initialNotice,
  onNavigate,
  onResendVerification,
  pathname,
  user,
}: LibraryProps) {
  const folderId = libraryFolderIdForPath(pathname);
  const data = useLibraryData(folderId);
  const actions = useLibraryActions(folderId, data.refresh, onNavigate);
  const fileInput = useRef<HTMLInputElement>(null);
  const chooseFile = () => fileInput.current?.click();
  const error = actions.error ?? data.error;
  const unavailable = Boolean(folderId && data.error && !data.detail);
  const sections = useFolderSections(folderId);

  return (
    <Page>
      <LibraryHeader
        busy={actions.busy}
        detail={data.detail}
        folderId={folderId}
        onDeleteFolder={actions.deleteFolder}
        onNavigate={onNavigate}
        onNewFolder={() => actions.setFolderForm("create")}
        onRenameFolder={() => actions.setFolderForm("rename")}
        onUpload={chooseFile}
        tabs={folderId && data.detail ? sections.tabs : undefined}
        unavailable={unavailable}
      />
      <input
        ref={fileInput}
        hidden
        name="file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void actions.upload(file);
          event.target.value = "";
        }}
        type="file"
      />
      <PageBody>
        <VerificationStatus
          email={user.email}
          emailVerified={user.emailVerified}
          initialNotice={initialNotice}
          onResend={onResendVerification}
        />
        {error && <Toast tone="danger">{error}</Toast>}
        {actions.folderForm && (
          <FolderNameForm
            busy={actions.busy}
            initialName={
              actions.folderForm === "rename" ? data.detail?.folder.name : ""
            }
            key={actions.folderForm}
            mode={actions.folderForm}
            onCancel={() => actions.setFolderForm(undefined)}
            onSave={actions.saveFolder}
          />
        )}
        {unavailable ? (
          <EmptyState
            actions={
              <>
                <Button icon="refresh" onClick={() => void data.refresh()}>
                  Try again
                </Button>
                <Button
                  icon="arrowLeft"
                  onClick={() => onNavigate(libraryPath())}
                >
                  Back to the library
                </Button>
              </>
            }
            icon="folder"
            title="This folder isn’t available"
          >
            It may have been deleted, or it couldn’t be loaded.
          </EmptyState>
        ) : (
          <LibraryContent
            actions={actions}
            data={data}
            folderId={folderId}
            onNavigate={onNavigate}
            onUpload={chooseFile}
            panel={sections.panel}
          />
        )}
      </PageBody>
    </Page>
  );
}

/**
 * The folders, the files at the root or in the open folder, and that
 * folder's linked emails. Stale responses from a previous folder are dropped,
 * and `refresh` always reloads the folder open now, so an action that finishes
 * after navigation cannot repaint the previous folder.
 */
function useLibraryData(folderId: string | undefined) {
  const { data, error, reload } = useLoad(
    useCallback(async () => {
      const [folders, objects, detail] = await Promise.all([
        balebase().api.libraryFolders.list(),
        balebase().api.objects.list(folderId),
        folderId ? balebase().api.libraryFolders.get(folderId) : undefined,
      ]);
      return { detail, folders, objects };
    }, [folderId]),
    "Could not load the library.",
  );
  return {
    detail: data?.detail,
    error,
    folders: data?.folders,
    objects: data?.objects,
    refresh: reload,
  };
}

function useLibraryActions(
  folderId: string | undefined,
  refresh: () => Promise<unknown>,
  onNavigate: (pathname: string) => void,
) {
  const action = useAction("Could not update the library.");
  const [folderForm, setFolderForm] = useState<FolderForm>();

  // Opening another folder closes a create or rename form left open.
  const openedFolder = useRef(folderId);
  if (openedFolder.current !== folderId) {
    openedFolder.current = folderId;
    setFolderForm(undefined);
    action.setError(undefined);
  }

  const run = (change: () => Promise<unknown>) =>
    action.run(async () => {
      await change();
      await refresh();
    });

  return {
    busy: action.busy,
    deleteFolder: async (detail: LibraryFolderDetail) => {
      if (!(await confirmFolderDeletion(detail.folder))) return;
      await action.run(async () => {
        await balebase().api.libraryFolders.delete(detail.folder.id);
        onNavigate(libraryPath());
      });
    },
    error: action.error,
    folderForm,
    move: (object: StoredObject, destination: string | null) =>
      run(() => balebase().api.objects.move(object.id, destination)),
    remove: (object: StoredObject) =>
      run(() => balebase().api.objects.delete(object.id)),
    saveFolder: async (name: string) => {
      const saved = await run(() =>
        folderForm === "rename" && folderId
          ? balebase().api.libraryFolders.rename(folderId, name)
          : balebase().api.libraryFolders.create(name),
      );
      if (saved) setFolderForm(undefined);
    },
    setFolderForm,
    unlink: (email: LinkedEmail) =>
      run(() => balebase().api.inbox.unlink(email.id, email.linkId)),
    upload: (file: File) =>
      run(() => balebase().api.objects.upload(file, folderId)),
  };
}

/**
 * A folder's files, linked emails, and history, each on its own tab. Opening
 * another folder starts on its files.
 */
function useFolderSections(folderId: string | undefined) {
  const sections = useSectionTabs([
    { id: "files", label: "Files" },
    { id: "emails", label: "Emails" },
    { id: "activity", label: "Activity" },
  ] as const);
  const openedFolder = useRef(folderId);
  if (openedFolder.current !== folderId) {
    openedFolder.current = folderId;
    sections.select("files");
  }
  return sections;
}

type FolderSections = ReturnType<typeof useFolderSections>;
type LibraryData = ReturnType<typeof useLibraryData>;
type LibraryActions = ReturnType<typeof useLibraryActions>;

function LibraryHeader({
  busy,
  detail,
  folderId,
  onDeleteFolder,
  onNavigate,
  onNewFolder,
  onRenameFolder,
  onUpload,
  tabs,
  unavailable,
}: {
  busy: boolean;
  detail: LibraryFolderDetail | undefined;
  folderId: string | undefined;
  onDeleteFolder: (detail: LibraryFolderDetail) => Promise<void>;
  onNavigate: (pathname: string) => void;
  onNewFolder: () => void;
  onRenameFolder: () => void;
  onUpload: () => void;
  tabs: FolderSections["tabs"] | undefined;
  unavailable: boolean;
}) {
  const upload = (
    <Button
      busy={busy}
      disabled={unavailable || Boolean(folderId && !detail)}
      icon="upload"
      onClick={onUpload}
      variant="primary"
    >
      Upload file
    </Button>
  );
  if (!folderId) {
    return (
      <PageHeader
        actions={
          <>
            <Button disabled={busy} icon="folderAdd" onClick={onNewFolder}>
              New folder
            </Button>
            {upload}
          </>
        }
        description="Documents, photos, and anything else your organization wants to keep close."
        eyebrow="Workspace"
        title="Library"
      />
    );
  }
  return (
    <PageHeader
      actions={
        detail && (
          <>
            <Button disabled={busy} icon="edit" onClick={onRenameFolder}>
              Rename
            </Button>
            <Button
              disabled={busy}
              icon="trash"
              onClick={() => void onDeleteFolder(detail)}
              variant="danger"
            >
              Delete
            </Button>
            {upload}
          </>
        )
      }
      back={
        <Button
          icon="arrowLeft"
          onClick={() => onNavigate(libraryPath())}
          size="sm"
          variant="ghost"
        >
          Library
        </Button>
      }
      eyebrow="Folder"
      tabs={tabs}
      tabsKind="panels"
      tabsLabel="Folder sections"
      title={detail?.folder.name ?? (unavailable ? "Folder" : "Loading…")}
    />
  );
}

function LibraryContent({
  actions,
  data,
  folderId,
  onNavigate,
  onUpload,
  panel,
}: {
  actions: LibraryActions;
  data: LibraryData;
  folderId: string | undefined;
  onNavigate: (pathname: string) => void;
  onUpload: () => void;
  panel: FolderSections["panel"];
}) {
  if (!data.objects || !data.folders || (folderId && !data.detail)) {
    if (!data.error) return <LoadingState label="Loading library…" />;
    return (
      <EmptyState
        actions={
          <Button icon="refresh" onClick={() => void data.refresh()}>
            Try again
          </Button>
        }
        icon="error"
        title="The library couldn’t load"
      />
    );
  }
  const destinations = [
    ...(folderId ? [{ id: null, name: "Library (no folder)" }] : []),
    ...data.folders.filter(({ id }) => id !== folderId),
  ];
  const files = (
    <FileGrid
      busy={actions.busy}
      destinations={destinations}
      objects={data.objects}
      onNavigate={onNavigate}
      onMove={(object, destination) => void actions.move(object, destination)}
      onRemove={(object) => void actions.remove(object)}
    />
  );
  const fileCount = (
    <span className="sectionCount">
      {countLabel(data.objects.length, "file")}
    </span>
  );

  if (data.detail) {
    return (
      <FolderContent
        actions={actions}
        detail={data.detail}
        fileCount={fileCount}
        files={data.objects.length ? files : undefined}
        onNavigate={onNavigate}
        onUpload={onUpload}
        panel={panel}
      />
    );
  }

  if (!data.folders.length && !data.objects.length) {
    return (
      <PageSection title="All files">
        <LibraryEmptyState onUpload={onUpload} />
      </PageSection>
    );
  }
  return (
    <>
      {data.folders.length > 0 && (
        <PageSection
          actions={
            <span className="sectionCount">
              {countLabel(data.folders.length, "folder")}
            </span>
          }
          title="Folders"
        >
          <FolderGrid folders={data.folders} onNavigate={onNavigate} />
        </PageSection>
      )}
      <PageSection actions={fileCount} title="Files">
        {data.objects.length ? (
          files
        ) : (
          <EmptyState compact icon="document" title="No loose files">
            Files you upload here stay outside any folder.
          </EmptyState>
        )}
      </PageSection>
    </>
  );
}

/** One folder's files, linked emails, and history, each on its own tab. */
function FolderContent({
  actions,
  detail,
  fileCount,
  files,
  onNavigate,
  onUpload,
  panel,
}: {
  actions: LibraryActions;
  detail: LibraryFolderDetail;
  fileCount: ReactNode;
  files: ReactNode;
  onNavigate: (pathname: string) => void;
  onUpload: () => void;
  panel: FolderSections["panel"];
}) {
  return (
    <>
      {panel(
        "files",
        <PageSection actions={fileCount} title="Files">
          {files ?? (
            <EmptyState
              actions={
                <Button icon="upload" onClick={onUpload} variant="primary">
                  Choose a file
                </Button>
              }
              icon="folder"
              title="This folder is empty"
            >
              Upload a file here, or move one in from the library.
            </EmptyState>
          )}
        </PageSection>,
      )}
      {panel(
        "emails",
        <LinkedEmailList
          busy={actions.busy}
          description="Inbox messages linked to this folder."
          emails={detail.emails}
          emptyText="Open a message in the Inbox and link it to this folder."
          onNavigate={onNavigate}
          onUnlink={(email) => void actions.unlink(email)}
        />,
      )}
      {panel(
        "activity",
        <ActivityFeed
          refreshKey={detail}
          source={{ id: detail.folder.id, type: "library_folder" }}
        />,
      )}
    </>
  );
}

function confirmFolderDeletion({ emailCount, fileCount, name }: LibraryFolder) {
  const consequences = [
    fileCount
      ? `${countLabel(fileCount, "file")} will move back to the library`
      : "",
    emailCount
      ? `${countLabel(emailCount, "linked email")} will be unlinked but stay in the inbox`
      : "",
  ].filter(Boolean);
  return confirmDialog({
    confirmLabel: "Delete folder",
    message: consequences.length
      ? `${consequences.join(", and ")}.`
      : undefined,
    title: `Delete “${name}”?`,
    tone: "danger",
  });
}
