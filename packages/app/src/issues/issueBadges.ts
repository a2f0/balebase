import type { BadgeTone } from "@balebase/ui/react";

const priorityTones: Record<string, BadgeTone> = {
  critical: "danger",
  high: "danger",
  low: "neutral",
  medium: "warning",
};

/** Maps an issue priority to its shared badge tone across workspace and form views. */
export function issuePriorityTone(priority: string): BadgeTone {
  return priorityTones[priority] ?? "neutral";
}

/** Maps an issue status to its shared badge tone across workspace and form views. */
export function issueStatusTone(status: string): BadgeTone {
  return status === "resolved" ? "success" : "warning";
}
