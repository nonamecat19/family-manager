import { useCallback, useState } from "react";
import { Platform } from "react-native";

import { isContentHidden, storeContentHidden } from "./privacy.ts";
import { notesWidgetController } from "./runtime.ts";

export interface HiddenContent {
  hidden: boolean;
  setHidden: (hidden: boolean) => void;
}

export function useHiddenContent(): HiddenContent | null {
  const [hidden, show] = useState(isContentHidden);
  const setHidden = useCallback((next: boolean) => {
    storeContentHidden(next);
    show(isContentHidden());
    notesWidgetController.invalidate();
    void notesWidgetController.refreshAll().catch(() => undefined);
  }, []);
  return Platform.OS === "android" ? { hidden, setHidden } : null;
}
