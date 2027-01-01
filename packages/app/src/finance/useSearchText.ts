import { useCallback, useEffect, useState } from "react";

/** Typing this long ago is done. */
export const searchPauseMs = 300;

/**
 * Search text that narrows a list as it is typed, and is saved (to the
 * address) once typing pauses: browsers refuse an address that changes with
 * every key. Returns the text and how to type it.
 */
export function useSearchText(saved: string, save: (text: string) => void) {
  const [typed, setTyped] = useState<{ over: string; text: string }>();
  // What was typed over other text, as before a Clear or Back, is gone.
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
