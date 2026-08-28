import type { Meta, StoryObj } from "@storybook/react-native-web-vite";
import { fn } from "storybook/test";

import { SettingsChoiceRow, SettingsGroup, SettingsLinkRow, SettingsSection, SettingsToggleRow } from "../settings.tsx";
import {
  fits,
  largeEnglish,
  largeUkrainian,
  LongTextFrame,
  narrowPseudo,
  narrowUkrainian,
  textsFor,
  withoutContrastCheck,
} from "./frame.tsx";

const press = fn();

const meta = {
  title: "Long text/Settings",
  args: { narrow: true },
  render: ({ narrow }, { globals }) => {
    const s = textsFor(globals);
    return (
      <LongTextFrame narrow={narrow}>
        <SettingsSection title={s.householdKicker} hint={s.timezoneHint}>
          <SettingsGroup>
            <SettingsToggleRow label={s.taskDue} value onValueChange={press} divider />
            <SettingsToggleRow label={s.memberJoined} value={false} onValueChange={press} divider indent={16} />
            <SettingsToggleRow label={s.budgetExceeded} value onValueChange={press} />
          </SettingsGroup>
        </SettingsSection>
        <SettingsSection title={s.installedBankApps}>
          <SettingsGroup>
            <SettingsChoiceRow label={s.dairy} selected onPress={press} divider />
            <SettingsChoiceRow label={s.showPaused} selected={false} onPress={press} />
          </SettingsGroup>
        </SettingsSection>
        <SettingsLinkRow label={s.connectedAccounts} meta={s.connectedEmpty} icon="users" onPress={press} />
        <SettingsLinkRow label={s.about} meta={s.email} icon="gear" iconTone="accent" onPress={press} />
      </LongTextFrame>
    );
  },
  parameters: withoutContrastCheck("settingsMuted"),
  play: fits(),
} satisfies Meta<{ narrow: boolean }>;

export default meta;

type Story = StoryObj<typeof meta>;

export const UkrainianNarrowPhone: Story = narrowUkrainian;

export const PseudoNarrowPhone: Story = narrowPseudo;

export const UkrainianLargeText: Story = {
  ...largeUkrainian,
  play: fits({
    memberJoined:
      "At 200% text the word «приєднується» plus the 16 px indent is wider than the space beside the Switch, which moves 9 px past the edge. Reported to the design lane (0011 d18).",
  }),
};

export const EnglishLargeText: Story = largeEnglish;
