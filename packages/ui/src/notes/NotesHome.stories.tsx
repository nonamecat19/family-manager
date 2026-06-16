import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { NotesHome } from "./NotesHome.tsx";

const capture = {
  value: "",
  onChangeText: fn(),
  placeholder: "Write something down",
  submitLabel: "Save note",
  onSubmit: fn(),
  audience: { label: "Only you will see this note", shared: false },
  checklist: { label: "Checklist", active: false, onToggle: fn() },
  photo: { label: "Add a photo", onPress: fn() },
  expand: { label: "Quick capture", onPress: fn() },
};

const meta = {
  title: "Notes/NotesHome",
  component: NotesHome,
  args: {
    title: "Notes",
    countLabel: "4 notes",
    actions: [{ icon: "sort-ascending", label: "Sort", onPress: fn() }],
    filtersLabel: "Show",
    filters: [
      { key: "all", label: "All", active: true, onPress: fn() },
      { key: "mine", label: "Mine", active: false, onPress: fn() },
      { key: "shared", label: "Shared", active: false, onPress: fn() },
      { key: "starred", label: "Starred", active: false, onPress: fn() },
      { key: "inbox", label: "Inbox", active: false, onPress: fn() },
    ],
    status: { label: "Offline — 1 change waits to send", tone: "offline" },
    pinnedLabel: "Pinned",
    pinned: [
      { key: "p1", title: "Packing list", progress: { done: 4, total: 9, label: "4 of 9 done" }, onPress: fn() },
      { key: "p2", title: "Wi-Fi for guests", preview: "Network Garden, ask for the code", onPress: fn() },
    ],
    sections: [
      {
        key: "today",
        title: "Today",
        notes: [
          {
            key: "n1",
            title: "Weekly shopping",
            preview: "Milk, bread, apples",
            meta: "Ann edited 5 minutes ago",
            access: "shared",
            accessLabel: "Shared with others",
            onPress: fn(),
          },
        ],
      },
      {
        key: "week",
        title: "Earlier this week",
        notes: [
          { key: "n2", title: "Dentist questions", meta: "Monday", access: "private", accessLabel: "Only you can see this", onPress: fn() },
        ],
      },
    ],
    loading: false,
    loadingLabel: "Loading notes",
    loadingMore: false,
    onEndReached: fn(),
    empty: { title: "Nothing here yet", body: "Notes you write start private." },
    notice: { message: "Note saved", actionLabel: "Undo", onAction: fn() },
    capture,
  },
} satisfies Meta<typeof NotesHome>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Feed: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(canvas.getByRole("button", { name: "Starred" }));
    await expect(args.filters[3]?.onPress).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: /Packing list/ }));
    await expect(args.pinned[0]?.onPress).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: /Weekly shopping.*Shared with others/ }));
    await expect(args.sections[0]?.notes[0]?.onPress).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Undo" }));
    await expect(args.notice?.onAction).toHaveBeenCalledOnce();
    await expect(canvas.getByText("Only you will see this note")).toBeVisible();
  },
};

export const Empty: Story = {
  args: { pinned: [], sections: [], status: undefined, notice: undefined, countLabel: "0 notes" },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText("Nothing here yet")).toBeVisible();
  },
};

export const Ukrainian: Story = {
  globals: { locale: "uk" },
  args: {
    title: "Нотатки",
    countLabel: "2 нотатки",
    filtersLabel: "Показати",
    filters: [
      { key: "all", label: "Усі", active: false, onPress: fn() },
      { key: "mine", label: "Мої", active: false, onPress: fn() },
      { key: "shared", label: "Спільні", active: true, onPress: fn() },
      { key: "starred", label: "Із зірочкою", active: false, onPress: fn() },
      { key: "inbox", label: "Вхідні", active: false, onPress: fn() },
    ],
    status: undefined,
    pinned: [],
    sections: [
      {
        key: "today",
        title: "Сьогодні",
        notes: [
          {
            key: "n1",
            title: "Що купити на вихідні",
            preview: "Молоко, хліб, яблука й щось до суботньої вечері",
            meta: "Зміни від Олени: 5 хвилин тому",
            access: "shared",
            accessLabel: "Доступно іншим",
            progress: { done: 2, total: 5, label: "Виконано 2 з 5" },
            onPress: fn(),
          },
        ],
      },
    ],
    notice: undefined,
    capture: {
      ...capture,
      value: "Забрати посилку",
      placeholder: "Запишіть думку",
      submitLabel: "Зберегти нотатку",
      audience: { label: "Цю нотатку побачить уся родина", shared: true },
      checklist: { label: "Список", active: false, onToggle: fn() },
      photo: { label: "Додати фото", onPress: fn() },
      expand: { label: "Швидка нотатка", onPress: fn() },
    },
  },
};
