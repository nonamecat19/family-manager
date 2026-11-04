import { useEffect, useRef } from "react";

import { fromBrowser, type Picked } from "./device.web.ts";

export function usePasteAndDrop(enabled: boolean, onFiles: (picked: Picked[]) => void): void {
  const latest = useRef(onFiles);
  latest.current = onFiles;

  useEffect(() => {
    if (!enabled) return;
    const take = (files: FileList | null | undefined, event: Event) => {
      if (!files || files.length === 0) return;
      event.preventDefault();
      latest.current(fromBrowser(files));
    };
    const onPaste = (event: ClipboardEvent) => take(event.clipboardData?.files, event);
    const onDrop = (event: DragEvent) => take(event.dataTransfer?.files, event);
    const onDragOver = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
    };
    document.addEventListener("paste", onPaste);
    document.addEventListener("drop", onDrop);
    document.addEventListener("dragover", onDragOver);
    return () => {
      document.removeEventListener("paste", onPaste);
      document.removeEventListener("drop", onDrop);
      document.removeEventListener("dragover", onDragOver);
    };
  }, [enabled]);
}
