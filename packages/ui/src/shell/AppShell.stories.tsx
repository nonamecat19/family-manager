import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useState } from "react";
import { View } from "react-native";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import { breakpoint } from "@fm/theme";

import { ListRow } from "../data/ListRow.tsx";
import { Text } from "../text/Text.tsx";
import { AppShell, type AppShellProps } from "./AppShell.tsx";
import { CommandPalette } from "./CommandPalette.tsx";
import { ShortcutHint } from "./ShortcutHint.tsx";

const words = {
  app: "Notes",
  all: "All notes",
  shared: "Shared",
  starred: "Starred",
  settings: "Settings",
  newNote: "New note",
  main: "Pick a note to read it here.",
  list: "Weekend shopping",
  tree: "Notebooks",
  home: "Home",
  goSettings: "Open settings",
  goShared: "Show shared notes",
  sharedHint: "Notes your family shared",
  commands: "Search and commands",
};

const items: AppShellProps["items"] = [
  { key: "all", label: words.all, icon: "notebook", shortcut: "1" },
  { key: "shared", label: words.shared, icon: "users", badge: true, shortcut: "2" },
  { key: "starred", label: words.starred, icon: "star" },
  { key: "settings", label: words.settings, icon: "gear" },
];

function Shell(props: Omit<AppShellProps, "current" | "children">) {
  const [current, setCurrent] = useState("all");
  return (
    <View style={{ height: 640, marginHorizontal: -16, marginTop: -16 }}>
      <AppShell
        {...props}
        current={current}
        onSelect={(key) => {
          props.onSelect(key);
          setCurrent(key);
        }}
      >
        <View style={{ flex: 1, padding: 24 }}>
          <Text tone="muted">{words.main}</Text>
          <Text testID="current">{current}</Text>
        </View>
      </AppShell>
    </View>
  );
}

const meta = {
  title: "Shell/AppShell",
  component: AppShell,
  subcomponents: { CommandPalette, ShortcutHint },
  args: {
    title: words.app,
    items,
    current: "all",
    onSelect: fn(),
    children: null,
    testID: "shell",
    layout: undefined,
    bare: false,
    reserve: 0,
    onQueryChange: undefined,
    action: { label: words.newNote, icon: "plus", onPress: fn(), shortcut: "n" },
    commands: [
      { key: "settings", label: words.goSettings, icon: "gear", run: fn() },
      { key: "shared", label: words.goShared, hint: words.sharedHint, icon: "users", shortcut: "2", run: fn() },
    ],
    list: (
      <View>
        <ListRow title={words.list} onPress={fn()} />
      </View>
    ),
    sidebar: (
      <View style={{ paddingTop: 12, paddingHorizontal: 8 }}>
        <Text variant="caption" tone="muted">
          {words.tree}
        </Text>
        <Text>{words.home}</Text>
      </View>
    ),
  },
  render: (args) => (
    <Shell
      title={args.title}
      items={args.items}
      onSelect={args.onSelect}
      action={args.action}
      commands={args.commands}
      list={args.list}
      sidebar={args.sidebar}
      layout={args.layout}
      bare={args.bare}
      reserve={args.reserve}
      testID={args.testID}
    />
  ),
} satisfies Meta<typeof AppShell>;

export default meta;

type Story = StoryObj<typeof meta>;

const edgeTabs =
  "The first and last labels fill their equal-width tabs and sit a few px from the bar's screen edges; nothing is cut and the bar is not a pill.";

export const Phone: Story = {
  parameters: {
    pseudo: {
      exempt: {
        "[Ållll ñöttéšš]": edgeTabs,
        "[Šéétttîññgšš]": edgeTabs,
      },
    },
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    if (window.innerWidth >= breakpoint.tablet) return;
    const tabs = canvas.getByRole("tablist", { name: words.app });
    const shared = within(tabs).getByRole("tab", { name: words.shared });
    await expect(within(tabs).getByRole("tab", { name: words.all })).toHaveAttribute("aria-selected", "true");
    shared.focus();
    await userEvent.keyboard(" ");
    await expect(args.onSelect).toHaveBeenCalledWith("shared");
    await expect(shared).toHaveAttribute("aria-selected", "true");
    await userEvent.click(canvas.getByRole("button", { name: words.newNote }));
    await expect(args.action?.onPress).toHaveBeenCalledOnce();
  },
};

