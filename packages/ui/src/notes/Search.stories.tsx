import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { View } from "react-native";
import { expect, fn, userEvent, within } from "storybook/test";

import { FacetPills, NotesPalette, SearchPanel } from "./Search.tsx";

const facets = [
  { key: "all", label: "All" },
  { key: "notes", label: "Notes" },
  { key: "tasks", label: "Tasks" },
  { key: "notebooks", label: "Notebooks" },
];

const meta = {
  title: "Notes/Search",
  component: NotesPalette,
  subcomponents: { SearchPanel, FacetPills },
  args: {
    visible: true,
    onClose: fn(),
    query: "trip",
    onQueryChange: fn(),
    facets,
    facet: "all",
    onFacet: fn(),
    groups: [
      { label: "Notes", hits: [{ key: "n1", kind: "note", title: "Trip to Lviv", detail: "Home" }] },
      { label: "Notebooks", hits: [{ key: "b1", kind: "notebook", title: "Trips" }] },
    ],
    onOpen: fn(),
    onCreate: fn(),
    createLabel: "Create “trip”",
    createShortcut: "Ctrl+⏎",
    labels: { title: "Search", placeholder: "Search notes", hint: "Type to search", empty: "Nothing found", navigate: "Move", filter: "Filter", newNote: "New note" },
    searching: false,
    footer: "Searched 48 notes in 12 ms",
    failure: undefined,
  },
} satisfies Meta<typeof NotesPalette>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Palette: Story = {
  render: (args) => (
    <View style={{ height: 320 }}>
      <SearchPanel
        title="Пошук"
        query="квит"
        onQueryChange={fn()}
        placeholder="Шукати"
        facets={facets}
        facet="tasks"
        onFacet={fn()}
        hits={[{ key: "t1", kind: "task", title: "Купити квитки" }]}
        onOpen={fn()}
        hint="Почніть вводити"
        empty="Нічого не знайдено"
        searching={false}
        footer="48 нотаток, 12 мс"
      />
      <FacetPills facets={facets} active="notes" onSelect={fn()} />
      <NotesPalette {...args} />
    </View>
  ),
  play: async ({ args, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await expect(body.getByRole("button", { name: /Trip to Lviv/ })).toHaveAttribute("aria-current", "true");
    await userEvent.click(body.getByRole("button", { name: "Trips" }));
    await expect(args.onOpen).toHaveBeenCalledWith("b1");
    await userEvent.click(body.getAllByRole("button", { name: "Tasks" }).at(-1)!);
    await expect(args.onFacet).toHaveBeenCalledWith("tasks");
  },
};
