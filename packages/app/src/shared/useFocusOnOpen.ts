import { useEffect, useRef } from "react";

/**
 * Focuses a form's field as the form opens, since what opened it is gone;
 * `select` also selects its text. Only then: a page shown again (see
 * `PageStack`) with the form still open must stay at the place it was left.
 */
export function useFocusOnOpen<T extends HTMLInputElement | HTMLSelectElement>({
  open = true,
  select = false,
}: {
  /** False for a form that is simply there, which leaves focus alone. */
  open?: boolean;
  select?: boolean;
} = {}) {
  const field = useRef<T>(null);
  const opened = useRef(false);
  useEffect(() => {
    const opening = open && !opened.current;
    opened.current = open;
    if (!opening) return;
    field.current?.focus();
    if (select && field.current && "select" in field.current)
      field.current.select();
  }, [open, select]);
  return field;
}