export const Rail: Story = {
  args: { layout: "rail" },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const nav = canvas.getByRole("navigation", { name: words.app });
    await expect(canvas.queryByRole("tablist")).toBeNull();
    await expect(within(nav).getByRole("button", { name: words.all })).toHaveAttribute("aria-current", "true");
    await expect(within(nav).getByRole("button", { name: words.commands })).toBeVisible();
    await expect(within(nav).getByRole("button", { name: words.newNote })).toBeVisible();
    await expect(canvas.queryByTestId("shell-list") !== null).toBe(window.innerWidth - 84 - 322 >= 460);
    await expect(within(nav).queryByText(words.settings)).toBeNull();
    await expect(within(nav).queryByTestId("shell-rail-tip")).toBeNull();
    await userEvent.keyboard("{Shift}");
    within(nav).getByRole("button", { name: words.settings }).focus();
    await expect(await within(nav).findByTestId("shell-rail-tip")).toHaveTextContent(words.settings);
    within(nav).getByRole("button", { name: words.starred }).focus();
    await waitFor(() => expect(within(nav).getAllByTestId("shell-rail-tip")).toHaveLength(1));
    await expect(within(nav).getByTestId("shell-rail-tip")).toHaveTextContent(words.starred);
    await userEvent.keyboard("{Enter}");
    await expect(args.onSelect).toHaveBeenCalledWith("starred");
  },
};

export const Bare: Story = {
  args: { bare: true, layout: "sidebar" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("navigation")).toBeNull();
    await expect(canvas.queryByTestId("shell-list")).toBeNull();
    await expect(canvas.getByText(words.main)).toBeVisible();
  },
};

export const Desktop: Story = {
  globals: { viewport: { value: "desktop", isRotated: false } },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    if (window.innerWidth < breakpoint.desktop) return;
    await waitFor(() => expect(canvas.getByTestId("shell-list")).toBeVisible(), { timeout: 4000 });
    const nav = canvas.getByRole("navigation", { name: words.app });
    await expect(within(nav).getByRole("button", { name: words.all })).toHaveAttribute("aria-current", "true");
    await userEvent.keyboard("{Control>}2{/Control}");
    await expect(args.onSelect).toHaveBeenCalledWith("shared");
    await expect(within(nav).getByRole("button", { name: words.shared })).toHaveAttribute("aria-current", "true");
    await userEvent.keyboard("{Control>}n{/Control}");
    await expect(args.action?.onPress).toHaveBeenCalledOnce();
  },
};

export const Palette: Story = {
  globals: { viewport: { value: "desktop", isRotated: false } },
  play: async ({ args, canvasElement }) => {
    if (window.innerWidth < breakpoint.tablet) return;
    const body = within(canvasElement.ownerDocument.body);
    await within(canvasElement).findByRole("navigation", { name: words.app }, { timeout: 4000 });
    await userEvent.keyboard("{Control>}k{/Control}");
    const dialog = await body.findByRole("dialog", { name: words.commands });
    const input = within(dialog).getByRole("combobox");
    await waitFor(() => expect(input).toHaveFocus());
    await userEvent.type(input, "shared");
    const option = within(dialog).getByRole("option", { name: new RegExp(words.goShared) });
    await expect(option).toHaveAttribute("aria-selected", "true");
    await expect(input).toHaveAttribute("aria-activedescendant", option.id);
    await userEvent.keyboard("{Enter}");
    await expect(args.commands![1]!.run).toHaveBeenCalledOnce();
    await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
  },
};

export const PaletteOnItsOwn: Story = {
  render: (args) => (
    <CommandPalette
      visible
      onClose={fn()}
      commands={args.commands ?? []}
      title={words.commands}
      placeholder={undefined}
      emptyLabel={undefined}
      filter
      onQueryChange={fn()}
      testID="palette"
    />
  ),
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const input = await body.findByRole("combobox");
    await userEvent.type(input, "zzz");
    await expect(body.queryByRole("listbox")).toBeNull();
    await expect(body.getByText("Nothing matches")).toBeVisible();
    await userEvent.clear(input);
    await userEvent.keyboard("{ArrowDown}");
    await expect(body.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");
  },
};

export const Hints: Story = {
  render: () => (
    <View style={{ flexDirection: "row", gap: 8 }}>
      <ShortcutHint shortcut="k" apple />
      <ShortcutHint shortcut="n" apple={false} />
    </View>
  ),
};

export const Static: Story = {
  parameters: {
    pseudo: {
      exempt: {
        "[Ållll ñöttéšš]": edgeTabs,
        "[Šéétttîññgšš]": edgeTabs,
      },
    },
  },
  render: (args) => (
    <View style={{ height: 480, marginHorizontal: -16, marginTop: -16 }}>
      <AppShell {...args}>
        <View style={{ flex: 1, padding: 24 }}>
          <Text tone="muted">{words.main}</Text>
        </View>
      </AppShell>
    </View>
  ),
};
