import type { BadgeTone } from "@balebase/ui/react";
import type { Issue } from "@balebase/validators/issues";

const priorityTones: Record<Issue["priority"], BadgeTone> = {
  critical: "danger",
  high: "danger",
  low: "neutral",
  medium: "warning",
};

/** Maps an issue priority to its shared badge tone across workspace and form views. */
export function issuePriorityTone(priority: Issue["priority"]): BadgeTone {
  return priorityTones[priority];
}

/** Maps an issue status to its shared badge tone across workspace and form views. */
export function issueStatusTone(status: Issue["status"]): BadgeTone {
  return status === "resolved" ? "success" : "warning";
}
