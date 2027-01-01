import type { DeletedProject } from "@balebase/validators/projects";
import { balebase } from "../balebase";
import { DeletedRecordsSection } from "../shared/DeletedRecordsSection";
import { projectPath } from "../workspace/workspacePaths";

async function loadDeletedProjects() {
  const { canManage, projects } = await balebase().api.projects.listDeleted();
  return { canManage, items: projects };
}

async function restoreProject(id: string) {
  await balebase().api.projects.restore(id);
  return id;
}

function projectTitle(project: DeletedProject) {
  return project.name;
}

/**
 * Deleted projects, which keep their forms, members, and templates, and which
 * managers can restore. Shown only while there are some.
 */
export function DeletedProjects({
  deletions,
  onNavigate,
  onRestored,
}: {
  /** Counts projects deleted from the list above, each of which joins this. */
  deletions: number;
  onNavigate: (pathname: string) => void;
  /** Reads the list above again. */
  onRestored: () => Promise<unknown>;
}) {
  return (
    <DeletedRecordsSection
      countSingular="project"
      deletions={deletions}
      description="Their forms stay in Forms. Restoring a project brings back its members and templates."
      itemTitle={projectTitle}
      load={loadDeletedProjects}
      loadError="Could not load deleted projects."
      onNavigate={onNavigate}
      onRestored={onRestored}
      pathFor={projectPath}
      restore={restoreProject}
      restoreError="Could not restore the project."
      title="Deleted projects"
    />
  );
}
