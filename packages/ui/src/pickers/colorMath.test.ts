import { describe, expect, it } from "vitest";

import { hexToHsv, hsvToHex, normalizeHex } from "./colorMath.ts";

describe("colour maths", () => {
  it("round trips colours through HSV", () => {
    for (const hex of ["#FFFFFF", "#FF0000", "#8A2BE2", "#80D8FF", "#0000FF", "#000000", "#7B2FC0"]) {
      const hsv = hexToHsv(hex);
      expect(hsvToHex(hsv.hue, hsv.saturation, hsv.value)).toBe(hex);
    }
  });

  it("normalizes hex and rejects anything else", () => {
    expect(normalizeHex(" 7b2fc0 ")).toBe("#7B2FC0");
    expect(normalizeHex("blue")).toBeNull();
    expect(() => hexToHsv("blue")).toThrow();
  });

  it("wraps hue and clamps saturation and value", () => {
    expect(hsvToHex(360, 1, 1)).toBe("#FF0000");
    expect(hsvToHex(-120, 2, 2)).toBe("#0000FF");
  });
});
