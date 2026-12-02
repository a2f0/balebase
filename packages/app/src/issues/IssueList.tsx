import type { IssueFilters } from "@balebase/client-sdk";
import {
  Badge,
  Banner,
  Button,
  Card,
  EmptyState,
  Icon,
  LoadingState,
} from "@balebase/ui/react";
import { useCallback } from "react";
import { balebase } from "../balebase";
import { AppLink } from "../shared/AppLink";
import { InfiniteScroll } from "../shared/InfiniteScroll";
import { formatLabel } from "../shared/labels";
import { useCursorPages } from "../shared/useCursorPages";
import { issuePath } from "../workspace/workspacePaths";
import { issuePriorityTone, issueStatusTone } from "./issueBadges";

export function IssueList({
  filters,
  onNavigate,
}: {
  filters: IssueFilters;
  onNavigate: (path: string) => void;
}) {
  const fetchPage = useCallback(
    async (cursor?: string) => {
      const page = await balebase().api.issues.list(filters, cursor);
      return { items: page.issues, nextCursor: page.nextCursor };
    },
    [filters],
  );
  const {
    error,
    generation,
    items,
    loadMore,
    loadingMore,
    nextCursor,
    refreshing,
    reload,
  } = useCursorPages(fetchPage, "Could not load issues.");
  return (
    <div className="stack">
      {error && (
        <Banner
          tone="danger"
          actions={
            <Button size="sm" onClick={reload}>
              Reload issues
            </Button>
          }
        >
          {error}
        </Banner>
      )}
      {!items && !error && <LoadingState label="Loading issues…" />}
      {items &&
        (items.length ? (
          <Card flush>
            <ul aria-label="Issues" className="rowList">
              {items.map((issue) => (
                <li className="row rowInteractive issueRow" key={issue.id}>
                  <span className="iconTile">
                    <Icon name="issues" size={20} />
                  </span>
                  <div className="rowMain">
                    <AppLink
                      className="rowTitle rowTarget truncate"
                      href={issuePath(issue.id)}
                      onNavigate={onNavigate}
                    >
                      {issue.title}
                    </AppLink>
                    <span className="rowMeta truncate">
                      {issue.target.label} ·{" "}
                      {issue.assignedTo?.name ||
                        issue.assignedTo?.email ||
                        "Unassigned"}
                    </span>
                  </div>
                  <div className="cluster issueBadges">
                    <Badge tone={issuePriorityTone(issue.priority)}>
                      {formatLabel(issue.priority)}
                    </Badge>
                    <Badge dot tone={issueStatusTone(issue.status)}>
                      {formatLabel(issue.status)}
                    </Badge>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        ) : (
          <EmptyState icon="issues" title="No issues match these filters">
            Raise an issue to track something that needs attention.
          </EmptyState>
        ))}
      {items && nextCursor && (
        <InfiniteScroll
          autoLoad={!error}
          busy={loadingMore}
          cursor={nextCursor}
          disabled={refreshing}
          key={generation}
          onLoadMore={loadMore}
        >
          Load more issues
        </InfiniteScroll>
      )}
    </div>
  );
}
