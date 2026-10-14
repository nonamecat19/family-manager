import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { View } from "react-native";
import { fn } from "storybook/test";

import { Chip } from "../actions/Chip.tsx";
import { Button } from "../actions/Button.tsx";
import { DangerLink, DashedButton, InlineAction, OutlineButton, PillButton, PrimaryButton } from "../actions/deprecated.tsx";
import { SegTabs } from "../actions/SegTabs.tsx";
import { Tag } from "../surfaces/Tag.tsx";
import { LanguageChips } from "../preferences/LanguageChips.tsx";
import { Badge } from "../data/Badge.tsx";
import { TextLink } from "../primitives.tsx";
import {
  fits,
  largeEnglish,
  largeUkrainian,
  LongTextFrame,
  narrowPseudo,
  narrowUkrainian,
  textsFor,
} from "./frame.tsx";

const press = fn();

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
        <SegTabs
          options={tabs}
          value="paused"
          onChange={press}
          labels={{ due: s.dueNow, paused: s.showPaused, top: s.maxTime }}
        />
        <LanguageChips value="uk" onChange={press} />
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
