import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { View } from "react-native";
import { expect, fn, userEvent, within } from "storybook/test";

import { AvatarStack, KeyHint, NoteList, type NoteListRow } from "./NoteList.tsx";
import { NameDialog, NoteListPanel, NotesRail } from "./NotesRail.tsx";

const rows: NoteListRow[] = [
  { kind: "queued", key: "queued:a", title: "Call the plumber" },
  {
    kind: "note",
    key: "note:1",
    note: { id: "1", title: "Trip", preview: "Tickets and jackets.", starred: true, shared: true, editor: "Olena", meta: "Olena · 5 min", stamp: "10:42", tasks: "2/5" },
  },
  { kind: "note", key: "note:2", note: { id: "2", title: "Книги", meta: "вчора", stamp: "пн" } },
];

const meta = {
  title: "Notes/NoteList",
  component: NoteList,
  subcomponents: { NoteListPanel, NotesRail, NameDialog, AvatarStack, KeyHint },
  args: {
    rows,
    density: "cards",
    loading: false,
    notSyncedLabel: "Not synced yet",
    emptyTitle: "No notes yet",
    emptyBody: "Write the first one.",
    onOpen: fn(),
    emptyAction: { label: "New note", onPress: fn() },
    selectedId: "1",
    loadingMore: false,
    onEndReached: fn(),
  },
} satisfies Meta<typeof NoteList>;

export default meta;

type Story = StoryObj<typeof meta>;

export const PanesAndRail: Story = {
  render: (args) => (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
      <View style={{ width: 236 }}>
        <NotesRail
          searchLabel="Search"
          searchShortcut="Ctrl+K"
          onSearch={fn()}
          notebooksLabel="Notebooks"
          newNotebookLabel="New notebook"
          notebookMenuLabel="Notebook actions"
          notebooks={[{ id: "home", name: "Home", count: 12, active: true, children: [{ id: "garden", name: "Garden", count: 3, active: false }] }]}
          onNewNotebook={fn()}
          onOpenNotebook={fn()}
          onNotebookMenu={fn()}
          links={[{ key: "trash", icon: "trash", label: "Trash", onPress: fn(), active: false }]}
          familyNames={["Olena", "Andrii", "Marta", "Ivan"]}
          familyLabel="4 in the family"
          settingsLabel="Settings"
          onSettings={fn()}
          failure="The notebook was not changed."
        />
        <NameDialog
          visible={false}
          title="New notebook"
          label="Notebook name"
          placeholder="Garden"
          confirmLabel="Create"
          cancelLabel="Cancel"
          initialName=""
          busy={false}
          onClose={fn()}
          onSubmit={fn()}
        />
      </View>
      <View style={{ width: 322, height: 300 }}>
        <NoteListPanel
          title="All notes"
          countLabel="2 notes"
          sortLabel="Sort"
          densityLabel="Density"
          filterLabel="Filter"
          density={args.density}
          onSort={fn()}
          onDensity={fn()}
          onFilter={fn()}
          status={{ label: "Offline", tone: "offline" }}
        >
          <NoteList {...args} />
        </NoteListPanel>
      </View>
      <View style={{ width: 322, gap: 8 }}>
        <NoteList {...args} density="dense" rows={rows.slice(1)} />
        <NoteList {...args} rows={[]} />
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
          <AvatarStack names={["Olena", "Andrii", "Marta", "Ivan"]} size={22} max={2} />
          <KeyHint hidden={false}>Ctrl+K</KeyHint>
        </View>
      </View>
    </View>
  ),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Not synced yet")).toBeVisible();
    await expect(canvas.getByText("No notes yet")).toBeVisible();
    await userEvent.click(canvas.getAllByRole("button", { name: /Книги/ })[0]!);
    await expect(args.onOpen).toHaveBeenCalledWith("2");
    await expect(canvas.getByRole("button", { name: /Home/ })).toHaveAttribute("aria-current", "true");
  },
};
