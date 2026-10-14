import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { Text, View } from "react-native";
import { fn } from "storybook/test";

import { GateMessage } from "../chrome/GateMessage.tsx";
import { InlineAction } from "../actions/deprecated.tsx";
import { Avatar } from "../data/Avatar.tsx";
import { Badge } from "../data/Badge.tsx";
import { Card, CardHeader } from "../data/Card.tsx";
import { ListRow } from "../data/ListRow.tsx";
import { Progress } from "../data/Progress.tsx";
import { Stat, StatGroup } from "../data/Stat.tsx";
import { EmptyState, ErrorState } from "../data/States.tsx";
import { Row } from "../data/deprecated.tsx";
import { useTheme } from "../theme.tsx";
import { fits, largeEnglish, largeUkrainian, LongTextFrame, narrowPseudo, narrowUkrainian, textsFor } from "./frame.tsx";

const press = fn();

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
        <StatGroup>
          <Stat value={s.statMoney} label={s.statSaved} />
          <Stat value={s.twoOfFive} label={s.statPlanned} />
        </StatGroup>
        <Card>
          <ListRow title={s.recurringTitle} subtitle={s.rowSubtitle} meta={s.statMoney} leading={<Avatar name={s.memberName} />} chevron onPress={press} divider />
          <ListRow title={s.connectedAccounts} meta={s.twoOfFive} />
        </Card>
        <Progress label={s.statPlanned} value={2} max={5} valueText={s.twoOfFive} />
        <Card>
          <EmptyState title={s.nothingPlanned} body={s.shoppingEmpty} action={{ label: s.payNow, onPress: press }} />
        </Card>
        <EmptyState title={s.connectedAccounts} body={s.noMatches} />
        <GateMessage
          title={s.recurringTitle}
          body={s.permissions}
          reference={s.reference}
          actionTitle={s.reopenTask}
          onAction={press}
        />
        <ErrorState title={s.taskFailed} body={s.noMatches} reference={s.reference} onRetry={press} retryLabel={s.reopenTask} />
      </LongTextFrame>
    );
  },
  play: fits(),
} satisfies Meta<{ narrow: boolean }>;

export default meta;

type Story = StoryObj<typeof meta>;

export const UkrainianNarrowPhone: Story = narrowUkrainian;

export const PseudoNarrowPhone: Story = narrowPseudo;

export const UkrainianLargeText: Story = largeUkrainian;

export const EnglishLargeText: Story = largeEnglish;
