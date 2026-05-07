import { useContext, useMemo, useState, type ReactNode } from "react";
import { ScrollView, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";

import { Fab } from "../actions/Fab.tsx";
import { Touchable } from "../actions/Touchable.tsx";
import { useFontScale } from "../fontScale.tsx";
import { Icon, type IconName } from "../icons.tsx";
import { useUiTranslate } from "../labels.tsx";
import { TAB_BAR, tabBarMetrics } from "../tabBar.ts";
import { Heading } from "../text/Heading.tsx";
import { useTheme } from "../theme.tsx";
import { CommandPalette, type Command } from "./CommandPalette.tsx";
import { RailTip } from "./RailTip";
import { listFits, PALETTE_SHORTCUT, SHELL_PANE, shellLayout, type ShellLayout } from "./layout.ts";
import { ShortcutHint } from "./ShortcutHint.tsx";
import { useShortcuts, type Shortcut } from "./shortcuts.ts";

export interface ShellItem {
  key: string;
  label: string;
  icon: IconName;
  badge?: boolean;
  shortcut?: string;
}

export interface ShellAction {
  label: string;
  icon: IconName;
  onPress: () => void;
  shortcut?: string;
}

export interface AppShellProps {
  title: string;
  items: readonly ShellItem[];
  current: string;
  onSelect: (key: string) => void;
  children: ReactNode;
  list?: ReactNode;
  sidebar?: ReactNode;
  action?: ShellAction;
  commands?: readonly Command[];
  onQueryChange?: (query: string) => void;
  layout?: ShellLayout;
  bare?: boolean;
  reserve?: number;
  testID?: string;
}

function Dot() {
  const t = useTheme();
  return <View style={{ position: "absolute", top: -2, right: -4, width: 8, height: 8, borderRadius: 4, backgroundColor: t.danger }} />;
}

function TabBar({ items, current, onSelect, label }: { items: readonly ShellItem[]; current: string; onSelect: (key: string) => void; label: string }) {
  const t = useTheme();
  const insets = useContext(SafeAreaInsetsContext);
  const metrics = tabBarMetrics(useFontScale(), insets?.bottom ?? 0);
  return (
    <View
      role="tablist"
      aria-label={label}
      style={{
        flexDirection: "row",
        minHeight: metrics.height,
        paddingTop: TAB_BAR.paddingTop,
        paddingBottom: metrics.paddingBottom,
        borderTopWidth: TAB_BAR.borderTopWidth,
        borderColor: t.neutral[300],
        backgroundColor: t.neutral[100],
      }}
    >
      {items.map((item) => {
        const on = item.key === current;
        const ink = on ? t.accent[700] : t.muted;
        return (
          <Touchable
            key={item.key}
            testID={`shell-tab-${item.key}`}
            role="tab"
            selected={on}
            label={item.label}
            onPress={() => onSelect(item.key)}
            radius={12}
            style={{ flex: 1, minWidth: 0, alignItems: "center", gap: 4, paddingHorizontal: 2 }}
          >
            <View>
              <Icon name={item.icon} size={24} color={ink} width={2.4} />
              {item.badge ? <Dot /> : null}
            </View>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.6}
              maxFontSizeMultiplier={TAB_BAR.labelMaxScale}
              style={{ alignSelf: "stretch", textAlign: "center", color: ink, fontSize: TAB_BAR.labelFontSize, lineHeight: TAB_BAR.labelLineHeight, fontFamily: t.fonts?.heavy }}
            >
              {item.label}
            </Text>
          </Touchable>
        );
      })}
    </View>
  );
}

function NavRow({ item, on, compact, onPress }: { item: ShellItem; on: boolean; compact: boolean; onPress: () => void }) {
  const t = useTheme();
  const ink = on ? t.accent[800] : t.text;
  const icon = (
    <View>
      <Icon name={item.icon} size={compact ? 22 : 18} color={on ? t.accent[700] : t.muted} />
      {item.badge ? <Dot /> : null}
    </View>
  );
  if (compact) {
    return (
      <Touchable
        testID={`shell-nav-${item.key}`}
        label={item.label}
        current={on}
        onPress={onPress}
        radius={12}
        style={{ alignItems: "center", justifyContent: "center", minHeight: 48, borderRadius: 12, backgroundColor: on ? t.accentSoft : undefined }}
      >
        {({ hovered, focused }) => (
          <>
            {icon}
            <RailTip label={item.label} shown={hovered || focused} />
          </>
        )}
      </Touchable>
    );
  }
  return (
    <Touchable
      testID={`shell-nav-${item.key}`}
      current={on}
      onPress={onPress}
      radius={12}
      style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 40, paddingHorizontal: 12, borderRadius: 12, backgroundColor: on ? t.accentSoft : undefined }}
    >
      {icon}
      <Text style={{ flexShrink: 1, flexGrow: 1, color: ink, fontSize: 14.5, fontFamily: on ? t.fonts?.bold : t.fonts?.medium }}>{item.label}</Text>
      {item.shortcut ? <ShortcutHint shortcut={item.shortcut} /> : null}
    </Touchable>
  );
}

