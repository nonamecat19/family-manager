import { toDisplayError } from "@fm/api";
import { useRecipe } from "@fm/api/recipes";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ErrorState, Loading, Screen } from "@fm/ui";
import { CookMode, StepTimer } from "@fm/ui/recipes";

import { useI18n } from "../../../components/i18n/index.tsx";
import { mmss, useStepTimer } from "../../../components/stepTimer.ts";

export default function CookScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { t } = useI18n();
  const recipe = useRecipe(id);

  const [at, setAt] = useState({ id, index: 0 });
  const index = at.id === id ? at.index : 0;
  const steps = recipe.data?.steps ?? [];
  const step = steps[index];
  const seconds = step?.durationSeconds ?? 0;
  const timer = useStepTimer(seconds, `${id}-${index}-${seconds}`);
  const last = index >= steps.length - 1;

  if (recipe.isPending) {
    return (
      <Screen>
        <Loading label={t("recipeDetail.fetching")} />
      </Screen>
    );
  }
  if (recipe.isError) {
    const shown = toDisplayError(recipe.error, t("common.loadFailed"));
    return (
      <Screen>
        <ErrorState
          testID="cook-error"
          title={t("recipeDetail.gotAway")}
          body={shown.message}
          reference={shown.reference ? t("common.errorReference", { ref: shown.reference }) : undefined}
          retryLabel={t("common.tryAgain")}
          onRetry={() => void recipe.refetch()}
        />
      </Screen>
    );
  }

  return (
    <CookMode
      progress={steps.length > 0 ? t("cook.stepOf", { index: index + 1, total: steps.length }) : t("cook.cook")}
      total={steps.length}
      index={index}
      instruction={step?.instruction ?? t("cook.noStepsYet")}
      timer={
        step && seconds > 0 ? (
          <StepTimer
            time={timer.done ? t("cook.timesUp") : mmss(timer.remaining)}
            hint={timer.done ? undefined : timer.running ? t("cook.tapToPause") : t("cook.tapToStart")}
            done={timer.done}
            label={timer.running ? t("cook.pauseTimer") : timer.done ? t("cook.resetTimer") : t("cook.startTimer")}
            onPress={timer.toggle}
          />
        ) : undefined
      }
      strings={{
        close: t("cook.leaveCookMode"),
        previous: t("cook.previousStep"),
        next: last ? t("cook.done") : t("cook.nextStep"),
        nextLabel: last ? t("cook.finishCooking") : t("cook.nextStep"),
      }}
      onClose={() => router.back()}
      onPrevious={() => setAt({ id, index: Math.max(0, index - 1) })}
      onNext={() => {
        if (last) router.back();
        else setAt({ id, index: index + 1 });
      }}
    />
  );
}
