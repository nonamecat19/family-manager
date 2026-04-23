export const TAB_BAR = {
  height: 78,
  paddingTop: 8,
  paddingBottom: 12,
  borderTopWidth: 1,
  labelFontSize: 11,
  labelLineHeight: 14,
  labelMaxScale: 1.6,
} as const;

export interface TabBarMetrics {
  height: number;
  paddingBottom: number;
  labelScale: number;
  scaledLabel: boolean;
}

export function tabBarMetrics(fontScale: number, bottomInset: number): TabBarMetrics {
  const labelScale = Math.min(Math.max(fontScale, 1), TAB_BAR.labelMaxScale);
  const inset = Math.max(bottomInset, 0);
  const extraLabel = Math.ceil(TAB_BAR.labelLineHeight * (labelScale - 1));
  return {
    height: TAB_BAR.height + extraLabel + inset,
    paddingBottom: TAB_BAR.paddingBottom + inset,
    labelScale,
    scaledLabel: fontScale > 1,
  };
}
