import { useEffect, useState } from "react";

export function useClipboard() {
  const [notice, setNotice] = useState<{
    message: string;
    tone: "danger" | "success";
  }>();
  // A page shown again (see `PageStack`) has no news left to tell.
  useEffect(() => () => setNotice(undefined), []);
  async function copy(
    text: string,
    message = "Copied to clipboard.",
    failure = "Copy failed. Select it and copy manually.",
  ) {
    setNotice(undefined);
    try {
      await navigator.clipboard.writeText(text);
      setNotice({ message, tone: "success" });
    } catch {
      setNotice({ message: failure, tone: "danger" });
    }
  }
  return { copy, notice };
}
