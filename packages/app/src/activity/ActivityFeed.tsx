import {
  Badge,
  Banner,
  Button,
  Card,
  EmptyState,
  LoadingState,
  PageSection,
} from "@balebase/ui/react";
import type {
  ActivityActor,
  ActivityEvent,
  ActivityResourceType,
} from "@balebase/validators/activity";
import { useCallback } from "react";
import { InfiniteScroll } from "../shared/InfiniteScroll";
import { formatDateTime } from "../shared/labels";
import { useCursorPages } from "../shared/useCursorPages";
import {
  ActivityDetails,
  actionLabels,
  activitySummary,
} from "./ActivityDetails";
import { activityLinkLabel, activityPath } from "./activityPaths";
import { type ActivitySource, listActivity } from "./activitySource";
import { actorDetail, actorName } from "./systemActivity";

export function ActivityFeed({
  compact = false,
  guard,
  onNavigate,
  refreshKey,
  resourceType,
  source,
  title,
}: {
  compact?: boolean;
  /** Wraps each request, as a page's handling of refusals. */
  guard?: (<T>(work: Promise<T>) => Promise<T>) | undefined;
  onNavigate?: (pathname: string) => void;
  refreshKey?: unknown;
  resourceType?: ActivityResourceType | undefined;
  source?: ActivitySource;
  title?: string;
}) {
  const {
    error,
    generation,
    items,
    loadMore,
    loadingMore,
    nextCursor,
    refreshing,
    reload,
  } = useActivityPage(source, refreshKey, resourceType, guard);
  return (
    <PageSection
      className={compact ? "activityFeedCompact" : undefined}
      actions={
        <Button icon="refresh" onClick={reload} size="sm">
          Refresh activity
        </Button>
      }
      title={title ?? (compact ? "Recent activity" : "Activity")}
    >
      {error && <Banner tone="danger">{error}</Banner>}
      {items ? (
        <ActivityList
          compact={compact}
          events={items}
          onNavigate={source ? undefined : onNavigate}
        />
      ) : (
        !error && <LoadingState label="Loading activity…" />
      )}
      {items && nextCursor && (
        <InfiniteScroll
          autoLoad={!error}
          busy={loadingMore}
          cursor={nextCursor}
          disabled={refreshing}
          key={generation}
          onLoadMore={loadMore}
        >
          Load more activity
        </InfiniteScroll>
      )}
    </PageSection>
  );
}

function useActivityPage(
  source: ActivitySource,
  refreshKey: unknown,
  resourceType: ActivityResourceType | undefined,
  guard: (<T>(work: Promise<T>) => Promise<T>) | undefined,
) {
  const sourceId = source?.id;
  const sourceType = source?.type;
  const fetchPage = useCallback(
    async (cursor?: string) => {
      const request = listActivity(
        sourceId && sourceType ? { id: sourceId, type: sourceType } : undefined,
        cursor,
        resourceType,
      );
      const page = await (guard ? guard(request) : request);
      return { items: page.events, nextCursor: page.nextCursor };
    },
    [guard, sourceId, sourceType, resourceType],
  );
  return useCursorPages(fetchPage, "Could not load activity.", refreshKey);
}

function ActivityList({
  compact,
  events,
  onNavigate,
}: {
  compact: boolean;
  events: ActivityEvent[];
  onNavigate?: ((pathname: string) => void) | undefined;
}) {
  if (!events.length)
    return (
      <EmptyState compact icon="history" title="No activity yet">
        Saved changes will appear here.
      </EmptyState>
    );
  return (
    <Card flush>
      <ol aria-label="Activity history" className="rowList activityList">
        {events.map((event) =>
          compact ? (
            <CompactActivityRow
              event={event}
              key={event.id}
              onNavigate={onNavigate}
            />
          ) : (
            <ActivityRow event={event} key={event.id} onNavigate={onNavigate} />
          ),
        )}
      </ol>
    </Card>
  );
}

function ActivityActorHeading({ event }: { event: ActivityEvent }) {
  return (
    <>
      <strong title={actorDetail(event.actor)}>{actorName(event.actor)}</strong>
      <ApiKeyAttribution actor={event.actor} />{" "}
      {actionLabels[event.action] ?? event.action}
    </>
  );
}

function CompactActivityRow({
  event,
  onNavigate,
}: {
  event: ActivityEvent;
  onNavigate: ((pathname: string) => void) | undefined;
}) {
  const href = activityPath(event);
  return (
    <li className="row activityRow activityRowCompact">
      <div className="activityCompactHeading">
        <p className="activityHeading">
          <ActivityActorHeading event={event} />
          {onNavigate && (
            <>
              {" · "}
              {href ? (
                <Button
                  aria-label={`${activityLinkLabel(event)}: ${event.root.label}`}
                  className="activityResource"
                  onClick={() => onNavigate(href)}
                  size="sm"
                  variant="link"
                >
                  {event.root.label}
                </Button>
              ) : (
                event.root.label
              )}
            </>
          )}
          {event.historical && (
            <span className="activityHistorical">
              <Badge>From existing records</Badge>
            </span>
          )}
        </p>
        <time className="activityTime" dateTime={event.occurredAt}>
          {formatDateTime(event.occurredAt)}
        </time>
      </div>
      <details className="activityDisclosure">
        <summary>
          <span className="activitySummary">{activitySummary(event)}</span>
        </summary>
        <div className="activityExpanded">
          <p className="activityMeta">{actorDetail(event.actor)}</p>
          <ActivityDetails event={event} />
        </div>
      </details>
    </li>
  );
}

function ActivityRow({
  event,
  onNavigate,
}: {
  event: ActivityEvent;
  onNavigate: ((pathname: string) => void) | undefined;
}) {
  const href = activityPath(event);
  return (
    <li className="row activityRow">
      <div className="rowMain activityMain">
        <p className="activityHeading">
          <ActivityActorHeading event={event} />
        </p>
        <p className="activityMeta">
          {actorDetail(event.actor)} ·{" "}
          <time dateTime={event.occurredAt}>
            {formatDateTime(event.occurredAt)}
          </time>
        </p>
        {onNavigate && <p className="activityRoot">{event.root.label}</p>}
        <ActivityDetails event={event} />
        {event.historical && (
          <span>
            <Badge>From existing records</Badge>
          </span>
        )}
      </div>
      {onNavigate && href && (
        <Button onClick={() => onNavigate(href)} size="sm">
          {activityLinkLabel(event)}
        </Button>
      )}
    </li>
  );
}

const channelLabels = { mcp: "MCP", rest: "API" } as const;

/** Names the API key, if any, that the actor made a change through. */
export function ApiKeyAttribution({ actor }: { actor: ActivityActor }) {
  if (!actor.apiKey) return null;
  const { channel, name } = actor.apiKey;
  return (
    <span
      className="activityApiKey"
      title={`API key, called through ${channel === "mcp" ? "MCP" : "the REST API"}`}
    >
      {` via ${name} (${channelLabels[channel]})`}
    </span>
  );
}
