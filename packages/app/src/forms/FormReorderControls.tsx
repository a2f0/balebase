import { ContextMenu, cx, Icon } from "@balebase/ui/react";
import type { ReactNode } from "react";
import type { useReorderDrag } from "./useReorderDrag";

type ReorderDrag = ReturnType<typeof useReorderDrag>;

export interface ReorderableProps {
  count: number;
  entry: ReturnType<ReorderDrag["entryState"]>;
  handle: ReturnType<ReorderDrag["handleProps"]>;
  index: number;
  /** Moves the entry one place up (-1) or down (1). */
  onShift: (step: -1 | 1) => void;
}

export type FocusTarget = "handle" | "number";

/**
 * Moving an entry re-inserts its element, which drops focus. Put focus back
 * on the control that moved it once the new order is drawn.
 */
export function refocus(target: FocusTarget, entryId: string) {
  const key = `${target}-${entryId}`;
  requestAnimationFrame(() => {
    // Compared, not interpolated into a selector, so any ID is safe.
    for (const element of document.querySelectorAll<HTMLElement>(
      "[data-reorder-focus]",
    )) {
      if (element.getAttribute("data-reorder-focus") === key) element.focus();
    }
  });
}

/** Marks a reorderable entry, and shows it lifted or as the drop point. */
export function entryProps(
  entry: ReturnType<ReorderDrag["entryState"]>,
  className: string,
) {
  return {
    className: cx(
      className,
      "formReorderEntry",
      entry.dragging && "formDragging",
      entry.drop === "before" && "formDropBefore",
      entry.drop === "after" && "formDropAfter",
    ),
    "data-reorder-item": "",
    style: entry.dragging
      ? { transform: `translateY(${entry.offset}px)` }
      : undefined,
  };
}

/** Drags the entry; the arrow keys move it one place at a time too. */
export function ReorderHandle({
  entryId,
  handle,
  label,
}: {
  entryId: string;
  handle: ReturnType<ReorderDrag["handleProps"]>;
  label: string;
}) {
  return (
    <button
      {...handle}
      aria-label={`Reorder ${label.toLowerCase()}`}
      className="formDragHandle"
      data-reorder-focus={`handle-${entryId}`}
      title="Drag, or use the arrow keys, to reorder"
      type="button"
    >
      <Icon name="drag" size={16} />
    </button>
  );
}

/** The entry's number, which opens Move up and Move down. */
export function PositionMenu({
  children,
  className,
  count,
  entryId,
  index,
  label,
  onShift,
}: {
  children: ReactNode;
  className: string;
  count: number;
  entryId: string;
  index: number;
  label: string;
  onShift: (step: -1 | 1) => void;
}) {
  return (
    <ContextMenu
      items={[
        {
          disabled: index === 0,
          icon: "arrowUp",
          id: "up",
          label: "Move up",
          onSelect: () => onShift(-1),
        },
        {
          disabled: index === count - 1,
          icon: "arrowDown",
          id: "down",
          label: "Move down",
          onSelect: () => onShift(1),
        },
      ]}
      label={`${label} order`}
      openOnClick
    >
      {(props) => (
        <button
          {...props}
          aria-haspopup="menu"
          aria-label={`${label} order`}
          className={className}
          data-reorder-focus={`number-${entryId}`}
          type="button"
        >
          {children}
        </button>
      )}
    </ContextMenu>
  );
}
