import { ColorPicker } from "@fm/ui/pickers/color";
import { useI18n } from "./i18n/index.ts";
import { PICKER_WHITE, PRESET_COLORS, type ControllerSettings, type LedCommand, type LedConnection } from "../lib/index.ts";
import { Badge, Body, Button, Card, Display, ErrorText, Field, InlineAction, Title, useTheme, pressA11y } from "@fm/ui/core";
import { useEffect, useState } from "react";
import { Keyboard, Pressable, Text, View } from "react-native";

interface Props {
  settings: ControllerSettings;
  connection?: LedConnection;
  error?: string;
  busy: boolean;
  working: boolean;
  saving: boolean;
  onSaveSettings: (change: Partial<ControllerSettings>) => Promise<boolean>;
  onConnect: () => void;
  onDisconnect: () => void;
  onCommand: (command: LedCommand) => void;
}

export function ControllerCard({ settings, connection, error, busy, working, saving, onSaveSettings, onConnect, onDisconnect, onCommand }: Props) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(settings.name);
  const [draftAddress, setDraftAddress] = useState(settings.address);
  const [selectedColor, setSelectedColor] = useState<string>(PICKER_WHITE);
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
    if (connection) onCommand({ kind: "set", color });
  }

  const savedColor = settings.customColors.includes(selectedColor) || PRESET_COLORS.some((preset) => preset.hex === selectedColor);

  return (
    <Card>
      <View className="gap-4 p-4">
        <View className="flex-row items-center justify-between gap-3">
          <Display size={20}>{settings.name}</Display>
          <InlineAction label={editing ? t("controller.cancel") : t("controller.edit")} onPress={editing ? cancelEdit : () => setEditing(true)} disabled={busy} />
        </View>
        <Badge label={connection ? t("controller.connected", { profile: connection.profile }) : working ? t("controller.connecting") : t("controller.disconnected")} tone={connection ? "accent" : "neutral"} />
        {editing ? (
          <View className="gap-3">
            <Field label={t("controller.name")} value={draftName} onChangeText={setDraftName} maxLength={32} returnKeyType="done" />
            <Field
              label={t("controller.address")}
              value={draftAddress}
              onChangeText={setDraftAddress}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={17}
              editable={!connection && !busy}
              returnKeyType="done"
            />
            {connection ? <Body>{t("controller.addressLocked")}</Body> : null}
            <Button title={t("controller.save")} onPress={() => void saveEdit()} disabled={busy} busy={saving} />
          </View>
        ) : (
          <>
            <Button
              title={connection ? t("controller.disconnect") : t("controller.connect")}
              tone={connection ? "quiet" : "primary"}
              onPress={connection ? onDisconnect : onConnect}
              disabled={busy}
              busy={working}
            />
            {connection ? (
              <View className="gap-5">
                <View className="flex-row gap-3">
                  <View className="flex-1"><Button title={t("light.on")} onPress={() => onCommand({ kind: "on" })} disabled={busy} /></View>
                  <View className="flex-1"><Button title={t("light.off")} tone="quiet" onPress={() => onCommand({ kind: "off" })} disabled={busy} /></View>
                </View>
                <View className="gap-3">
                  <Title>{t("color.heading")}</Title>
                  <View className="flex-row flex-wrap gap-2">
                    {PRESET_COLORS.map((preset) => (
                      <ColorChoice key={preset.key} name={t(preset.key)} color={preset.hex} selected={selectedColor === preset.hex} disabled={busy} onPress={() => selectColor(preset.hex)} />
                    ))}
                  </View>
                  {settings.customColors.length > 0 ? (
                    <View className="gap-2">
                      <Body>{t("color.saved")}</Body>
                      <View className="flex-row flex-wrap gap-2">
                        {settings.customColors.map((color) => (
                          <ColorChoice key={color} name={color} color={color} selected={selectedColor === color} disabled={busy} onPress={() => selectColor(color)} />
                        ))}
                      </View>
                    </View>
                  ) : null}
                  <Button title={pickerOpen ? t("color.hidePicker") : t("color.showPicker")} tone="quiet" onPress={() => setPickerOpen((current) => !current)} disabled={busy} />
                  {pickerOpen ? (
                    <View className="gap-3">
                      <ColorPicker color={selectedColor} onChange={setSelectedColor} hueLabel={t("color.hue")} shadeLabel={t("color.shade")} />
                      <Body>{t("color.selected", { color: selectedColor })}</Body>
                      <View className="flex-row gap-3">
                        <View className="flex-1"><Button title={t("color.apply")} onPress={() => onCommand({ kind: "set", color: selectedColor })} disabled={busy} /></View>
                        <View className="flex-1"><Button title={t("color.save")} tone="quiet" onPress={() => void addColor()} disabled={busy || savedColor || settings.customColors.length >= 12} busy={saving} /></View>
                      </View>
                      {settings.customColors.length >= 12 ? <Body>{t("color.limit")}</Body> : null}
                    </View>
                  ) : null}
                  {settings.customColors.length > 0 ? (
                    <View className="flex-row flex-wrap gap-3">
                      {settings.customColors.map((color) => (
                        <InlineAction key={color} label={t("color.remove", { color })} onPress={() => void onSaveSettings({ customColors: settings.customColors.filter((item) => item !== color) })} disabled={busy} />
                      ))}
                    </View>
                  ) : null}
                </View>
                <View className="gap-2">
                  <Field label={t("light.brightness")} placeholder="100" value={brightness} onChangeText={setBrightness} keyboardType="number-pad" maxLength={3} />
                  <Button title={t("light.setBrightness")} tone="quiet" onPress={() => onCommand({ kind: "brightness", value: brightness.trim() === "" ? NaN : Number(brightness) })} disabled={busy} />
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

function ColorChoice({ name, color, selected, disabled, onPress }: { name: string; color: string; selected: boolean; disabled: boolean; onPress: () => void }) {
  const theme = useTheme();
  const { t } = useI18n();
  return (
    <Pressable
      {...pressA11y("button", { disabled, selected })}
      accessibilityLabel={t("color.set", { color: name })}
      disabled={disabled}
      onPress={onPress}
      style={{ flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 10, paddingVertical: 8, borderRadius: theme.radius.md, borderWidth: selected ? 2 : 1, borderColor: selected ? theme.accent.DEFAULT : theme.divider, backgroundColor: theme.surface, opacity: disabled ? 0.5 : 1 }}
    >
      <View style={{ width: 18, height: 18, borderRadius: theme.radius.md, backgroundColor: color, borderWidth: 1, borderColor: theme.divider }} />
      <Text style={{ color: theme.text, fontFamily: theme.fonts?.medium, fontSize: 13 }}>{name}</Text>
    </Pressable>
  );
}
