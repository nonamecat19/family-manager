import { View } from "react-native";

import { Button } from "../actions/Button.tsx";
import { Icon, type IconName } from "../icons.tsx";
import { useUiTranslate } from "../labels.tsx";
import { Text } from "../text/Text.tsx";
import { Body, Title } from "../text/deprecated.tsx";
import { useTheme } from "../theme.tsx";

export interface EmptyStateProps {
  title: string;
  body?: string;
  icon?: IconName;
  action?: { label: string; onPress: () => void };
  testID?: string;
}

export function EmptyState({ title, body, icon, action, testID }: EmptyStateProps) {
  const t = useTheme();
  return (
    <View testID={testID} style={{ alignItems: "center", gap: 10, paddingVertical: 32, paddingHorizontal: 24 }}>
      {icon ? <Icon name={icon} size={28} color={t.muted} /> : null}
      <Title>{title}</Title>
      {body ? <Body>{body}</Body> : null}
      {action ? <Button title={action.label} tone="quiet" onPress={action.onPress} /> : null}
    </View>
  );
}

export interface ErrorStateProps {
  title: string;
  body?: string;
  reference?: string;
  onRetry?: () => void;
  retryLabel?: string;
  testID?: string;
}

export function ErrorState({ title, body, reference, onRetry, retryLabel, testID }: ErrorStateProps) {
  const t = useTheme();
  const tLabel = useUiTranslate();
  return (
    <View
      testID={testID}
      accessibilityRole="alert"
      style={{ alignItems: "center", gap: 10, paddingVertical: 32, paddingHorizontal: 24 }}
    >
      <Icon name="x" size={28} color={t.danger} />
      <Text variant="title" align="center">
        {title}
      </Text>
      {body ? (
        <Text variant="small" tone="muted" align="center">
          {body}
        </Text>
      ) : null}
      {reference ? (
        <Text variant="caption" tone="muted" align="center">
          {reference}
        </Text>
      ) : null}
      {onRetry ? <Button title={retryLabel ?? tLabel("common.tryAgain")} tone="quiet" onPress={onRetry} /> : null}
    </View>
  );
}
