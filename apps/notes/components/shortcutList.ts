import type { ShortcutGroup } from "@fm/ui/notes";
import { useMemo } from "react";

import { useI18n } from "./i18n/index.ts";
import { shortcut } from "./shortcuts.ts";

export function useShortcutGroups(): ShortcutGroup[] {
  const { t } = useI18n();
  return useMemo(
    () => [
      {
        title: t("shortcuts.anywhere"),
        items: [
          { label: t("shortcuts.palette"), keys: shortcut("K") },
          { label: t("shortcuts.newNote"), keys: shortcut("N") },
          { label: t("shortcuts.capture"), keys: "Ctrl+Shift+Space" },
          { label: t("shortcuts.list"), keys: shortcut("/") },
        ],
      },
      {
        title: t("shortcuts.inNote"),
        items: [
          { label: t("shortcuts.focus"), keys: shortcut(".") },
          { label: t("shortcuts.leaveFocus"), keys: "Esc" },
          { label: t("shortcuts.bold"), keys: shortcut("B") },
          { label: t("shortcuts.italic"), keys: shortcut("I") },
          { label: t("shortcuts.strike"), keys: shortcut("Shift+X") },
          { label: t("shortcuts.link"), keys: shortcut("K") },
          { label: t("shortcuts.undo"), keys: shortcut("Z") },
          { label: t("shortcuts.redo"), keys: shortcut("Shift+Z") },
        ],
      },
    ],
    [t],
  );
}
