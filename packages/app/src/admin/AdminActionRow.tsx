import { ContextMenu, MenuButton } from "@balebase/ui/react";
import type { MouseEvent, ReactNode } from "react";

interface RowPage {
  href: string;
  onNavigate: (pathname: string) => void;
}

/**
 * A root admin table row whose actions open from its last cell's menu button,
 * or by right-clicking (or pressing the menu key) anywhere on the row. With
 * `page`, a plain click elsewhere on the row opens that page, as a member row
 * does under People; keyboard users reach it through a link in the row.
 */
export function AdminActionRow({
  busy = false,
  children,
  deletionDisabled,
  disabled = false,
  extraItems = [],
  label,
  name,
  onSelect,
  page,
  pending,
}: {
  busy?: boolean;
  /** The row's cells before its actions cell. */
  children: ReactNode;
  /** Disables only the deletion item; defaults to `disabled`. */
  deletionDisabled?: boolean;
  /** Keeps the menu closed, as while another row's action runs. */
  disabled?: boolean;
  /** Further actions listed after the deletion item. */
  extraItems?: readonly {
    disabled?: boolean;
    icon: "list" | "lock";
    id: string;
    label: string;
    onSelect: () => void;
  }[];
  label: string;
  name: string;
  onSelect: () => void;
  /** The record's page, opened by clicking the row. */
  page?: RowPage | undefined;
  pending: boolean;
}) {
  const menuLabel = `Actions for ${name}`;
  return (
    <ContextMenu
      disabled={disabled}
      items={[
        {
          disabled: (deletionDisabled ?? disabled) || busy,
          icon: pending ? "restore" : "trash",
          id: pending ? "restore" : "delete",
          label,
          onSelect,
        },
        ...extraItems.map((item) => ({
          ...item,
          disabled: item.disabled || busy,
        })),
      ]}
      label={menuLabel}
    >
      {(row, menuButton) => (
        <tr
          {...row}
          className={page ? "adminRowLink" : undefined}
          onClick={page && ((event) => openPage(event, page))}
        >
          {children}
          <td className="adminActions tableActions">
            <MenuButton
              {...menuButton}
              busy={busy}
              disabled={disabled}
              label={menuLabel}
            />
          </td>
        </tr>
      )}
    </ContextMenu>
  );
}

/**
 * Opens the row's page on a plain primary click, leaving the row's own links
 * and buttons, modified clicks, and text selection alone.
 */
function openPage(event: MouseEvent<HTMLElement>, page: RowPage) {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    (event.target instanceof Element &&
      event.target.closest("a, button, input, select, textarea, label")) ||
    window.getSelection()?.toString()
  ) {
    return;
  }
  page.onNavigate(page.href);
}
