import { widgetCreateNote } from "@fm/api";
import { registerAndroidWidgets } from "@fm/widgets/android";
import { Linking } from "react-native";

import { strings } from "../i18n/strings.ts";
import { NEW_NOTE_ACTION, renderNotesWidget } from "./android.tsx";
import { noteLink } from "./declarations.ts";
import { notesWidgetController } from "./runtime.ts";

export function registerNotesWidgets(): void {
  registerAndroidWidgets({
    controller: notesWidgetController,
    render: renderNotesWidget,
    actions: {
      [NEW_NOTE_ACTION]: async (_data, widgetId) => {
        let noteId = "";
        const outcome = await notesWidgetController.act(widgetId, async (clients) => {
          const note = await widgetCreateNote(clients, { title: strings.widgets.newNoteTitle });
          noteId = note?.id ?? "";
        });
        if (outcome !== "ok") return;
        await notesWidgetController.refreshAll();
        if (noteId) await Linking.openURL(noteLink(noteId)).catch(() => undefined);
      },
    },
  });
}
