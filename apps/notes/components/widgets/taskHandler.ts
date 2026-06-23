import { widgetCreateNote } from "@fm/api";
import { widgetSetChecked } from "@fm/api/note-widgets";
import { registerAndroidWidgets } from "@fm/widgets/android";
import { Linking } from "react-native";

import { headlessI18n } from "../i18n/index.ts";
import { TICK_ACTION } from "./content.ts";
import { NEW_NOTE_ACTION, renderNotesWidget } from "./render.ts";
import { noteLink } from "./declarations.ts";
import { notesWidgetController } from "./runtime.ts";
import { currentOwner } from "./session.ts";

export function registerNotesWidgets(): void {
  registerAndroidWidgets({
    controller: notesWidgetController,
    render: renderNotesWidget,
    actions: {
      [TICK_ACTION]: async ({ owner, noteId, blockId, done }, widgetId) => {
        if (!owner || !noteId || !blockId || owner !== (await currentOwner())) {
          await notesWidgetController.refresh(widgetId);
          return;
        }
        await notesWidgetController.act(widgetId, (clients) =>
          widgetSetChecked(clients, { noteId, blockId, done: done === "1" }),
        );
      },
      [NEW_NOTE_ACTION]: async (_data, widgetId) => {
        if (!(await currentOwner())) {
          await notesWidgetController.refresh(widgetId);
          return;
        }
        const { t } = await headlessI18n();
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
