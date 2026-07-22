import { createContext, useContext, useMemo, type ReactNode } from "react";

import { DEFAULT_LABELS } from "./labelDefaults.ts";

export type UiTranslate = (key: string, vars?: Record<string, string | number>) => string;

function fill(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.hasOwn(vars, name) ? String(vars[name]) : whole,
  );
}

export const defaultUiTranslate: UiTranslate = (key, vars) => {
  if (!Object.hasOwn(DEFAULT_LABELS, key)) return key;
  const leaf = DEFAULT_LABELS[key]!;
  if (typeof leaf === "string") return fill(leaf, vars);
  return fill(vars?.count === 1 ? leaf.one : leaf.other, vars);
};

const UiLabelsContext = createContext<UiTranslate>(defaultUiTranslate);

export interface UiLabelsProviderProps {
  translate: UiTranslate;
  children: ReactNode;
}

export function UiLabelsProvider({ translate, children }: UiLabelsProviderProps) {
  const value = useMemo(() => translate, [translate]);
  return <UiLabelsContext.Provider value={value}>{children}</UiLabelsContext.Provider>;
}

export function useUiTranslate(): UiTranslate {
  return useContext(UiLabelsContext);
}
