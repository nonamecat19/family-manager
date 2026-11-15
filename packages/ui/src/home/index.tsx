import { useEffect, useState, type ReactNode } from "react";
import { Keyboard, KeyboardAvoidingView, Pressable, Text as NativeText, View } from "react-native";

import { Button } from "../actions/Button.tsx";
import { InlineAction } from "../actions/deprecated.tsx";
import { pressA11y } from "../actions/pressA11y.ts";
import { ErrorText } from "../chrome/ErrorText.tsx";
import { ScrollBody } from "../chrome/ScrollBody.tsx";
import { Badge } from "../data/Badge.tsx";
import { Card } from "../data/Card.tsx";
import { Field } from "../forms/TextField.tsx";
import { ColorPicker } from "../pickers/ColorPicker.tsx";
import { LanguageChips, type LanguageValue } from "../preferences/LanguageChips.tsx";
import { Display } from "../primitives.tsx";
import { Text } from "../text/Text.tsx";
import { useTheme } from "../theme.tsx";

export type ControllerTextKey =
  | "controller.edit"
  | "controller.cancel"
  | "controller.name"
  | "controller.address"
  | "controller.addressLocked"
  | "controller.save"
  | "controller.connect"
  | "controller.disconnect"
  | "controller.connected"
  | "controller.connecting"
  | "controller.disconnected"
  | "light.on"
  | "light.off"
  | "light.brightness"
  | "light.setBrightness"
  | "color.heading"
  | "color.saved"
  | "color.showPicker"
  | "color.hidePicker"
  | "color.selected"
  | "color.apply"
  | "color.save"
  | "color.limit"
  | "color.remove"
  | "color.set"
  | "color.hue"
  | "color.shade";

export type ControllerText<K extends string = never> = (key: ControllerTextKey | K, params?: Record<string, string | number>) => string;

export interface ControllerSettingsView {
  name: string;
  address: string;
  customColors: readonly string[];
}

export interface ControllerPreset<K extends string = string> {
  key: K;
  hex: string;
}

export type ControllerCommand = { kind: "on" } | { kind: "off" } | { kind: "set"; color: string } | { kind: "brightness"; value: number };

export interface ControllerCardProps<K extends string = string> {
  text: ControllerText<K>;
  settings: ControllerSettingsView;
  profile?: string;
  presets: readonly ControllerPreset<K>[];
  initialColor: string;
  colorLimit?: number;
  error?: string;
  busy: boolean;
  working: boolean;
  saving: boolean;
  onSaveSettings: (change: { name?: string; address?: string; customColors?: string[] }) => Promise<boolean>;
  onConnect: () => void;
  onDisconnect: () => void;
  onCommand: (command: ControllerCommand) => void;
}

function ColorChoice({ name, color, selected, disabled, onPress, label }: { name: string; color: string; selected: boolean; disabled: boolean; onPress: () => void; label: string }) {
  const theme = useTheme();
  return (
    <Pressable
      {...pressA11y("button", { disabled, selected })}
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={{ flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 10, paddingVertical: 8, borderRadius: theme.radius.md, borderWidth: selected ? 2 : 1, borderColor: selected ? theme.accent.DEFAULT : theme.divider, backgroundColor: theme.surface, opacity: disabled ? 0.5 : 1 }}
    >
      <View style={{ width: 18, height: 18, borderRadius: theme.radius.md, backgroundColor: color, borderWidth: 1, borderColor: theme.divider }} />
      <NativeText style={{ color: theme.text, fontFamily: theme.fonts?.medium, fontSize: 13 }}>{name}</NativeText>
    </Pressable>
  );
}

