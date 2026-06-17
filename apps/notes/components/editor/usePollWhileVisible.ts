import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { AppState } from "react-native";

export const NOTE_POLL_MS = 2000;

export function usePollWhileVisible(ms = NOTE_POLL_MS): number | undefined {
  const [onScreen, setOnScreen] = useState(false);
  const [active, setActive] = useState(AppState.currentState !== "background");

  useFocusEffect(
    useCallback(() => {
      setOnScreen(true);
      return () => setOnScreen(false);
    }, []),
  );

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => setActive(next === "active"));
    return () => subscription.remove();
  }, []);

  return onScreen && active ? ms : undefined;
}
