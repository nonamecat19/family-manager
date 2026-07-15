import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View } from "react-native";

import { Icon, type IconName } from "../icons.tsx";
import { useUiTranslate } from "../labels.tsx";
import { Overlay } from "../overlays/Overlay.tsx";
import { useTheme } from "../theme.tsx";
import { ShortcutHint } from "./ShortcutHint.tsx";

export interface Command {
  key: string;
  label: string;
  hint?: string;
  icon?: IconName;
  shortcut?: string;
  run: () => void;
}

export interface CommandPaletteProps {
  visible: boolean;
  onClose: () => void;
  commands: readonly Command[];
  title?: string;
  placeholder?: string;
  emptyLabel?: string;
  onQueryChange?: (query: string) => void;
  filter?: boolean;
  testID?: string;
}

const LISTBOX = { role: "listbox" } as object;

function matches(command: Command, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === "") return true;
  return `${command.label} ${command.hint ?? ""}`.toLowerCase().includes(needle);
}

export function CommandPalette({
  visible,
  onClose,
  commands,
  title,
  placeholder,
  emptyLabel,
  onQueryChange,
  filter = true,
  testID,
}: CommandPaletteProps) {
  const t = useTheme();
  const tLabel = useUiTranslate();
  const window = useWindowDimensions();
  const base = useId().replace(/:/g, "");
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const shown = useMemo(() => (filter ? commands.filter((command) => matches(command, query)) : commands), [commands, filter, query]);
  const name = title ?? tLabel("ui.commands");

  useEffect(() => {
    if (!visible) setQuery("");
  }, [visible]);
  const queried = useRef(onQueryChange);
  queried.current = onQueryChange;
  useEffect(() => {
    setCursor(0);
    queried.current?.(query);
  }, [query]);
  useEffect(() => {
    setCursor((at) => (at < shown.length ? at : 0));
  }, [shown.length]);

  const run = (command: Command | undefined) => {
    if (!command) return;
    onClose();
    command.run();
  };
  const optionId = (index: number) => `${base}-option-${index}`;
  const listId = `${base}-list`;
  const active = shown[cursor];

  return (
    <Overlay visible={visible} onClose={onClose} label={name} placement="center" testID={testID}>
      <View
        style={{
          width: "100%",
          maxWidth: 560,
          maxHeight: window.height * 0.7,
          borderRadius: t.radius.lg,
          backgroundColor: t.bg,
          borderWidth: 1,
          borderColor: t.divider,
          overflow: "hidden",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, borderBottomWidth: 1, borderColor: t.divider }}>
          <Icon name="funnel" size={18} color={t.muted} />
          <TextInput
            testID={testID ? `${testID}-input` : undefined}
            autoFocus
            value={query}
            onChangeText={setQuery}
            placeholder={placeholder ?? tLabel("ui.commandSearch")}
            placeholderTextColor={t.muted}
            accessibilityLabel={name}
            role="combobox"
            aria-expanded
            aria-controls={shown.length > 0 ? listId : undefined}
            aria-activedescendant={active ? optionId(cursor) : undefined}
            aria-autocomplete="list"
            onKeyPress={(event) => {
              const key = event.nativeEvent.key;
              if (key === "ArrowDown" || key === "ArrowUp") {
                event.preventDefault?.();
                const step = key === "ArrowDown" ? 1 : -1;
                setCursor((current) => (shown.length === 0 ? 0 : (current + step + shown.length) % shown.length));
              }
            }}
            onSubmitEditing={() => run(active)}
            submitBehavior="submit"
            style={{ flex: 1, minHeight: 52, color: t.text, fontSize: 16, fontFamily: t.fonts?.body, ...(Platform.OS === "web" ? { outlineStyle: "none" as never } : null) }}
          />
        </View>
        <ScrollView keyboardShouldPersistTaps="handled">
          {shown.length > 0 ? (
          <View nativeID={listId} id={listId} {...LISTBOX} aria-label={name} style={{ paddingVertical: 6 }}>
            {shown.map((command, index) => {
              const selected = index === cursor;
              return (
                <Pressable
                  key={command.key}
                  nativeID={optionId(index)}
                  id={optionId(index)}
                  testID={testID ? `${testID}-${command.key}` : undefined}
                  role="option"
                  aria-selected={selected}
                  accessibilityState={{ selected }}
                  focusable={false}
                  tabIndex={-1}
                  onHoverIn={() => setCursor(index)}
                  onPress={() => run(command)}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                    minHeight: 44,
                    paddingHorizontal: 16,
                    paddingVertical: 8,
                    backgroundColor: selected ? t.accentSoft : undefined,
                  }}
                >
                  {command.icon ? <Icon name={command.icon} size={18} color={t.accent[700]} /> : null}
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ color: t.text, fontSize: 15, fontFamily: t.fonts?.semibold, fontWeight: "600" }}>{command.label}</Text>
                    {command.hint ? <Text style={{ color: t.muted, fontSize: 13, fontFamily: t.fonts?.body }}>{command.hint}</Text> : null}
                  </View>
                  {command.shortcut ? <ShortcutHint shortcut={command.shortcut} /> : null}
                </Pressable>
              );
            })}
          </View>
          ) : (
            <Text style={{ color: t.muted, fontSize: 14, fontFamily: t.fonts?.body, textAlign: "center", padding: 20 }}>
              {emptyLabel ?? tLabel("ui.noMatches")}
            </Text>
          )}
        </ScrollView>
      </View>
    </Overlay>
  );
}
