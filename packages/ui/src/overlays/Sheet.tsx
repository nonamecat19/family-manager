import type { ReactNode } from "react";
import { ScrollView, useWindowDimensions, View, type ViewStyle } from "react-native";

import { IconButton } from "../actions/IconButton.tsx";
import { useBreakpoint } from "../layout/responsive.ts";
import { useUiTranslate } from "../labels.tsx";
import { Display } from "../primitives.tsx";
import { useTheme } from "../theme.tsx";
import { Overlay, type Placement } from "./Overlay.tsx";

export interface SheetProps {
  visible: boolean;
  onClose: () => void;
  onDismissed?: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  scroll?: boolean;
  side?: boolean;
  testID?: string;
}

const DIALOG_WIDTH = 560;
const PANEL_WIDTH = 420;

export function usePlacement(side: boolean): Placement {
  const at = useBreakpoint();
  if (at === "base") return "bottom";
  return side && at === "desktop" ? "side" : "center";
}

export function Sheet({ visible, onClose, onDismissed, title, children, footer, scroll = false, side = false, testID }: SheetProps) {
  const t = useTheme();
  const tLabel = useUiTranslate();
  const window = useWindowDimensions();
  const placement = usePlacement(side);
  const card: ViewStyle =
    placement === "bottom"
      ? { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 22, paddingTop: 20, paddingBottom: 34, maxHeight: window.height * 0.92 }
      : placement === "center"
        ? { width: "100%", maxWidth: DIALOG_WIDTH, borderRadius: t.radius.lg, padding: 24, maxHeight: window.height * 0.86 }
        : { width: Math.min(PANEL_WIDTH, window.width), height: "100%", padding: 24 };
  const body = scroll ? (
    <ScrollView
      style={placement === "side" ? { flex: 1 } : { maxHeight: window.height * (placement === "bottom" ? 0.6 : 0.62) }}
      contentContainerStyle={{ paddingBottom: 8 }}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  ) : (
    children
  );
  return (
    <Overlay visible={visible} onClose={onClose} onDismissed={onDismissed} label={title} placement={placement} testID={testID}>
      <View style={[{ backgroundColor: t.bg }, card]}>
        {placement === "bottom" ? (
          <View style={{ width: 44, height: 5, borderRadius: 999, alignSelf: "center", marginBottom: 18, backgroundColor: t.neutral[400] }} />
        ) : null}
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12, marginBottom: 16 }}>
          <View style={{ flex: 1 }}>
            <Display size={22}>{title}</Display>
          </View>
          {placement === "bottom" ? null : <IconButton icon="close" label={tLabel("common.close")} onPress={onClose} testID={testID ? `${testID}-close` : undefined} />}
        </View>
        {body}
        {footer ? <View style={{ marginTop: 16 }}>{footer}</View> : null}
      </View>
    </Overlay>
  );
}
