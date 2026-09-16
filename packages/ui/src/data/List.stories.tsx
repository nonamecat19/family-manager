import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { useState } from "react";
import { View } from "react-native";
import { expect, fn, waitFor, within } from "storybook/test";

import { Text } from "../text/Text.tsx";
import { List, SectionHeader, SectionList } from "./List.tsx";
import { ListRow } from "./ListRow.tsx";
import { EmptyState } from "./States.tsx";

interface Entry {
  id: string;
  title: string;
  meta: string;
}

const words = {
  row: (n: number) => `Payment ${n}`,
  amount: (n: number) => `₴${(n * 37) % 1000}.00`,
  header: "1,000 payments this year",
  footer: "That is everything.",
  emptyTitle: "No payments yet",
  emptyBody: "Payments you add show up here.",
  today: "Today",
  yesterday: "Yesterday",
  earlier: "Earlier this week",
};

function entries(count: number, from = 1): Entry[] {
  return Array.from({ length: count }, (_, index) => {
    const n = from + index;
    return { id: `p${n}`, title: words.row(n), meta: words.amount(n) };
  });
}

const THOUSAND = entries(1000);

const keyOf = (entry: Entry) => entry.id;
const renderItem = (entry: Entry) => <ListRow title={entry.title} meta={entry.meta} onPress={fn()} testID={entry.id} />;

const meta = {
  title: "Data/List",
  component: List,
  subcomponents: { SectionList, SectionHeader },
  args: {
    items: THOUSAND,
    keyOf,
    renderItem,
    separators: true,
    testID: "list",
  },
  decorators: [
    (Story) => (
      <View style={{ height: 420 }}>
        <Story />
      </View>
    ),
  ],
} satisfies Meta<typeof List<Entry>>;

export default meta;

type Story = StoryObj<typeof meta>;

function scrollToEnd(list: HTMLElement) {
  list.scrollTop = list.scrollHeight;
  list.dispatchEvent(new Event("scroll"));
}

export const ThousandRows: Story = {
  args: { header: <Text variant="caption" tone="muted">{words.header}</Text> },
  play: async ({ canvasElement }) => {
    const list = within(canvasElement).getByTestId("list");
    await waitFor(() => expect(within(list).getByText(words.row(1))).toBeVisible());
    const rendered = list.querySelectorAll('[data-testid^="p"]').length;
    await expect(rendered).toBeGreaterThan(0);
    await expect(rendered).toBeLessThan(1000);
    await expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
    await expect(list).toHaveAttribute("tabindex", "0");
    await waitFor(
      () => {
        scrollToEnd(list);
        return expect(within(list).getByText(words.row(1000))).toBeInTheDocument();
      },
      { timeout: 20000, interval: 100 },
    );
    list.scrollTop = 0;
    list.dispatchEvent(new Event("scroll"));
  },
};

function Paged({ onEndReached }: { onEndReached: () => void }) {
  const [items, setItems] = useState(() => entries(20));
  const [loading, setLoading] = useState(false);
  return (
    <List
      items={items}
      keyOf={keyOf}
      renderItem={renderItem}
      separators
      testID="list"
      loadingMore={loading}
      onEndReached={() => {
        onEndReached();
        if (loading || items.length >= 60) return;
        setLoading(true);
        setTimeout(() => {
          setItems((current) => [...current, ...entries(20, current.length + 1)]);
          setLoading(false);
        }, 50);
      }}
      footer={items.length >= 60 ? <Text variant="note" tone="muted" align="center">{words.footer}</Text> : undefined}
    />
  );
}

export const Paging: Story = {
  args: { onEndReached: fn() },
  render: (args) => <Paged onEndReached={args.onEndReached ?? (() => undefined)} />,
  play: async ({ args, canvasElement }) => {
    const list = within(canvasElement).getByTestId("list");
    await expect(within(list).getByText(words.row(1))).toBeInTheDocument();
    await waitFor(
      () => {
        scrollToEnd(list);
        return expect(within(list).getByText(words.row(60))).toBeInTheDocument();
      },
      { timeout: 20000, interval: 100 },
    );
    await expect(within(list).getByText(words.row(40))).toBeInTheDocument();
    await expect(args.onEndReached).toHaveBeenCalled();
    await waitFor(() => expect(within(list).getByText(words.footer)).toBeInTheDocument());
    list.scrollTop = 0;
    list.dispatchEvent(new Event("scroll"));
  },
};

export const LoadingMore: Story = {
  args: {
    items: entries(3),
    loadingMore: true,
    refreshing: false,
    onRefresh: fn(),
    onEndReached: fn(),
    footer: <Text variant="note" tone="muted" align="center">{words.footer}</Text>,
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByLabelText("Loading more")).toBeInTheDocument();
  },
};

export const Empty: Story = {
  args: {
    items: [],
    gap: "md",
    padding: "lg",
    empty: <EmptyState title={words.emptyTitle} body={words.emptyBody} icon="receipt" />,
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(words.emptyTitle)).toBeVisible();
  },
};

export const Sections: Story = {
  render: () => (
    <SectionList
      testID="list"
      keyOf={keyOf}
      renderItem={renderItem}
      separators
      stickyHeaders
      padding="none"
      gap="none"
      header={<Text variant="caption" tone="muted">{words.header}</Text>}
      empty={<EmptyState title={words.emptyTitle} />}
      refreshing={false}
      onRefresh={fn()}
      onEndReached={fn()}
      loadingMore={false}
      sections={[
        { key: "today", title: words.today, items: entries(4) },
        { key: "yesterday", title: words.yesterday, items: entries(6, 5) },
        { key: "earlier", title: words.earlier, items: entries(12, 11) },
      ]}
      footer={<SectionHeader title={words.footer} />}
    />
  ),
  play: async ({ canvasElement }) => {
    const list = within(canvasElement).getByTestId("list");
    const headers = within(list).getAllByRole("heading");
    await expect(headers.map((header) => header.textContent)).toEqual(expect.arrayContaining([words.today, words.yesterday]));
  },
};
