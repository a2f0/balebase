import { useCallback, useEffect, useState } from "react";

/** Typing this long ago is done. */
export const searchPauseMs = 300;

/**
 * Search text that narrows a list as it is typed, and is saved (to the
 * address) once typing pauses: browsers refuse an address that changes with
 * every key. Returns the text and how to type it.
 */
export function useSearchText(saved: string, save: (text: string) => void) {
  /** What was typed since the last save, over the text then saved. */
  const [typed, setTyped] = useState<{ over: string; text: string }>();
  // Gone for good once the saved text changes: by this save, a Clear or Back.
  if (typed && typed.over !== saved) setTyped(undefined);
  const text = typed?.over === saved ? typed.text : saved;
  useEffect(() => {
    if (text === saved) return;
    const timer = setTimeout(() => save(text), searchPauseMs);
    return () => clearTimeout(timer);
  }, [save, saved, text]);
  const type = useCallback(
    (text: string) => setTyped({ over: saved, text }),
    [saved],
  );
  return [text, type] as const;
}
