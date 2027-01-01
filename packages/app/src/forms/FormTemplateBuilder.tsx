import {
  Banner,
  Button,
  LoadingState,
  Page,
  PageBody,
  PageHeader,
  type SectionTabState,
  Select,
  Toast,
  useSectionTabs,
} from "@balebase/ui/react";
import type {
  FormTemplate,
  FormTemplateVersion,
  TemplatePublication,
} from "@balebase/validators/forms";
import { useState } from "react";
import { ActivityFeed } from "../activity/ActivityFeed";
import { ErrorToast } from "../billing/ErrorToast";
import { BackLink } from "../routing/BackLink";
import { useReturn } from "../routing/PageRoute";
import type { ErrorNotice } from "../shared/errors";
import { formatDate } from "../shared/labels";
import { globalTemplatesPath } from "../workspace/workspacePaths";
import { FormTemplateSections } from "./FormTemplateSections";
import { GlobalFormControls, PublicationControls } from "./GlobalFormControls";
import { TemplateProjects } from "./TemplateProjects";
import { useTemplateBuilder } from "./useTemplateBuilder";

interface BuilderProps {
  /** Whether the person can publish and unpublish the organization's templates. */
  canPublish?: boolean;
  id: string;
  manageGlobal?: boolean;
  onNavigate: (pathname: string) => void;
}

/** The list the template belongs to. */
interface TemplateList {
  label: string;
  path: string;
}

export function FormTemplateBuilder({
  canPublish = false,
  id,
  manageGlobal = false,
  onNavigate,
}: BuilderProps) {
  const {
    template,
    currentStatus,
    versions,
    busy,
    error,
    notice,
    save,
    selectVersion,
    setTemplate,
    setNotice,
  } = useTemplateBuilder({ id, manageGlobal, onNavigate });
  const list = manageGlobal ? globalTemplates : organizationForms;
  const [initialTab] = useState(() => openedTab(manageGlobal));
  const tabs = useSectionTabs(
    [
      { id: "template", label: "Template" },
      // Global templates manages the template itself; projects are an organization's.
      !manageGlobal && { id: "projects", label: "Projects" },
      { id: "activity", label: "Activity" },
    ] as const,
    initialTab ? { initial: initialTab } : {},
  );
  if (!template)
    return (
      <BuilderLoading
        error={error?.message}
        list={list}
        onNavigate={onNavigate}
      />
    );

  return (
    <Page>
      <BuilderHeader
        list={list}
        onNavigate={onNavigate}
        busy={busy}
        canPublish={canPublish}
        manageGlobal={manageGlobal}
        currentStatus={currentStatus ?? template.status}
        onSave={save}
        onVersionChange={selectVersion}
        tabs={tabs.tabs}
        template={template}
        versions={versions ?? []}
      />
      <BuilderBody
        busy={busy}
        error={error}
        manageGlobal={manageGlobal}
        notice={notice}
        onChange={(nextTemplate) => {
          setTemplate(nextTemplate);
          setNotice(undefined);
        }}
        onNavigate={onNavigate}
        panel={tabs.panel}
        template={template}
      />
    </Page>
  );
}

type BuilderSections = SectionTabState<"activity" | "template" | "projects">;

/**
 * `?tab=projects` (Assign projects on Forms) opens the Projects tab once,
 * then leaves the address, so reloading or sharing it opens the template.
 */
function openedTab(manageGlobal: boolean) {
  if (typeof window === "undefined") return undefined;
  const params = new URLSearchParams(window.location.search);
  if (params.get("tab") !== "projects") return undefined;
  window.history.replaceState(
    window.history.state,
    "",
    window.location.pathname,
  );
  return manageGlobal ? undefined : ("projects" as const);
}

const globalTemplates = {
  label: "Global templates",
  path: globalTemplatesPath(),
};
const organizationForms = { label: "Forms", path: "/forms" };

function BuilderBody({
  busy,
  error,
  manageGlobal,
  notice,
  onChange,
  onNavigate,
  panel,
  template,
}: {
  busy: boolean;
  error: ErrorNotice | undefined;
  manageGlobal: boolean;
  notice: string | undefined;
  onChange: (template: FormTemplate) => void;
  onNavigate: (pathname: string) => void;
  panel: BuilderSections["panel"];
  template: FormTemplate;
}) {
  return (
    <PageBody>
      <BuilderNotices
        error={error}
        manageGlobal={manageGlobal}
        notice={notice}
        onNavigate={onNavigate}
        template={template}
      />
      {panel(
        "template",
        <FormTemplateSections
          busy={busy}
          onChange={onChange}
          template={template}
        />,
      )}
      {panel(
        "projects",
        <TemplateProjects
          templateName={template.name}
          onNavigate={onNavigate}
          refreshKey={`${template.currentVersion}:${template.status}`}
          templateId={template.id}
        />,
      )}
      {panel(
        "activity",
        <ActivityFeed
          refreshKey={template.currentVersion}
          source={{
            id: template.id,
            type: manageGlobal ? "global_form_template" : "form_template",
          }}
        />,
      )}
    </PageBody>
  );
}

