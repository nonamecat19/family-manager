import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { fn } from "storybook/test";

import { SettingsChoiceRow, SettingsLinkRow, SettingsList, SettingsSection, SettingsToggleRow } from "../settings/index.ts";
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
  title: "Long text/Settings",
  args: { narrow: true },
  render: ({ narrow }, { globals }) => {
    const s = textsFor(globals);
    return (
      <LongTextFrame narrow={narrow}>
        <SettingsSection title={s.signInTitle} hint={s.timezoneHint}>
          <SettingsList inset="none">
            <SettingsToggleRow label={s.taskDue} value onValueChange={press} divider />
            <SettingsToggleRow label={s.memberJoined} value={false} onValueChange={press} divider indent={16} />
            <SettingsToggleRow label={s.budgetExceeded} value onValueChange={press} />
          </SettingsList>
        </SettingsSection>
        <SettingsSection title={s.installedBankApps}>
          <SettingsList inset="none">
            <SettingsChoiceRow label={s.dairy} selected onPress={press} divider />
            <SettingsChoiceRow label={s.showPaused} selected={false} onPress={press} />
          </SettingsList>
        </SettingsSection>
        <SettingsLinkRow label={s.connectedAccounts} meta={s.connectedEmpty} icon="users" onPress={press} />
        <SettingsLinkRow label={s.about} meta={s.email} icon="gear" iconTone="accent" onPress={press} />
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
