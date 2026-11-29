import type {
  FormTemplate,
  TemplatePublication,
} from "@balebase/validators/forms";
import { useCallback, useState } from "react";
import { balebase } from "../balebase";
import type { ErrorNotice } from "../shared/errors";
import { useAction } from "../shared/useAction";
import { useLoad } from "../shared/useLoad";
import { formTemplatePath } from "../workspace/workspacePaths";

/**
 * A template, at its current version unless one is given. Root admin's
 * Global templates reads global templates; an organization, its own and published
 * global templates.
 */
function loadTemplate(id: string, manageGlobal: boolean, version?: number) {
  if (manageGlobal) {
    return version === undefined
      ? balebase().api.adminFormTemplates.get(id)
      : balebase().api.adminFormTemplates.getVersion(id, version);
  }
  return version === undefined
    ? balebase().api.forms.getTemplate(id)
    : balebase().api.forms.getTemplateVersion(id, version);
}

function loadVersions(id: string, manageGlobal: boolean) {
  return manageGlobal
    ? balebase().api.adminFormTemplates.listVersions(id)
    : balebase().api.forms.listTemplateVersions(id);
}

/**
 * Saves the editor's copy as the template's next version, publishing or
 * unpublishing it when asked. An organization's edits to a global template
 * become a template of its own.
 */
function saveTemplate(
  template: FormTemplate,
  manageGlobal: boolean,
  status: TemplatePublication,
) {
  if (manageGlobal)
    return balebase().api.adminFormTemplates.update(template, status);
  return template.scope === "global"
    ? balebase().api.forms.copyTemplate(template)
    : balebase().api.forms.updateTemplate(template, status);
}

export function useTemplateBuilder({
  id,
  manageGlobal = false,
  onNavigate,
}: {
  id: string;
  manageGlobal?: boolean;
  onNavigate: (pathname: string) => void;
}) {
  const loaded = useLoad(
    useCallback(async () => {
      const [{ template }, { versions }] = await Promise.all([
        loadTemplate(id, manageGlobal),
        loadVersions(id, manageGlobal),
      ]);
      return { currentStatus: template.status, template, versions };
    }, [id, manageGlobal]),
    "Could not load the template.",
  );
  const { setData } = loaded;
  const template = loaded.data?.template;
  const versionLoad = useAction("Could not load that version.");
  const saving = useAction("Could not save the template.");
  const [notice, setNotice] = useState<string>();
  const setTemplate = (next: FormTemplate) =>
    setData((current) => current && { ...current, template: next });

  async function selectVersion(version: number) {
    if (!template || version === template.version) return;
    setNotice(undefined);
    saving.setError(undefined);
    await versionLoad.run(async () => {
      const { template: selected } = await loadTemplate(
        id,
        manageGlobal,
        version === template.currentVersion ? undefined : version,
      );
      setTemplate(selected);
    });
  }

  async function save(status?: TemplatePublication) {
    if (!template) return;
    setNotice(undefined);
    versionLoad.setError(undefined);
    await saving.run(async () => {
      const copiedGlobal = template.scope === "global" && !manageGlobal;
      const { template: saved } = await saveTemplate(
        template,
        manageGlobal,
        status,
      );
      setData(
        (current) =>
          current && {
            ...current,
            currentStatus: saved.status,
            template: saved,
          },
      );
      setNotice(
        copiedGlobal
          ? "Organization template created. The global template is unchanged."
          : status
            ? `Template ${status}.`
            : `Version ${saved.version} saved.`,
      );
      if (saved.id !== id) {
        onNavigate(formTemplatePath(saved.id));
      }
      const { versions } = await loadVersions(saved.id, manageGlobal);
      setData((current) => current && { ...current, versions });
    });
  }

  const loadError: ErrorNotice | undefined = loaded.error
    ? { message: loaded.error, upgrade: false }
    : undefined;
  return {
    template,
    currentStatus: loaded.data?.currentStatus,
    versions: loaded.data?.versions,
    busy: versionLoad.busy || saving.busy,
    error: saving.failure ?? versionLoad.failure ?? loadError,
    notice,
    save,
    selectVersion,
    setTemplate,
    setNotice,
  };
}
