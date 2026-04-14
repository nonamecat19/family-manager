import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";

import { alpha } from "@fm/theme";

import { Icon } from "../icons.tsx";
import { Screen } from "../layout/Screen.tsx";
import type { Theme } from "@fm/theme";

import { useTheme } from "../theme.tsx";

function cookInk(t: Theme): { deep: string; ink: string } {
  const night = t.scheme === "dark";
  return { deep: night ? t.accent[100] : t.accent[900], ink: night ? t.accent[900] : t.accent[100] };
}

export interface StepTimerProps {
  time: string;
  hint?: string;
  done: boolean;
  label: string;
  onPress: () => void;
  testID?: string;
}

export function StepTimer({ time, hint, done, label, onPress, testID }: StepTimerProps) {
  const t = useTheme();
  const { ink: light } = cookInk(t);
  const ink = done ? t.accentFg : light;
  const name = [time, hint, label].filter(Boolean).join(", ");
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={name}
      onPress={onPress}
      className="flex-row items-center gap-2.5 self-start rounded-full px-5 py-3"
      style={{ backgroundColor: done ? t.accent.DEFAULT : alpha(light, 0.1) }}
    >
      <Icon name="plan" size={18} color={ink} width={2.4} />
      <Text style={{ color: ink, fontFamily: t.fonts?.heavy, fontSize: 16 }}>
        {time}{" "}
      </Text>
      {hint ? <Text style={{ color: light, fontFamily: t.fonts?.semibold, fontSize: 13 }}>{hint}</Text> : null}
    </Pressable>
  );
}

export interface CookModeStrings {
  close: string;
  previous: string;
  next: string;
  nextLabel: string;
}

export interface CookModeProps {
  progress: string;
  total: number;
  index: number;
  instruction: string;
  timer?: ReactNode;
  strings: CookModeStrings;
  onClose: () => void;
  onPrevious: () => void;
  onNext: () => void;
  testID?: string;
}

export function CookMode({ progress, total, index, instruction, timer, strings, onClose, onPrevious, onNext, testID }: CookModeProps) {
  const t = useTheme();
  const first = index === 0;
  const { deep, ink } = cookInk(t);
  return (
    <View testID={testID} style={{ flex: 1, backgroundColor: deep }}>
      <Screen edges={["top", "bottom"]} transparent>
        <View className="flex-1 px-6.5 pb-8.5 pt-lg">
          <View className="flex-row items-center justify-between">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={strings.close}
              onPress={onClose}
              className="h-10 w-10 items-center justify-center rounded-full"
              style={{ backgroundColor: alpha(ink, 0.14) }}
            >
              <Icon name="close" size={20} color={ink} />
            </Pressable>
            <Text className="uppercase tracking-[1.5px]" style={{ color: ink, fontFamily: t.fonts?.heavy, fontSize: 13 }}>
              {progress}
            </Text>
            <View className="w-10" />
          </View>

          <View className="mt-5.5 flex-row gap-1.25">
            {Array.from({ length: total }, (_, i) => (
              <View
                key={i}
                className="h-[4px] flex-1 rounded-full"
                style={{ backgroundColor: i <= index ? t.accent[500] : alpha(ink, 0.22) }}
              />
            ))}
          </View>

          <View className="flex-1 justify-center gap-6.5 py-7.5">
            <View className="h-[74px] w-[74px] items-center justify-center rounded-full" style={{ backgroundColor: t.accent.DEFAULT }}>
              <Text style={{ color: t.accentFg, fontFamily: t.fonts?.display, fontSize: 30 }}>{index + 1}</Text>
            </View>
            <Text style={{ color: ink, fontFamily: t.fonts?.display, fontSize: 30, lineHeight: 37 }}>{instruction}</Text>
            {timer}
          </View>

          <View className="flex-row gap-3">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={strings.previous}
              accessibilityState={{ disabled: first }}
              disabled={first}
              onPress={onPrevious}
              className="h-[56px] w-[56px] flex-none items-center justify-center rounded-full border-2"
              style={{ borderColor: alpha(ink, 0.3), opacity: first ? 0.4 : 1 }}
            >
              <Icon name="back" size={22} color={ink} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={strings.nextLabel}
              onPress={onNext}
              className="h-[56px] flex-1 items-center justify-center rounded-full"
              style={{ backgroundColor: t.accent.DEFAULT }}
            >
              <Text style={{ color: t.accentFg, fontFamily: t.fonts?.heavy, fontSize: 16 }}>{strings.next}</Text>
            </Pressable>
          </View>
        </View>
      </Screen>
    </View>
  );
}
