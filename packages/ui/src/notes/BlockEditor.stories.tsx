import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, userEvent, within } from "storybook/test";

import { BlockBar } from "./BlockBar.tsx";
import { BlockEditor, type BlockEditorLabels, type EditorBlock } from "./BlockEditor.tsx";
import { MarkKind } from "./marks.ts";

const labels: BlockEditorLabels = {
  bold: "Bold",
  italic: "Italic",
  strike: "Strikethrough",
  code: "Code",
  link: "Link",
  linkAddress: "Link address",
  applyLink: "Apply",
  removeLink: "Remove link",
  undo: "Undo",
  redo: "Redo",
  toolbar: "Formatting",
  title: "Title",
  placeholder: "Write something",
  image: "Photo",
  todo: "To-do",
  insert: "Insert a block",
  moveUp: "Move up",
  moveDown: "Move down",
  keepThis: "Keep this",
  keepOther: "Keep the other",
  keepBoth: "Keep both",
};

const plain = (text: string) => ({ text, marks: [] });

const blocks: EditorBlock[] = [
  { key: "h", kind: "heading", level: 2, value: plain("Packing") },
  { key: "p", kind: "paragraph", value: { text: "Bring the warm jackets and the long charger.", marks: [{ type: MarkKind.bold, start: 15, end: 27, url: "" }] } },
  { key: "t1", kind: "todo", value: plain("Tickets"), checked: true },
  { key: "t2", kind: "todo", value: plain("Passports"), checked: false, locked: true },
  { key: "b", kind: "bullet", value: plain("Snacks for the train") },
  { key: "n1", kind: "numbered", value: plain("Pack") },
  { key: "n2", kind: "numbered", value: plain("Leave by eight") },
  { key: "q", kind: "quote", value: plain("Travel light.") },
  { key: "c", kind: "code", value: plain("gate B12") },
  { key: "d", kind: "divider", value: plain("") },
  { key: "i", kind: "image", value: plain("") },
  { key: "x", kind: "paragraph", value: plain("We leave at nine, not eight."), conflict: "Another version by Olena" },
];

const meta = {
  title: "Notes/BlockEditor",
  component: BlockEditor,
  subcomponents: { BlockBar },
  args: {
    title: "Trip to Lviv",
    onChangeTitle: fn(),
    blocks,
    editable: true,
    labels,
    onFocus: fn(),
    onChangeText: fn(),
    onBackspaceAtStart: fn(),
    onToggle: fn(),
    onInsert: fn(),
    onMove: fn(),
    onResolve: fn(),
    focusRequest: null,
    onPlaced: fn(),
    titleLimit: 200,
    size: "roomy",
    rich: false,
  },
} satisfies Meta<typeof BlockEditor>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Desktop: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("checkbox", { name: "Tickets" }));
    await expect(args.onToggle).toHaveBeenCalledWith(2);
    await expect(canvas.getByRole("checkbox", { name: "Passports" })).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(canvas.getByRole("button", { name: "Keep both" }));
    await expect(args.onResolve).toHaveBeenCalledWith(11, "both");
    await userEvent.click(canvas.getAllByRole("button", { name: "Insert a block" })[0]!);
    await expect(args.onInsert).toHaveBeenCalledWith(0);
  },
};

export const PhoneReadOnly: Story = {
  args: { editable: false, size: "compact" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("alert")).toBeNull();
    await expect(canvas.queryByRole("button", { name: "Insert a block" })).toBeNull();
  },
};

export const Bars: Story = {
  render: () => (
    <>
      <BlockBar
        labels={{
          kinds: { paragraph: "Text", heading: "Heading", todo: "Checklist", bullet: "Bullets", numbered: "Numbers", quote: "Quote", code: "Code", divider: "Divider" },
          comment: "Comment",
          done: "Done",
        }}
        active="todo"
        onSetKind={fn()}
        onComment={fn()}
        variant="floating"
        canRetype
      />
      <BlockBar
        labels={{
          kinds: { paragraph: "Текст", heading: "Заголовок", todo: "Список справ", bullet: "Пункти", numbered: "Нумерація", quote: "Цитата", code: "Код", divider: "Розділювач" },
          comment: "Коментар",
          done: "Готово",
        }}
        active={null}
        onSetKind={fn()}
        onDone={fn()}
        variant="docked"
        canRetype={false}
      />
    </>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: "Checklist" })).toHaveAttribute("aria-pressed", "true");
    await expect(canvas.getByRole("button", { name: "Заголовок" })).toHaveAttribute("aria-disabled", "true");
  },
};
