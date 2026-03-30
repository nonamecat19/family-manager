import { expect, test } from "vitest";

import { organicDarkTheme, organicTheme } from "@fm/theme";

import { defaultUiTranslate } from "../labels.tsx";
import { angleIndex, hoverOnly, joinParts, markShape, MARK_SHAPES, percentText, pointerIn, seriesColor, shareOf, spanIndex } from "./series.ts";

test("series colours come from the theme, wrap around and yield to a colour the data owns", () => {
  expect(seriesColor(organicTheme, 0)).toBe(organicTheme.series[0]);
  expect(seriesColor(organicDarkTheme, 0)).toBe(organicDarkTheme.series[0]);
  expect(seriesColor(organicTheme, organicTheme.series.length + 2)).toBe(organicTheme.series[2]);
  expect(seriesColor(organicTheme, -1)).toBe(organicTheme.series[organicTheme.series.length - 1]);
  expect(seriesColor(organicTheme, 3, "#123456")).toBe("#123456");
  expect(seriesColor(organicTheme, 3, " ")).toBe(organicTheme.series[3]);
});

test("every series has its own mark shape, so colour is never the only difference", () => {
  expect(new Set(MARK_SHAPES).size).toBe(organicTheme.series.length);
  expect(markShape(0)).not.toBe(markShape(1));
  expect(markShape(MARK_SHAPES.length)).toBe(markShape(0));
});

test("shares and percent text", () => {
  expect(shareOf(25, 100)).toBe(0.25);
  expect(shareOf(-5, 100)).toBe(0);
  expect(shareOf(5, 0)).toBe(0);
  expect(percentText(defaultUiTranslate, 0.276)).toBe("28%");
  expect(joinParts(["Food", "", "39%"])).toBe("Food, 39%");
});

test("a point on the ring picks the segment under it, clockwise from twelve o'clock", () => {
  const shares = [0.5, 0.25, 0.25];
  expect(angleIndex(130, 20, 200, 70, shares)).toBe(0);
  expect(angleIndex(190, 100, 200, 70, shares)).toBe(0);
  expect(angleIndex(100, 190, 200, 70, shares)).toBe(1);
  expect(angleIndex(10, 100, 200, 70, shares)).toBe(2);
  expect(angleIndex(100, 100, 200, 70, shares)).toBeNull();
  expect(angleIndex(0, 0, 200, 70, shares)).toBeNull();
});

test("a point along a bar picks the part under it and skips empty parts", () => {
  expect(spanIndex(10, 100, [0.5, 0, 0.5])).toBe(0);
  expect(spanIndex(50, 100, [0.5, 0, 0.5])).toBe(0);
  expect(spanIndex(51, 100, [0.5, 0, 0.5])).toBe(2);
  expect(spanIndex(120, 100, [0.5, 0.5])).toBeNull();
  expect(spanIndex(10, 0, [1])).toBeNull();
  expect(spanIndex(51, 102, [0.5, 0.5], 2)).toBe(0);
  expect(spanIndex(53, 102, [0.5, 0.5], 2)).toBe(1);
});

test("pointer position comes from the host box on the web and from the location on native", () => {
  const host = { getBoundingClientRect: () => ({ left: 10, top: 20, width: 300 }) };
  expect(pointerIn({ nativeEvent: { clientX: 40, clientY: 25 } }, host)).toEqual({ x: 30, y: 5, width: 300 });
  expect(pointerIn({ nativeEvent: { locationX: 4, locationY: 6 } }, null)).toEqual({ x: 4, y: 6 });
  expect(pointerIn({ nativeEvent: {} }, null)).toBeNull();
});

test("only a mouse hover moves the tooltip; a finger has to press", () => {
  expect(hoverOnly({ nativeEvent: { pointerType: "mouse" } })).toBe(true);
  expect(hoverOnly({ nativeEvent: {} })).toBe(true);
  expect(hoverOnly({ nativeEvent: { pointerType: "touch" } })).toBe(false);
});
