import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { View } from "react-native";
import { fn } from "storybook/test";

import { ScreenHeader } from "../chrome/ScreenHeader.tsx";
import { IconButton } from "../actions/IconButton.tsx";
import { Stepper } from "../forms/Stepper.tsx";
import { Field } from "../forms/TextField.tsx";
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

const meta = {
  title: "Long text/Headers and forms",
  args: { narrow: true },
  render: ({ narrow }, { globals }) => {
    const s = textsFor(globals);
    return (
      <LongTextFrame narrow={narrow}>
        <ScreenHeader
          title={s.recurringTitle}
          kicker={s.signInTitle}
          onBack={press}
          actions={<IconButton icon="plus" label={s.post} onPress={press} />}
        />
        <ScreenHeader title={s.installedBankApps} size={22} />
        <Field label={s.email} placeholder={s.templateHint} error={s.settingsSaveError} />
        <Field label={s.maxTime} placeholder={s.dayOfMonthHint} multiline />
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
          <Stepper label={s.remindDaysBefore} value={3} onChange={press} />
          <Stepper label={s.batches} value={12} onChange={press} compact />
        </View>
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
