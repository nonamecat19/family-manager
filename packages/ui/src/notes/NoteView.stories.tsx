import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { View } from "react-native";
import { expect, fn, within } from "storybook/test";

import { Text } from "../text/Text.tsx";
import { MemberRows, NoteDesktop, NotePhone, NotePhoneBar, NoteToolbar, SharedWithMe } from "./NoteView.tsx";
import { ShareSheet } from "./SharePanel.tsx";
import { SyncState } from "./SyncState.tsx";

const words = {
  w0: "Bring the warm jackets.",
  w1: "Back",
  w2: "Trip",
  w3: "Saved",
  w4: "Comments",
  w5: "Focus",
  w6: "Ctrl+.",
  w7: "Star",
  w8: "Share",
  w9: "More",
  w10: "Назад",
  w11: "Поділитися",
  w12: "Ще",
  w13: "На пристрої",
  w14: "Shared with me",
  w15: "Nothing shared yet",
  w16: "Shared notes appear here.",
  w17: "Share the note",
  w18: "Stop sharing",
  w19: "Коментарі",
  w20: "Історія та дії",
  w21: "Режим зосередження",
  w22: "Позначити зірочкою",
  w23: "Збережено на пристрої, буде надіслано, коли з’явиться зв’язок",
  w24: "Список покупок на вихідні",
};

const body = <Text>{words.w0}</Text>;

const meta = {
  title: "Notes/NoteView",
  component: NoteDesktop,
  subcomponents: { NoteToolbar, NotePhone, NotePhoneBar, SharedWithMe, MemberRows, ShareSheet },
  args: {
    toolbar: null,
    notice: "Kept on this device.",
    meta: ["Created 3 June", "Version 7"],
    editor: body,
    files: null,
    footnote: "You can read this note but not change it.",
    bar: null,
    panel: null,
    overlays: null,
    wide: true,
  },
} satisfies Meta<typeof NoteDesktop>;

export default meta;

type Story = StoryObj<typeof meta>;

const desktopPane =
  "NoteDesktop is the desktop note pane; at the 390 px pseudo width its toolbar overflows in English as well. The desktop widths are covered by the visual tests.";

export const Views: Story = {
  parameters: {
    pseudo: {
      exempt: {
        "Share": desktopPane,
        "More": desktopPane,
        "Star": desktopPane,
        "Kept on this device.": desktopPane,
      },
    },
  },
  render: (args) => (
    <View style={{ gap: 16 }}>
      <View style={{ height: 220 }}>
        <NoteDesktop
          {...args}
          toolbar={
            <NoteToolbar
              compact={false}
              focus={false}
              back={{ label: words.w1, onPress: fn() }}
              breadcrumb="Home /"
              title={words.w2}
              status={<SyncState testID="sync-note.saved" label={words.w3} failed={false} oneLine />}
              panes={[{ icon: "chat-teardrop-text", label: words.w4, active: true, onPress: fn(), testID: "pane-comments" }]}
              focusToggle={{ icon: "arrows-out-line-vertical", label: words.w5, hint: words.w6, active: false, onPress: fn(), testID: "pane-focus" }}
              star={{ label: words.w7, active: true, onPress: fn() }}
              share={{ label: words.w8, onPress: fn() }}
              more={{ label: words.w9, onPress: fn() }}
              people={{ names: ["Olena", "Andrii"], text: "Olena · 5 min" }}
            />
          }
        />
      </View>
      <View style={{ height: 200 }}>
        <NotePhone
          header={<NotePhoneBar back={{ label: words.w10, onPress: fn() }} place="Дім" names={["Олена"]} share={{ label: words.w11, onPress: fn() }} more={{ label: words.w12, onPress: fn() }} />}
          notice={undefined}
          status={<SyncState testID="sync-note.savedOnDevice" label={words.w13} failed={false} />}
          edited="Олена · 5 хв"
          editor={body}
          files={null}
          footnote={undefined}
          comments={null}
          bar={null}
        />
      </View>
      <SharedWithMe
        title={words.w14}
        wide={false}
        count="1"
        notebooks={[{ id: "b1", name: "Home", count: "12 notes" }]}
        onOpenNotebook={fn()}
        notes={[]}
        onOpenNote={fn()}
        empty={{ title: words.w15, body: words.w16 }}
      >
        <MemberRows members={[{ id: "u1", name: "Olena", email: "olena@example.com" }]} />
      </SharedWithMe>
      <ShareSheet
        visible={false}
        title={words.w17}
        onClose={fn()}
        failure={undefined}
        intro="Notes are private until you share them."
        audience="me"
        audienceLabels={{ me: "Only me", family: "Everyone", people: "Chosen people" }}
        accessLabels={{ view: "View", edit: "Edit" }}
        removeLabel={words.w18}
        familyAccess={undefined}
        people={[]}
        inheritedTitle={undefined}
        inherited={[]}
        busy={false}
        onAudience={fn()}
        onFamilyAccess={fn()}
        onPersonAccess={fn()}
        onPersonRemove={fn()}
      />
    </View>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId("pane-comments")).toHaveAttribute("aria-pressed", "true");
    await expect(canvas.getByTestId("note-back")).toBeVisible();
    await expect(canvas.getByText("olena@example.com")).toBeVisible();
  },
};

