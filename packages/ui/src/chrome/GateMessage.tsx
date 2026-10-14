import { Text, View } from "react-native";

import { Button } from "../actions/Button.tsx";
import { Display } from "../primitives.tsx";
import { useTheme } from "../theme.tsx";

export interface GateMessageProps {
  title?: string;
  body: string;
  reference?: string;
  actionTitle?: string;
  onAction?: () => void;
}

export function GateMessage({ title, body, reference, actionTitle, onAction }: GateMessageProps) {
  const t = useTheme();
  return (
    <View testID="gate-message" className="flex-1 justify-center gap-4.5 px-5.5">
      {title ? <Display size={30}>{title}</Display> : null}
      <Text className="text-15.5 leading-[23px]" style={{ color: t.neutral[700], fontFamily: t.fonts?.body }}>
        {body}
      </Text>
      {reference ? (
        <Text className="text-13 leading-[19px]" style={{ color: t.muted, fontFamily: t.fonts?.body }}>
          {reference}
        </Text>
      ) : null}
      {actionTitle && onAction ? <Button testID="gate-action" title={actionTitle} size="lg" onPress={onAction} /> : null}
    </View>
  );
}
