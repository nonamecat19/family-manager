import { useWindowDimensions, View } from "react-native";

import { Button } from "../actions/Button.tsx";
import { useUiTranslate } from "../labels.tsx";
import { Heading } from "../text/Heading.tsx";
import { Text } from "../text/Text.tsx";
import { useTheme } from "../theme.tsx";
import { Overlay } from "./Overlay.tsx";

export interface DialogProps {
  visible: boolean;
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: "default" | "danger";
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  testID?: string;
}

export function Dialog({
  visible,
  title,
  message,
  confirmLabel,
  cancelLabel,
  tone = "default",
  busy = false,
  onConfirm,
  onCancel,
  testID,
}: DialogProps) {
  const t = useTheme();
  const tLabel = useUiTranslate();
  const window = useWindowDimensions();
  return (
    <Overlay visible={visible} onClose={busy ? () => undefined : onCancel} label={title} placement="center" testID={testID}>
      <View style={{ width: "100%", maxWidth: 420, maxHeight: window.height * 0.86, gap: 12, padding: 24, borderRadius: t.radius.lg, backgroundColor: t.bg }}>
        <Heading level={3}>{title}</Heading>
        {message ? (
          <Text variant="small" tone="muted">
            {message}
          </Text>
        ) : null}
        <View style={{ flexDirection: "row", flexWrap: "wrap-reverse", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
          <Button title={cancelLabel ?? tLabel("common.cancel")} tone="quiet" onPress={onCancel} testID={testID ? `${testID}-cancel` : undefined} />
          <Button
            title={confirmLabel}
            tone={tone === "danger" ? "danger" : "primary"}
            busy={busy}
            onPress={onConfirm}
            testID={testID ? `${testID}-confirm` : undefined}
          />
        </View>
      </View>
    </Overlay>
  );
}
