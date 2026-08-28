import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { Text, View } from "react-native";
import { fn } from "storybook/test";

import { GateMessage, StatTile } from "../chrome.tsx";
import { Avatar, Badge, Card, CardHeader, EmptyState, InlineAction, Row } from "../primitives.tsx";
import { useTheme } from "../theme.tsx";
import {
  fits,
  KnownLowContrast,
  largeEnglish,
  largeUkrainian,
  LongTextFrame,
  narrowPseudo,
  narrowUkrainian,
  skipKnownLowContrast,
  textsFor,
} from "./frame.tsx";

const press = fn();

const statTileAmount =
  "StatTile sets the amount at 24 px in a half-width tile, so a long amount breaks inside the number on a narrow phone or at 200% text. Reported to the design lane (0011 d18).";

function Member({ name, role }: { name: string; role: string }) {
  const t = useTheme();
  return (
    <Row>
      <Avatar name={name.replace(/^\[/, "")} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.text, fontSize: 15, fontFamily: t.fonts?.bold }}>{name}</Text>
      </View>
      <Badge label={role} tone="accent" />
    </Row>
  );
}

const meta = {
  title: "Long text/Cards and states",
  args: { narrow: true },
  render: ({ narrow }, { globals }) => {
    const s = textsFor(globals);
    return (
      <LongTextFrame narrow={narrow}>
        <Card>
          <CardHeader title={s.connectedAccounts} action={<InlineAction label={s.rename} onPress={press} />} />
          <Member name={s.memberName} role={s.memberRole} />
        </Card>
        <KnownLowContrast finding="statTile">
          <View style={{ flexDirection: "row", gap: 12 }}>
            <StatTile value={s.statMoney} label={s.statSaved} />
            <StatTile value={s.twoOfFive} label={s.statPlanned} />
          </View>
        </KnownLowContrast>
        <Card>
          <EmptyState title={s.nothingPlanned} body={s.shoppingEmpty} action={{ label: s.payNow, onPress: press }} />
        </Card>
        <EmptyState title={s.connectedAccounts} body={s.noMatches} />
        <KnownLowContrast finding="gateReference">
          <GateMessage
            title={s.recurringTitle}
            body={s.permissions}
            reference={s.reference}
            actionTitle={s.reopenTask}
            onAction={press}
          />
        </KnownLowContrast>
      </LongTextFrame>
    );
  },
  parameters: skipKnownLowContrast,
  play: fits(),
} satisfies Meta<{ narrow: boolean }>;

export default meta;

type Story = StoryObj<typeof meta>;

export const UkrainianNarrowPhone: Story = narrowUkrainian;

export const PseudoNarrowPhone: Story = { ...narrowPseudo, play: fits({ statMoney: statTileAmount }) };

export const UkrainianLargeText: Story = {
  ...largeUkrainian,
  play: fits({
    statMoney: statTileAmount,
    reopenTask:
      "GateMessage uses PrimaryButton, which has no horizontal padding, so its label runs to the rounded edge when it wraps at 200% text. Reported to the design lane (0011 d14).",
  }),
};

export const EnglishLargeText: Story = { ...largeEnglish, play: fits({ statMoney: statTileAmount }) };
