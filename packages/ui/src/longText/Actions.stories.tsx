import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { View } from "react-native";
import { fn } from "storybook/test";

import { Chip } from "../actions/Chip.tsx";
import { DangerLink, PillButton } from "../chrome.tsx";
import { DashedButton, OutlineButton, PrimaryButton, SegTabs, Tag } from "../controls.tsx";
import { LanguageChips } from "../languages.tsx";
import { Badge, Button, InlineAction, TextLink } from "../primitives.tsx";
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

const segTabsReason =
  "SegTabs gives each tab a third of the row with no inner padding, so long labels touch the tab edge and at 200% text overlap the next tab. Reported to the design lane (0011 d14).";
const segTabs = { dueNow: segTabsReason, showPaused: segTabsReason, maxTime: segTabsReason };
const noSidePadding =
  "PrimaryButton and DashedButton have no horizontal padding, so a label that wraps at 200% text runs to the rounded edge. Reported to the design lane (0011 d14).";
const tabs = ["due", "paused", "top"] as const;

const meta = {
  title: "Long text/Actions",
  args: { narrow: true },
  render: ({ narrow }, { globals }) => {
    const s = textsFor(globals);
    return (
      <LongTextFrame narrow={narrow}>
        <Button title={s.post} onPress={press} />
        <Button title={s.reopenTask} tone="quiet" onPress={press} busy />
        <Button title={s.unarchive} tone="danger" onPress={press} />
        <PrimaryButton title={s.markDone} onPress={press} />
        <OutlineButton title={s.payNow} onPress={press} />
        <DashedButton title={s.installedBankApps} onPress={press} />
        <PillButton title={s.stay} onPress={press} />
        <DangerLink title={s.deny} onPress={press} />
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
          <InlineAction label={s.rename} onPress={press} />
          <TextLink label={s.connectedAccounts} onPress={press} />
          <Badge label={s.spent} tone="accent" />
          <Tag label={s.batches} />
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Chip label={s.topRated} active onPress={press} />
          <Chip label={s.dairy} active={false} onPress={press} />
          <Chip label={s.produce} active={false} tone="accent2" onPress={press} />
        </View>
        <KnownLowContrast finding="segTabs">
          <SegTabs
            options={tabs}
            value="paused"
            onChange={press}
            labels={{ due: s.dueNow, paused: s.showPaused, top: s.maxTime }}
          />
        </KnownLowContrast>
        <LanguageChips value="uk" onChange={press} />
      </LongTextFrame>
    );
  },
  parameters: skipKnownLowContrast,
  play: fits(),
} satisfies Meta<{ narrow: boolean }>;

export default meta;

type Story = StoryObj<typeof meta>;

export const UkrainianNarrowPhone: Story = {
  ...narrowUkrainian,
  play: fits({ showPaused: segTabsReason, maxTime: segTabsReason }),
};

export const PseudoNarrowPhone: Story = { ...narrowPseudo, play: fits({ showPaused: segTabsReason }) };

const chipCannotWrap =
  "Chip is flex-none, so at 200% text a label wider than the row cannot wrap. Reported to the design lane (0011 d14).";

export const UkrainianLargeText: Story = {
  ...largeUkrainian,
  play: fits({
    ...segTabs,
    dairy: chipCannotWrap,
    topRated: chipCannotWrap,
    markDone: noSidePadding,
    installedBankApps: noSidePadding,
  }),
};

export const EnglishLargeText: Story = { ...largeEnglish, play: fits(segTabs) };