function BuilderNotices({
  error,
  manageGlobal,
  notice,
  onNavigate,
  template,
}: {
  error: ErrorNotice | undefined;
  manageGlobal: boolean;
  notice: string | undefined;
  onNavigate: (pathname: string) => void;
  template: FormTemplate;
}) {
  const isGlobal = template.scope === "global";
  return (
    <>
      <ErrorToast error={error} onNavigate={onNavigate} />
      {notice && <Toast tone="success">{notice}</Toast>}
      {isGlobal && !manageGlobal && (
        <Banner announce={false} icon="copy" tone="info">
          Changes will be saved as a new template for this organization. The
          global template and its version history will stay unchanged.
        </Banner>
      )}
      {isGlobal && manageGlobal && (
        <Banner announce={false} tone="warning">
          You are managing the shared global template. Published templates are
          available to every organization. Draft and unpublished templates stay
          private to root admins.
        </Banner>
      )}
      {template.version < template.currentVersion && (
        <Banner announce={false} icon="layers" tone="neutral">
          {template.scope === "organization" || manageGlobal ? (
            <>
              You are viewing version {template.version}. Saving changes will
              create version {template.currentVersion + 1}; this version will
              stay unchanged.
            </>
          ) : (
            <>
              You are using global version {template.version} as the starting
              point. The latest global version is {template.currentVersion}.
            </>
          )}
        </Banner>
      )}
    </>
  );
}

function BuilderHeader({
  list,
  onNavigate,
  busy,
  canPublish,
  currentStatus,
  manageGlobal,
  onSave,
  onVersionChange,
  tabs,
  template,
  versions,
}: {
  list: TemplateList;
  onNavigate: (path: string) => void;
  busy: boolean;
  canPublish: boolean;
  currentStatus: string;
  manageGlobal: boolean;
  onSave: (status?: TemplatePublication) => Promise<void>;
  onVersionChange: (version: number) => Promise<void>;
  tabs: BuilderSections["tabs"];
  template: FormTemplate;
  versions: FormTemplateVersion[];
}) {
  const customizing = template.scope === "global" && !manageGlobal;
  const goBack = useReturn(onNavigate);
  return (
    <PageHeader
      actions={
        <div className="formVersionControls">
          {manageGlobal ? (
            <GlobalFormControls
              busy={busy}
              onDiscarded={() => goBack(list.path)}
              onSave={onSave}
              status={currentStatus}
              template={template}
            />
          ) : (
            !customizing && (
              <PublicationControls
                busy={busy}
                onSave={canPublish ? onSave : undefined}
                status={currentStatus}
              />
            )
          )}
          <label className="formVersionPicker">
            <span className="formVersionLabel">Version</span>
            <Select
              className="formVersionSelect"
              disabled={busy || versions.length === 0}
              onChange={(event) =>
                void onVersionChange(Number(event.target.value))
              }
              value={template.version}
            >
              {versions.map((version) => (
                <option key={version.version} value={version.version}>
                  v{version.version} · {formatDate(version.createdAt)} ·{" "}
                  {version.createdBy.name}
                </option>
              ))}
            </Select>
          </label>
          <Button
            busy={busy}
            icon="check"
            onClick={() => void onSave()}
            variant="primary"
          >
            {busy
              ? "Saving…"
              : customizing
                ? "Save organization copy"
                : `Save as version ${template.currentVersion + 1}`}
          </Button>
        </div>
      }
      back={
        <BackLink className="formBack" href={list.path} onNavigate={onNavigate}>
          {list.label}
        </BackLink>
      }
      eyebrow={
        <>
          {template.scope === "global"
            ? "Global template"
            : "Organization template"}
          {" · "}Version {template.version} of {template.currentVersion}
        </>
      }
      tabs={tabs}
      tabsKind="panels"
      tabsLabel="Template sections"
      title={customizing ? "Customize template" : "Edit template"}
    />
  );
}

function BuilderLoading({
  error,
  list,
  onNavigate,
}: {
  error: string | undefined;
  list: TemplateList;
  onNavigate: (path: string) => void;
}) {
  const goBack = useReturn(onNavigate);
  const returnButton = (
    <Button
      icon="arrowLeft"
      onClick={() => goBack(list.path)}
      size={error ? "sm" : "md"}
      variant={error ? "secondary" : "ghost"}
    >
      Return to {list.label.toLowerCase()}
    </Button>
  );
  return (
    <Page>
      <PageBody>
        {error ? (
          <Banner actions={returnButton} tone="danger">
            {error}
          </Banner>
        ) : (
          <div className="formBuilderState">
            <LoadingState label="Loading template…" />
            {returnButton}
          </div>
        )}
      </PageBody>
    </Page>
  );
}
