import { confirmDialog } from "@balebase/ui/react";
import { useEffect } from "react";
import { addNavigationGuard } from "./navigationGuard";

export function confirmDiscardChanges(
  message = "Your template changes have not been saved.",
) {
  return confirmDialog({
    cancelLabel: "Keep editing",
    confirmLabel: "Discard changes",
    message,
    title: "Discard unsaved changes?",
    tone: "danger",
  });
}

/** Warns when the tab closes, with the browser's own prompt: all it allows. */
export function warnBeforeClosing() {
  const close = (event: BeforeUnloadEvent) => {
    event.preventDefault();
    event.returnValue = "";
  };
  window.addEventListener("beforeunload", close);
  return () => window.removeEventListener("beforeunload", close);
}

export function useUnsavedChanges(dirty: boolean, message?: string) {
  useEffect(() => {
    if (!dirty) return;
    const removeGuard = addNavigationGuard(() =>
      confirmDiscardChanges(message),
    );
    const stopWarning = warnBeforeClosing();
    return () => {
      removeGuard();
      stopWarning();
    };
  }, [dirty, message]);
}
