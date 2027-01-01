import { useCallback, useEffect, useState } from "react";

/** Typing this long ago is done. */
export const searchPauseMs = 300;

/** What was typed over the saved text, and what of it is being saved. */
interface Typed {
  over: string;
  saving?: string | undefined;
  text: string;
}

/**
 * Search text that narrows a list as it is typed, and is saved (to the
 * address) once typing pauses: browsers refuse an address that changes with
 * every key. Returns the text and how to type it.
 */
export function useSearchText(saved: string, save: (text: string) => void) {
  const [stored, setTyped] = useState<Typed>();
  const typed = typedOver(saved, stored);
  if (typed !== stored) setTyped(typed);
  const text = typed?.text ?? saved;
  useEffect(() => {
    if (text === saved) return;
    const timer = setTimeout(() => {
      setTyped((typed) => typed && { ...typed, saving: text });
      save(text);
    }, searchPauseMs);
    return () => clearTimeout(timer);
  }, [save, saved, text]);
  const type = useCallback(
    (text: string) =>
      setTyped((typed) => ({ over: saved, saving: typed?.saving, text })),
    [saved],
  );
  return [text, type] as const;
}

/**
 * What is typed once `saved` is the saved text. Any change to that, such as a
 * Clear or Back, discards it for good; but a save keeps what was typed since.
 */
function typedOver(saved: string, typed: Typed | undefined) {
  if (!typed || typed.over === saved) return typed;
  return typed.saving === saved && typed.text !== saved
    ? { over: saved, text: typed.text }
    : undefined;
}
