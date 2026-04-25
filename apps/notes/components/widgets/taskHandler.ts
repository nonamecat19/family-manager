import { widgetCreateNote } from "@fm/api";
import { registerAndroidWidgets } from "@fm/widgets/android";
import { Linking } from "react-native";

import { NEW_NOTE_ACTION, renderNotesWidget } from "./render.ts";
import { noteLink } from "./declarations.ts";
import { notesWidgetController } from "./runtime.ts";
import { widgetTranslator } from "./strings.ts";

export function registerNotesWidgets(): void {
  registerAndroidWidgets({
    controller: notesWidgetController,
    render: renderNotesWidget,
    actions: {
      [NEW_NOTE_ACTION]: async (_data, widgetId) => {
        const t = await widgetTranslator();
        let noteId = "";
        const outcome = await notesWidgetController.act(widgetId, async (clients) => {
          const note = await widgetCreateNote(clients, { title: t("widgets.newNoteTitle") });
          noteId = note?.id ?? "";
        });
        if (outcome !== "ok") return;
        await notesWidgetController.refreshAll();
        if (noteId) await Linking.openURL(noteLink(noteId)).catch(() => undefined);
      },
    },
  });
}
