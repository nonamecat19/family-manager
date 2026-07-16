import { useRecipe } from "@fm/api/recipes";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { AppState, Pressable, Text, View } from "react-native";
import { Icon, organic, Screen } from "@fm/ui";

import { pauseCountdown, remainingMilliseconds, startCountdown, type Countdown } from "../../../components/organic/countdown.ts";

import { useI18n } from "../../../components/i18n/index.tsx";

export default function CookScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { t } = useI18n();
  const recipe = useRecipe(id);

  const [index, setIndex] = useState(0);
  const steps = recipe.data?.steps ?? [];
  const step = steps[index];

  return (
    <View className="flex-1 bg-accent-900">
      <Screen edges={["top", "bottom"]} className="bg-transparent">
        <View className="flex-1 px-6.5 pb-8.5 pt-lg">
          <View className="flex-row items-center justify-between">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("cook.leaveCookMode")}
              onPress={() => router.back()}
              className="h-10 w-10 items-center justify-center rounded-full bg-white/[0.14]"
            >
              <Icon name="close" size={20} color={organic.accent[100]} />
            </Pressable>
            <Text className="font-fig-x text-13 uppercase tracking-[1.5px] text-accent-100 opacity-65">
              {steps.length > 0 ? t("cook.stepOf", { index: index + 1, total: steps.length }) : t("cook.cook")}
            </Text>
            <View className="w-10" />
          </View>

          <View className="mt-5.5 flex-row gap-1.25">
            {steps.map((s, i) => (
              <View
                key={i}
                className={`h-[4px] flex-1 rounded-full ${
                  i <= index ? "bg-accent-500" : "bg-white/[0.22]"
                }`}
              />
            ))}
          </View>

          <View className="flex-1 justify-center gap-6.5 py-7.5">
            <View className="h-[74px] w-[74px] items-center justify-center rounded-full bg-accent-500">
              <Text className="font-cap text-30 text-accent-900">{index + 1}</Text>
            </View>
            <Text className="font-cap text-30 leading-[37px] text-accent-100">
              {step?.instruction ?? t("cook.noStepsYet")}
            </Text>
            {step && step.durationSeconds > 0 && (
              <StepTimer key={`${index}-${step.durationSeconds}`} seconds={step.durationSeconds} />
            )}
          </View>

          <View className="flex-row gap-3">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("cook.previousStep")}
              disabled={index === 0}
              onPress={() => setIndex((i) => Math.max(0, i - 1))}
              className={`h-[56px] w-[56px] flex-none items-center justify-center rounded-full border-2 border-white/30 ${
                index === 0 ? "opacity-40" : ""
              }`}
            >
              <Icon name="back" size={22} color={organic.accent[100]} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={index >= steps.length - 1 ? t("cook.finishCooking") : t("cook.nextStep")}
              onPress={() => {
                if (index >= steps.length - 1) router.back();
                else setIndex((i) => i + 1);
              }}
              className="h-[56px] flex-1 items-center justify-center rounded-full bg-accent-500"
            >
              <Text className="font-fig-x text-16 text-accent-900">
                {index >= steps.length - 1 ? t("cook.done") : t("cook.nextStep")}
              </Text>
            </Pressable>
          </View>
        </View>
      </Screen>
    </View>
  );
}

function StepTimer({ seconds }: { seconds: number }) {
  const { t } = useI18n();
  const [timer, setTimer] = useState<Countdown>({ remainingMs: seconds * 1000, deadline: null });
  const [now, setNow] = useState(Date.now);
  const remaining = Math.ceil(remainingMilliseconds(timer, now) / 1000);
  const done = remaining === 0;
  const running = timer.deadline !== null && !done;

  useEffect(() => {
    if (!running) return;
    const update = () => setNow(Date.now());
    const interval = setInterval(update, 1000);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") update();
    });
    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, [running]);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={running ? t("cook.pauseTimer") : done ? t("cook.resetTimer") : t("cook.startTimer")}
      onPress={() => {
        const currentTime = Date.now();
        setNow(currentTime);
        setTimer((current) => {
          if (remainingMilliseconds(current, currentTime) === 0) {
            return { remainingMs: seconds * 1000, deadline: null };
          }
          return current.deadline === null
            ? startCountdown(current, currentTime)
            : pauseCountdown(current, currentTime);
        });
      }}
      className={`flex-row items-center gap-2.5 self-start rounded-full px-5 py-3 ${
        done ? "bg-accent-500" : "bg-white/10"
      }`}
    >
      <Icon name="plan" size={18} color={done ? organic.accent[900] : organic.accent[100]} width={2.4} />
      <Text className={`font-fig-x text-16 ${done ? "text-accent-900" : "text-accent-100"}`}>
        {done ? t("cook.timesUp") : mmss(remaining)}
      </Text>
      {!done && (
        <Text className="font-fig-semi text-13 text-accent-100 opacity-70">
          {running ? t("cook.tapToPause") : t("cook.tapToStart")}
        </Text>
      )}
    </Pressable>
  );
}

function mmss(total: number): string {
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${`${secs}`.padStart(2, "0")}`;
}
