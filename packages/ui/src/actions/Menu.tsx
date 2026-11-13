import { useEffect, useRef, useState } from "react";
import { Modal, Platform, Pressable, Text, useWindowDimensions, View } from "react-native";

import { Icon, type IconName } from "../icons.tsx";
import { useTheme } from "../theme.tsx";
import { Touchable, type HostNode } from "./Touchable.tsx";

export interface MenuItem {
  key: string;
  label: string;
  onSelect: () => void;
  tone?: "default" | "danger";
  disabled?: boolean;
  icon?: IconName;
}

export interface MenuProps {
  label: string;
  items: readonly MenuItem[];
  icon?: IconName;
  testID?: string;
}

interface Anchor {
  below: number;
  above: number;
  right: number;
}

function bodyHasFocus(): boolean {
  if (Platform.OS !== "web" || typeof document === "undefined") return true;
  const active = document.activeElement;
  return active === null || active === document.body;
}

function dialogName(label: string) {
  return Platform.OS === "web" ? ({ "aria-label": label } as object) : {};
}

export function Menu({ label, items, icon = "dots-three", testID }: MenuProps) {
  const t = useTheme();
  const window = useWindowDimensions();
  const trigger = useRef<HostNode | null>(null);
  const rows = useRef<(HostNode | null)[]>([]);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [height, setHeight] = useState(0);
  const pending = useRef<(() => void) | null>(null);
  const enabled = items.map((item, index) => (item.disabled ? -1 : index)).filter((index) => index >= 0);

  const open = () => {
    const node = trigger.current;
    if (!node?.measureInWindow) return;
    node.measureInWindow((x, y, width, height) => {
      setHeight(0);
      setAnchor({ below: y + height + 4, above: y - 4, right: Math.max(8, window.width - (x + width)) });
    });
  };

  const settle = () => {
    const action = pending.current;
    pending.current = null;
    action?.();
    if (bodyHasFocus()) trigger.current?.focus?.();
  };

  const close = (then?: () => void) => {
    pending.current = then ?? null;
    setAnchor(null);
    if (Platform.OS !== "ios") setTimeout(settle, 0);
  };

  const fitsBelow = anchor ? anchor.below + height <= window.height - 8 : true;
  const top = anchor ? (fitsBelow || height === 0 ? anchor.below : Math.max(8, anchor.above - height)) : 0;

  useEffect(() => {
    if (!anchor) return;
    const first = enabled[0];
    if (first === undefined) return;
    const timer = setTimeout(() => rows.current[first]?.focus?.(), 0);
    return () => clearTimeout(timer);
  }, [anchor]);

  const move = (from: number, key: string) => {
    if (enabled.length === 0) return false;
    const at = enabled.indexOf(from);
    const target =
      key === "ArrowDown"
        ? enabled[(at + 1) % enabled.length]
        : key === "ArrowUp"
          ? enabled[(at - 1 + enabled.length) % enabled.length]
          : key === "Home"
            ? enabled[0]
            : key === "End"
              ? enabled[enabled.length - 1]
              : undefined;
    if (target === undefined) return false;
    rows.current[target]?.focus?.();
    return true;
  };

  return (
    <>
      <Touchable
        hostRef={(node) => {
          trigger.current = node;
        }}
        testID={testID}
        label={label}
        expanded={anchor !== null}
        popup="menu"
        onPress={open}
        radius={12}
        className="h-9 w-9 flex-none items-center justify-center rounded-xl"
      >
        <Icon name={icon} size={20} color={t.text} />
      </Touchable>
      <Modal transparent visible={anchor !== null} onRequestClose={() => close()} onDismiss={Platform.OS === "ios" ? settle : undefined} animationType="none" {...dialogName(label)}>
        <Pressable
          accessible={false}
          focusable={false}
          onPress={() => close()}
          style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0 }}
        />
        {anchor ? (
          <View
            testID={testID ? `${testID}-menu` : undefined}
            accessibilityRole="menu"
            onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
            accessibilityLabel={label}
            style={{
              position: "absolute",
              top,
              opacity: height === 0 ? 0 : 1,
              right: anchor.right,
              minWidth: 200,
              maxWidth: Math.min(320, window.width - 16),
              paddingVertical: 6,
              borderRadius: t.radius.md,
              backgroundColor: t.surface,
              borderWidth: 1,
              borderColor: t.divider,
              shadowColor: t.scrim,
              shadowOpacity: 0.18,
              shadowRadius: 16,
              shadowOffset: { width: 0, height: 6 },
              elevation: 6,
            }}
          >
            {items.map((item, index) => {
              const ink = item.tone === "danger" ? t.danger : t.text;
              return (
                <Touchable
                  key={item.key}
                  hostRef={(node) => {
                    rows.current[index] = node;
                  }}
                  testID={testID ? `${testID}-${item.key}` : undefined}
                  role="menuitem"
                  label={item.label}
                  disabled={item.disabled}
                  onKeyDown={(event) => {
                    if (move(index, event.nativeEvent.key)) event.preventDefault?.();
                    if (event.nativeEvent.key === "Tab") {
                      event.preventDefault?.();
                      close();
                    }
                  }}
                  onPress={() => close(item.onSelect)}
                  radius={0}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                    minHeight: 44,
                    paddingHorizontal: 14,
                    opacity: item.disabled ? 0.4 : 1,
                  }}
                >
                  {item.icon ? <Icon name={item.icon} size={18} color={ink} /> : null}
                  <Text style={{ color: ink, fontSize: 14.5, fontFamily: t.fonts?.semibold, fontWeight: "600" }}>
                    {item.label}
                  </Text>
                </Touchable>
              );
            })}
          </View>
        ) : null}
      </Modal>
    </>
  );
}