function SearchButton({ compact, onPress }: { compact: boolean; onPress: () => void }) {
  const t = useTheme();
  const tLabel = useUiTranslate();
  const label = tLabel("ui.commands");
  return (
    <Touchable
      testID="shell-search"
      label={compact ? label : undefined}
      popup="listbox"
      onPress={onPress}
      radius={12}
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: compact ? "center" : "flex-start",
        gap: 10,
        minHeight: 40,
        paddingHorizontal: compact ? 0 : 12,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: t.neutral[300],
        backgroundColor: t.surface,
      }}
    >
      <Icon name="funnel" size={16} color={t.muted} />
      {compact ? null : <Text style={{ flex: 1, color: t.muted, fontSize: 14, fontFamily: t.fonts?.body }}>{label}</Text>}
      {compact ? null : <ShortcutHint shortcut={PALETTE_SHORTCUT} />}
    </Touchable>
  );
}

function ActionButton({ action, compact }: { action: ShellAction; compact: boolean }) {
  const t = useTheme();
  return (
    <Touchable
      testID="shell-action"
      label={action.label}
      onPress={action.onPress}
      radius={12}
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        minHeight: 44,
        paddingHorizontal: compact ? 0 : 14,
        borderRadius: 12,
        backgroundColor: t.accent.DEFAULT,
      }}
    >
      <Icon name={action.icon} size={18} color={t.accentFg} />
      {compact ? null : <Text style={{ flexShrink: 1, color: t.accentFg, fontSize: 14.5, fontFamily: t.fonts?.bold }}>{action.label}</Text>}
    </Touchable>
  );
}

export function AppShell({
  title,
  items,
  current,
  onSelect,
  children,
  list,
  sidebar,
  action,
  commands,
  onQueryChange,
  layout: forced,
  bare = false,
  reserve = 0,
  testID,
}: AppShellProps) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const layout = forced ?? shellLayout(width);
  const [palette, setPalette] = useState(false);
  const hasPalette = commands !== undefined && (commands.length > 0 || onQueryChange !== undefined);
  const shortcuts = useMemo<Shortcut[]>(() => {
    const out: Shortcut[] = [];
    if (hasPalette) out.push({ key: PALETTE_SHORTCUT, run: () => setPalette(true) });
    if (action?.shortcut) out.push({ key: action.shortcut, run: action.onPress });
    for (const item of items) if (item.shortcut) out.push({ key: item.shortcut, run: () => onSelect(item.key) });
    return out;
  }, [action, hasPalette, items, onSelect]);
  useShortcuts(shortcuts);

  const showList = list !== undefined && !bare && listFits(width, layout, reserve, bare);
  const paletteView = hasPalette ? (
    <CommandPalette
      visible={palette}
      onClose={() => setPalette(false)}
      commands={commands}
      onQueryChange={onQueryChange}
      filter={onQueryChange === undefined}
      testID="shell-palette"
    />
  ) : null;

  if (layout === "tabs") {
    return (
      <View testID={testID} style={{ flex: 1, backgroundColor: t.bg }}>
        <View style={{ flex: 1, minHeight: 0 }}>
          {children}
          {action ? <Fab icon={action.icon} label={action.label} onPress={action.onPress} testID="shell-action" /> : null}
        </View>
        <TabBar items={items} current={current} onSelect={onSelect} label={title} />
        {paletteView}
      </View>
    );
  }

  const compact = layout === "rail";
  return (
    <View testID={testID} style={{ flex: 1, flexDirection: "row", backgroundColor: t.bg }}>
      {bare ? null : (
        <View
          role="navigation"
          aria-label={title}
          style={{
            width: compact ? SHELL_PANE.rail : SHELL_PANE.sidebar,
            gap: 12,
            paddingHorizontal: compact ? 8 : 14,
            paddingVertical: 16,
            zIndex: 1,
            borderRightWidth: 1,
            borderColor: t.neutral[300],
            backgroundColor: t.neutral[200],
          }}
        >
          {compact ? null : (
            <View style={{ paddingHorizontal: 8 }}>
              <Heading level={2}>{title}</Heading>
            </View>
          )}
          {action ? <ActionButton action={action} compact={compact} /> : null}
          {hasPalette ? <SearchButton compact={compact} onPress={() => setPalette(true)} /> : null}
          <View style={{ gap: 2 }}>
            {items.map((item) => (
              <NavRow key={item.key} item={item} on={item.key === current} compact={compact} onPress={() => onSelect(item.key)} />
            ))}
          </View>
          {!compact && sidebar ? <ScrollView style={{ flex: 1 }}>{sidebar}</ScrollView> : null}
        </View>
      )}
      {showList ? (
        <View testID="shell-list" style={{ width: SHELL_PANE.list, borderRightWidth: 1, borderColor: t.neutral[300], backgroundColor: t.surface }}>
          {list}
        </View>
      ) : null}
      <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
      {paletteView}
    </View>
  );
}
