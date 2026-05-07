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
  { key: "t1", kind: "todo", value: plain("Tickets"), checked: true },
  { key: "t2", kind: "todo", value: plain("Passports"), checked: false, locked: true },
  { key: "n1", kind: "numbered", value: { text: "Pack the charger", marks: [{ type: MarkKind.bold, start: 9, end: 16, url: "" }] } },
  { key: "x", kind: "paragraph", value: plain("Leave at nine."), conflict: "Another version by Olena" },
];

const meta = {
  title: "Notes/BlockEditor",
  component: BlockEditor,
  subcomponents: { BlockBar },
  args: {
    title: "Trip",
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
    titleFocus: false,
    onTitleFocused: fn(),
  },
} satisfies Meta<typeof BlockEditor>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Blocks: Story = {
  render: (args) => (
    <>
      <BlockEditor {...args} />
      <BlockBar
        labels={{
          kinds: { paragraph: "Text", heading: "Heading", todo: "Checklist", bullet: "Bullets", numbered: "Numbers", quote: "Quote", code: "Code", divider: "Divider" },
          comment: "Comment",
          done: "Done",
        }}
        active="todo"
        onSetKind={fn()}
        onComment={fn()}
        onDone={undefined}
        variant="docked"
        canRetype
      />
    </>
  ),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("checkbox", { name: "Tickets" }));
    await expect(args.onToggle).toHaveBeenCalledWith(0);
    await expect(canvas.getByRole("checkbox", { name: "Passports" })).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(canvas.getByRole("button", { name: "Keep both" }));
    await expect(args.onResolve).toHaveBeenCalledWith(3, "both");
    await userEvent.click(canvas.getAllByRole("button", { name: "Insert a block" })[0]!);
    await expect(args.onInsert).toHaveBeenCalledWith(0);
    await expect(canvas.getByRole("button", { name: "Checklist" })).toHaveAttribute("aria-pressed", "true");
  },
};
