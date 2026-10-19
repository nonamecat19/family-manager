import { Platform } from "react-native";

export function dialogName(label: string): object {
  return Platform.OS === "web" ? { "aria-label": label } : {};
}
