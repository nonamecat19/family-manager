import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { View } from "react-native";
import { expect, fn, within } from "storybook/test";

import { Text } from "../text/Text.tsx";
import { MemberRows, NoteDesktop, NotePhone, NotePhoneBar, NoteToolbar, SharedWithMe } from "./NoteView.tsx";
import { ShareSheet } from "./SharePanel.tsx";
import { SyncState } from "./SyncState.tsx";

const body = <Text>Bring the warm jackets.</Text>;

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

export const Views: Story = {
  render: (args) => (
    <View style={{ gap: 16 }}>
      <View style={{ height: 220 }}>
        <NoteDesktop
          {...args}
          toolbar={
            <NoteToolbar
              focus={false}
              back={{ label: "Back", onPress: fn() }}
              breadcrumb="Home /"
              title="Trip"
              status={<SyncState testID="sync-note.saved" label="Saved" failed={false} />}
              panes={[{ icon: "chat-teardrop-text", label: "Comments", active: true, onPress: fn(), testID: "pane-comments" }]}
              focusToggle={{ icon: "arrows-out-line-vertical", label: "Focus", hint: "Ctrl+.", active: false, onPress: fn(), testID: "pane-focus" }}
              star={{ label: "Star", active: true, onPress: fn() }}
              share={{ label: "Share", onPress: fn() }}
              more={{ label: "More", onPress: fn() }}
              people={{ names: ["Olena", "Andrii"], text: "Olena · 5 min" }}
            />
          }
        />
      </View>
      <View style={{ height: 200 }}>
        <NotePhone
          header={<NotePhoneBar back={{ label: "Назад", onPress: fn() }} place="Дім" names={["Олена"]} share={{ label: "Поділитися", onPress: fn() }} more={{ label: "Ще", onPress: fn() }} />}
          notice={undefined}
          status={<SyncState testID="sync-note.savedOnDevice" label="На пристрої" failed={false} />}
          edited="Олена · 5 хв"
          editor={body}
          files={null}
          footnote={undefined}
          comments={null}
          bar={null}
        />
      </View>
      <SharedWithMe
        title="Shared with me"
        wide={false}
        count="1"
        notebooks={[{ id: "b1", name: "Home", count: "12 notes" }]}
        onOpenNotebook={fn()}
        notes={[]}
        onOpenNote={fn()}
        empty={{ title: "Nothing shared yet", body: "Shared notes appear here." }}
      >
        <MemberRows members={[{ id: "u1", name: "Olena", email: "olena@example.com" }]} />
      </SharedWithMe>
      <ShareSheet
        visible={false}
        title="Share the note"
        onClose={fn()}
        failure={undefined}
        intro="Notes are private until you share them."
        audience="me"
        audienceLabels={{ me: "Only me", family: "Everyone", people: "Chosen people" }}
        accessLabels={{ view: "View", edit: "Edit" }}
        removeLabel="Stop sharing"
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
