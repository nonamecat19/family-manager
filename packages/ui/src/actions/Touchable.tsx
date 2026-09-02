import { createContext, useCallback, useContext, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  Platform,
  Pressable,
  View,
  type AccessibilityRole,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import { alpha, STATE_LAYER, type Theme } from "@fm/theme";

import { useTheme } from "../theme.tsx";
import { ariaFor, spaceKeyDown } from "./pressA11y.ts";

export const MIN_TARGET = 44;

const BORDER_ALLOWANCE = 2;

let keyboardModality = false;
const listeners = new Set<() => void>();

function setModality(keyboard: boolean) {
  if (keyboardModality === keyboard) return;
  keyboardModality = keyboard;
  for (const listener of listeners) listener();
}

if (Platform.OS === "web" && typeof document !== "undefined") {
  document.addEventListener(
    "keydown",
    (event) => {
      if (!event.metaKey && !event.altKey && !event.ctrlKey) setModality(true);
    },
    true,
  );
  const pointer = () => setModality(false);
  document.addEventListener("pointerdown", pointer, true);
  document.addEventListener("mousedown", pointer, true);
  document.addEventListener("touchstart", pointer, true);
}

const coarsePointer =
  Platform.OS === "web" && typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(pointer: coarse)").matches
    : false;

const CoarsePointer = createContext<boolean | null>(null);

export function TouchTargets({ coarse, children }: { coarse: boolean; children: ReactNode }) {
  return <CoarsePointer.Provider value={coarse}>{children}</CoarsePointer.Provider>;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function idle() {
  return () => {};
}

function readModality() {
  return keyboardModality;
}

export interface HostNode {
  focus?: () => void;
  measureInWindow?: (callback: (x: number, y: number, width: number, height: number) => void) => void;
}

export interface InteractionState {
  pressed: boolean;
  hovered: boolean;
  focused: boolean;
  keyboard: boolean;
}

export function focusRing(t: Theme, focused: boolean): ViewStyle | null {
  if (!focused) return null;
  return { outlineWidth: 2, outlineStyle: "solid", outlineColor: t.accent[700], outlineOffset: 2 };
}

export function stateLayer(t: Theme, state: InteractionState): string | null {
  if (state.pressed) return alpha(t.text, STATE_LAYER.pressed);
  if (state.hovered) return alpha(t.text, STATE_LAYER.hovered);
  return null;
}

function trusted(event: { nativeEvent?: unknown }): boolean {
  return (event.nativeEvent as { isTrusted?: boolean } | undefined)?.isTrusted !== false;
}

function slopFor(size: number | undefined, least: number): number {
  return Math.max(least, size === undefined ? 0 : Math.ceil((MIN_TARGET - size) / 2));
}

function reach(slop: number): number {
  return slop > 0 ? slop + BORDER_ALLOWANCE : 0;
}

export interface TouchableProps {
  label?: string;
  onPress?: () => void;
  onLongPress?: () => void;
  role?: AccessibilityRole;
  disabled?: boolean;
  busy?: boolean;
  selected?: boolean;
  pressed?: boolean;
  checked?: boolean;
  expanded?: boolean;
  current?: boolean;
  describedBy?: string;
  hint?: string;
  popup?: "listbox" | "menu";
  invalid?: boolean;
  radius: number;
  className?: string;
  style?: StyleProp<ViewStyle>;
  layer?: boolean;
  testID?: string;
  nativeID?: string;
  hostRef?: (node: HostNode | null) => void;
  onKeyDown?: (event: { nativeEvent: { key: string }; preventDefault?: () => void }) => void;
  onHoverChange?: (hovered: boolean) => void;
  onFocusChange?: (focused: boolean) => void;
  focusable?: boolean;
  minSlop?: number;
  children: ReactNode | ((state: InteractionState) => ReactNode);
}

export function Touchable({
  label,
  onPress,
  onLongPress,
  role = "button",
  disabled = false,
  busy,
  selected,
  pressed,
  checked,
  expanded,
  current,
  describedBy,
  hint,
  popup,
  invalid,
  radius,
  className,
  style,
  layer = true,
  testID,
  nativeID,
  hostRef,
  onKeyDown,
  onHoverChange,
  onFocusChange,
  focusable,
  minSlop = 0,
  children,
}: TouchableProps) {
  const t = useTheme();
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSize((current) => (current && current.width === width && current.height === height ? current : { width, height }));
  }, []);
  const [focused, setFocused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const keyboard = useSyncExternalStore(focused ? subscribe : idle, readModality, readModality);
  const coarse = useContext(CoarsePointer) ?? coarsePointer;
  const vertical = slopFor(size?.height, minSlop);
  const horizontal = slopFor(size?.width, minSlop);
  const web = Platform.OS === "web";
  const state: Record<string, boolean> = { disabled };
  if (busy !== undefined) state.busy = busy;
  if (selected !== undefined) state.selected = selected;
  if (pressed !== undefined) state.selected = pressed;
  if (checked !== undefined) state.checked = checked;
  if (expanded !== undefined) state.expanded = expanded;
  if (current !== undefined) state.selected = current;
  const webProps = web
    ? {
        onKeyDown: spaceKeyDown(String(role), onPress, disabled, onKeyDown),
        tabIndex: focusable === false ? (-1 as const) : undefined,
        ...ariaFor(String(role), { selected, checked, expanded, busy, current }),
        ...(pressed !== undefined ? { "aria-pressed": pressed } : null),
        "aria-describedby": describedBy,
        "aria-haspopup": popup,
        "aria-invalid": invalid || undefined,
      }
    : {};
  return (
    <Pressable
      ref={hostRef as never}
      testID={testID}
      nativeID={nativeID}
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={state}
      disabled={disabled}
      onPress={onPress}
      onLongPress={onLongPress}
      onLayout={onLayout}
      hitSlop={{ top: vertical, bottom: vertical, left: horizontal, right: horizontal }}
      className={className}
      onHoverIn={(event) => {
        if (!trusted(event)) return;
        setHovered(true);
        onHoverChange?.(true);
      }}
      onHoverOut={() => {
        setHovered(false);
        onHoverChange?.(false);
      }}
      onFocus={() => {
        setFocused(true);
        onFocusChange?.(true);
      }}
      onBlur={() => {
        setFocused(false);
        onFocusChange?.(false);
      }}
      style={[style, focusRing(t, focused && keyboard)]}
      {...webProps}
    >
      {(raw) => {
        const current = { pressed: raw.pressed, hovered, focused, keyboard };
        const tint = layer && !disabled ? stateLayer(t, current) : null;
        return (
          <>
            {coarse && (vertical > 0 || horizontal > 0) ? (
              <View
                aria-hidden
                style={{ position: "absolute", top: -reach(vertical), bottom: -reach(vertical), left: -reach(horizontal), right: -reach(horizontal) }}
              />
            ) : null}
            {tint ? (
              <View
                pointerEvents="none"
                style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, borderRadius: radius, backgroundColor: tint }}
              />
            ) : null}
            {typeof children === "function" ? children(current) : children}
          </>
        );
      }}
    </Pressable>
  );
}
