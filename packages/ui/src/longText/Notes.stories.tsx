import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, within } from "storybook/test";

import { Chip } from "../actions/Chip.tsx";
import { ListHeader } from "../data/ListHeader.tsx";
import { UndoBar } from "../notes/History.tsx";
import { NoteRow } from "../notes/NoteSummary.tsx";
import { FailureNote, StatusStrip } from "../notes/Unsent.tsx";
import { type Exemptions, fits, largeEnglish, largeUkrainian, LongTextFrame, narrowPseudo, narrowUkrainian, textsFor } from "./frame.tsx";

const press = fn();

const clamped = {
  noteTitle: "NoteRow clamps the title to one line by design; the whole title is in the row's accessible name and the note opens on tap.",
  notePreview: "NoteRow clamps the preview to two lines by design; the whole preview is in the row's accessible name and the note opens on tap.",
};
const undoAction =
  "UndoBar keeps its action on the same line as the message, so at 200% text a long action runs to or past the bar's edge. Reported to the design lane (0011 d14).";

async function notesFit(
  context: { canvasElement: HTMLElement; globals: Record<string, unknown> },
  extra: Exemptions = {},
  clamping: Exemptions = clamped,
) {
  const s = textsFor(context.globals);
  const names = within(context.canvasElement)
    .getAllByRole("button")
    .map((button) => button.getAttribute("aria-label") ?? button.textContent ?? "");
  await expect(names.some((name) => name.includes(s.noteTitle) && name.includes(s.notePreview))).toBe(true);
  await fits({ ...clamping, ...extra })(context);
}

const meta = {
  title: "Long text/Notes",
  args: { narrow: true },
  render: ({ narrow }, { globals }) => {
    const s = textsFor(globals);
    return (
      <LongTextFrame narrow={narrow}>
        <ListHeader
          title={s.notesHeading}
          count={128}
          actions={
            <>
              <Chip label={s.sortUpdated} onPress={press} active tone="accent2" />
              <Chip label={s.cardsView} onPress={press} active tone="accent2" />
            </>
          }
        />
        <StatusStrip tone="offline" label={s.savedOnDevice} onPress={press} />
        <StatusStrip tone="failed" label={s.offline} />
        <NoteRow
          title={s.noteTitle}
          preview={s.notePreview}
          meta={s.editedToday}
          access="shared"
          accessLabel={s.everyone}
          progress={{ done: 2, total: 5, label: s.twoOfFive }}
          onPress={press}
        />
        <FailureNote message={s.taskFailed} />
        <UndoBar message={s.trashed} actionLabel={s.undo} onAction={press} />
        <UndoBar message={s.connectFailed} actionLabel={s.reopenTask} onAction={press} />
      </LongTextFrame>
    );
  },
  play: (context) => notesFit(context),
} satisfies Meta<{ narrow: boolean }>;

export default meta;

type Story = StoryObj<typeof meta>;

export const UkrainianNarrowPhone: Story = {
  ...narrowUkrainian,
  play: (context) => notesFit(context, {}, { noteTitle: clamped.noteTitle }),
};

export const PseudoNarrowPhone: Story = narrowPseudo;

export const UkrainianLargeText: Story = { ...largeUkrainian, play: (context) => notesFit(context, { reopenTask: undoAction }) };

export const EnglishLargeText: Story = { ...largeEnglish, play: (context) => notesFit(context, { reopenTask: undoAction }) };
