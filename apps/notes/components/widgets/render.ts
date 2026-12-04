import { buildTile, readSnapshot, type TileButton } from "@fm/widgets";
import { renderTile } from "@fm/widgets/android";
import type { WidgetInfo } from "react-native-android-widget";

import { headlessI18n } from "../i18n/index.ts";
import { tileContent, tileTitle } from "./content.ts";
import { noteLink, notesWidgets } from "./declarations.ts";
import { snapshotFor } from "./owned.ts";
import { isContentHidden } from "./privacy.ts";
import { currentOwner } from "./session.ts";

export const NEW_NOTE_ACTION = "FM_NEW_NOTE";

export async function renderNotesWidget(widgetId: string, info: WidgetInfo) {
  const { t } = await headlessI18n();
  const owner = await currentOwner();
  const hidden = isContentHidden();
  const snapshot = snapshotFor(readSnapshot(widgetId), owner);
  const checklist = widgetId === "NotesChecklist";
  const buttons: TileButton[] =
    widgetId === "NotesNew"
      ? [{ label: t("widgets.newNoteAction"), action: NEW_NOTE_ACTION }]
      : [];
  const model = buildTile({
    title: tileTitle(widgetId, snapshot?.data ?? null, hidden, t),
    uri: `${notesWidgets.scheme}://`,
    snapshot,
    labels: {
      signIn: t("widgets.signIn"),
      errorTitle: t("widgets.errorTitle"),
      retry: t("widgets.retry"),
      emptyTitle: t(checklist ? "widgets.checklistEmptyTitle" : "widgets.emptyTitle"),
      emptyBody: t(checklist ? "widgets.checklistEmptyBody" : "widgets.emptyBody"),
      updatedAt: (when) => t("widgets.updatedAt", { when }),
    },
    buttons,
    content: (data) => tileContent({ widgetId, data, owner, hidden, link: noteLink, t }),
  });
  return renderTile(model, info);
}