export function ControllerCard<K extends string = string>({
  text,
  settings,
  profile,
  presets,
  initialColor,
  colorLimit = 12,
  error,
  busy,
  working,
  saving,
  onSaveSettings,
  onConnect,
  onDisconnect,
  onCommand,
}: ControllerCardProps<K>) {
  const connected = profile !== undefined;
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(settings.name);
  const [draftAddress, setDraftAddress] = useState(settings.address);
  const [selectedColor, setSelectedColor] = useState(initialColor);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [brightness, setBrightness] = useState("");

  useEffect(() => {
    if (editing) return;
    setDraftName(settings.name);
    setDraftAddress(settings.address);
  }, [editing, settings.name, settings.address]);

  function cancelEdit() {
    Keyboard.dismiss();
    setDraftName(settings.name);
    setDraftAddress(settings.address);
    setEditing(false);
  }

  async function saveEdit() {
    Keyboard.dismiss();
    if (await onSaveSettings({ name: draftName, address: draftAddress })) setEditing(false);
  }

  async function addColor() {
    if (await onSaveSettings({ customColors: [...settings.customColors, selectedColor] })) setPickerOpen(false);
  }

  function selectColor(color: string) {
    setSelectedColor(color);
    if (connected) onCommand({ kind: "set", color });
  }

  const savedColor = settings.customColors.includes(selectedColor) || presets.some((preset) => preset.hex === selectedColor);
  const full = settings.customColors.length >= colorLimit;
  const choice = (name: string, color: string, key: string) => (
    <ColorChoice key={key} name={name} label={text("color.set", { color: name })} color={color} selected={selectedColor === color} disabled={busy} onPress={() => selectColor(color)} />
  );

  return (
    <Card>
      <View className="gap-4 p-4">
        <View className="flex-row items-center justify-between gap-3">
          <Display size={20}>{settings.name}</Display>
          <InlineAction label={editing ? text("controller.cancel") : text("controller.edit")} onPress={editing ? cancelEdit : () => setEditing(true)} disabled={busy} />
        </View>
        <Badge
          label={connected ? text("controller.connected", { profile }) : working ? text("controller.connecting") : text("controller.disconnected")}
          tone={connected ? "accent" : "neutral"}
        />
        {editing ? (
          <View className="gap-3">
            <Field label={text("controller.name")} value={draftName} onChangeText={setDraftName} maxLength={32} returnKeyType="done" />
            <Field
              label={text("controller.address")}
              value={draftAddress}
              onChangeText={setDraftAddress}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={17}
              editable={!connected && !busy}
              returnKeyType="done"
            />
            {connected ? <Text variant="small" tone="muted">{text("controller.addressLocked")}</Text> : null}
            <Button title={text("controller.save")} onPress={() => void saveEdit()} disabled={busy} busy={saving} />
          </View>
        ) : (
          <>
            <Button
              title={connected ? text("controller.disconnect") : text("controller.connect")}
              tone={connected ? "quiet" : "primary"}
              onPress={connected ? onDisconnect : onConnect}
              disabled={busy}
              busy={working}
            />
            {connected ? (
              <View className="gap-5">
                <View className="flex-row gap-3">
                  <View className="flex-1">
                    <Button title={text("light.on")} onPress={() => onCommand({ kind: "on" })} disabled={busy} />
                  </View>
                  <View className="flex-1">
                    <Button title={text("light.off")} tone="quiet" onPress={() => onCommand({ kind: "off" })} disabled={busy} />
                  </View>
                </View>
                <View className="gap-3">
                  <Text variant="title">{text("color.heading")}</Text>
                  <View className="flex-row flex-wrap gap-2">{presets.map((preset) => choice(text(preset.key), preset.hex, preset.key))}</View>
                  {settings.customColors.length > 0 ? (
                    <View className="gap-2">
                      <Text variant="small" tone="muted">{text("color.saved")}</Text>
                      <View className="flex-row flex-wrap gap-2">{settings.customColors.map((color) => choice(color, color, color))}</View>
                    </View>
                  ) : null}
                  <Button title={pickerOpen ? text("color.hidePicker") : text("color.showPicker")} tone="quiet" onPress={() => setPickerOpen((current) => !current)} disabled={busy} />
                  {pickerOpen ? (
                    <View className="gap-3">
                      <ColorPicker color={selectedColor} onChange={setSelectedColor} hueLabel={text("color.hue")} shadeLabel={text("color.shade")} />
                      <Text variant="small" tone="muted">{text("color.selected", { color: selectedColor })}</Text>
                      <View className="flex-row gap-3">
                        <View className="flex-1">
                          <Button title={text("color.apply")} onPress={() => onCommand({ kind: "set", color: selectedColor })} disabled={busy} />
                        </View>
                        <View className="flex-1">
                          <Button title={text("color.save")} tone="quiet" onPress={() => void addColor()} disabled={busy || savedColor || full} busy={saving} />
                        </View>
                      </View>
                      {full ? <Text variant="small" tone="muted">{text("color.limit")}</Text> : null}
                    </View>
                  ) : null}
                  {settings.customColors.length > 0 ? (
                    <View className="flex-row flex-wrap gap-3">
                      {settings.customColors.map((color) => (
                        <InlineAction
                          key={color}
                          label={text("color.remove", { color })}
                          onPress={() => void onSaveSettings({ customColors: settings.customColors.filter((item) => item !== color) })}
                          disabled={busy}
                        />
                      ))}
                    </View>
                  ) : null}
                </View>
                <View className="gap-2">
                  <Field label={text("light.brightness")} placeholder="100" value={brightness} onChangeText={setBrightness} keyboardType="number-pad" maxLength={3} />
                  <Button
                    title={text("light.setBrightness")}
                    tone="quiet"
                    onPress={() => onCommand({ kind: "brightness", value: brightness.trim() === "" ? NaN : Number(brightness) })}
                    disabled={busy}
                  />
                </View>
              </View>
            ) : null}
          </>
        )}
        {error ? <ErrorText>{error}</ErrorText> : null}
      </View>
    </Card>
  );
}

export interface HomeLayoutProps {
  title: string;
  intro: string;
  language: LanguageValue;
  onLanguage: (next: LanguageValue) => void;
  children?: ReactNode;
}

export function HomeLayout({ title, intro, language, onLanguage, children }: HomeLayoutProps) {
  return (
    <KeyboardAvoidingView className="flex-1" behavior="height">
      <ScrollBody>
        <View className="gap-2">
          <Display>{title}</Display>
          <Text variant="small" tone="muted">{intro}</Text>
          <LanguageChips value={language} onChange={onLanguage} />
        </View>
        {children}
      </ScrollBody>
    </KeyboardAvoidingView>
  );
}