const NOTE_COLUMN_AT_1024 = 466;
const FULL_TOOLBAR_MIN = 880;

function ukrainianToolbar(compact: boolean) {
  return (
    <NoteToolbar
      compact={compact}
      focus={false}
      back={{ label: words.w10, onPress: fn() }}
      breadcrumb="Дім /"
      title={words.w24}
      status={<SyncState testID="sync-note.savedOnDevice" label={words.w23} failed={false} oneLine />}
      panes={[
        { icon: "chat-teardrop-text", label: words.w19, active: false, onPress: fn(), testID: "pane-comments" },
        { icon: "clock-counter-clockwise", label: words.w20, active: false, onPress: fn(), testID: "pane-history" },
      ]}
      focusToggle={{ icon: "arrows-out-line-vertical", label: words.w21, hint: words.w6, active: false, onPress: fn(), testID: "pane-focus" }}
      star={{ label: words.w22, active: false, onPress: fn() }}
      share={{ label: words.w11, onPress: fn() }}
      more={{ label: words.w12, onPress: fn() }}
      people={{ names: ["Олена", "Андрій"], text: "Олена · 5 хв" }}
    />
  );
}

export const CompactToolbar: Story = {
  tags: ["visual-only-light", "visual-only-desktop"],
  parameters: {
    pseudo: {
      skip: "The two Ukrainian toolbars are laid out in 466 px and 880 px desktop columns, wider than the 390 px pseudo frame; the play function measures them at those widths.",
    },
  },
  render: () => (
    <View style={{ gap: 24 }}>
      <View testID="column-compact" style={{ width: NOTE_COLUMN_AT_1024 }}>
        {ukrainianToolbar(true)}
      </View>
      <View testID="column-full" style={{ width: FULL_TOOLBAR_MIN }}>
        {ukrainianToolbar(false)}
      </View>
    </View>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const box = (element: HTMLElement) => element.getBoundingClientRect();
    for (const [name, next] of [
      ["compact", "pane-focus"],
      ["full", "pane-comments"],
    ] as const) {
      const column = within(canvas.getByTestId(`column-${name}`));
      const edge = box(canvas.getByTestId(`column-${name}`)).right;
      await expect(box(column.getByTestId("note-more")).width).toBeGreaterThan(0);
      await expect(box(column.getByTestId("note-more")).right).toBeLessThanOrEqual(edge);
      await expect(box(column.getByTestId("sync-note.savedOnDevice")).right).toBeLessThanOrEqual(box(column.getByTestId(next)).left);
      await expect(box(column.getByTestId("sync-note.savedOnDevice")).height).toBeLessThan(24);
    }
    for (const name of ["compact", "full"]) {
      await expect(box(within(canvas.getByTestId(`column-${name}`)).getByText(words.w24)).width).toBeGreaterThanOrEqual(64);
    }
    const compact = within(canvas.getByTestId("column-compact"));
    await expect(compact.getByTestId("pane-focus")).toBeVisible();
    await expect(compact.queryByTestId("pane-comments")).toBeNull();
    await expect(compact.queryByRole("button", { name: words.w11 })).toBeNull();
  },
};
