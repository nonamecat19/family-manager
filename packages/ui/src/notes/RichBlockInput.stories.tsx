import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { expect, fn, within } from "storybook/test";

import { MarkKind } from "./marks.ts";
import { RichBlockInput } from "./RichBlockInput";

const meta = {
  title: "Notes/RichBlockInput",
  component: RichBlockInput,
  args: {
    value: {
      text: "Buy bread, milk and the green tea from the market link.",
      marks: [
        { type: MarkKind.bold, start: 4, end: 9, url: "" },
        { type: MarkKind.italic, start: 11, end: 15, url: "" },
        { type: MarkKind.strike, start: 20, end: 29, url: "" },
        { type: MarkKind.code, start: 30, end: 33, url: "" },
        { type: MarkKind.link, start: 50, end: 54, url: "https://example.com" },
      ],
    },
    onChange: fn(),
    editable: true,
    accessibilityLabel: "Note text",
    placeholder: "Type something",
    formatting: true,
    rich: true,
    className: "font-fig text-15.5 leading-[27px]",
    textStyle: undefined,
    focusRequest: null,
    onPlaced: fn(),
    onFocus: fn(),
    onBackspaceAtStart: fn(),
    testID: "rich-block",
    labels: {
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
    },
  },
} satisfies Meta<typeof RichBlockInput>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Formatted: Story = {
  play: async ({ canvasElement }) => {
    const box = within(canvasElement).getByRole("textbox", { name: "Note text" });
    await expect(box.querySelector("strong")?.textContent).toBe("bread");
    await expect(box.querySelector("em")?.textContent).toBe("milk");
    await expect(box.querySelector("s")?.textContent).toBe("the green");
    await expect(box.querySelector("code")?.textContent).toBe("tea");
    await expect(box.querySelector("a")?.getAttribute("href")).toBe("https://example.com");
  },
};

export const Empty: Story = {
  args: { value: { text: "", marks: [] } },
};

export const ReadOnly: Story = {
  args: { editable: false },
  play: async ({ canvasElement }) => {
    const box = within(canvasElement).getByRole("textbox", { name: "Note text" });
    await expect(box.getAttribute("contenteditable")).toBe("false");
  },
};

export const Ukrainian: Story = {
  globals: { locale: "uk" },
  args: {
    accessibilityLabel: "Текст нотатки",
    placeholder: "Напишіть щось",
    value: {
      text: "Купити хліб, молоко та зелений чай. Мʼята — на ринку.",
      marks: [
        { type: MarkKind.bold, start: 7, end: 11, url: "" },
        { type: MarkKind.italic, start: 13, end: 19, url: "" },
        { type: MarkKind.link, start: 45, end: 52, url: "https://example.com" },
      ],
    },
  },
};
