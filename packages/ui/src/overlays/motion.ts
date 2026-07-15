import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

let known = false;

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(known);
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        known = value;
        if (live) setReduced(value);
      })
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", (value: boolean) => {
      known = value;
      setReduced(value);
    });
    return () => {
      live = false;
      subscription?.remove?.();
    };
  }, []);
  return reduced;
}
