import type { LedProfile } from "./profile.ts";

export type LedCommand =
  | { kind: "on" }
  | { kind: "off" }
  | { kind: "set"; color: string }
  | { kind: "brightness"; value: number };

function parseColor(value: string): [number, number, number] {
  const color = value.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(color)) {
    throw new Error("Enter a color as six hexadecimal digits, such as FF0080.");
  }
  return [
    Number.parseInt(color.slice(0, 2), 16),
    Number.parseInt(color.slice(2, 4), 16),
    Number.parseInt(color.slice(4, 6), 16),
  ];
}

export function commandFrame(profile: LedProfile, command: LedCommand): number[] {
  if (profile === "HiLighting") {
    switch (command.kind) {
      case "on":
        return [0x55, 0x01, 0x02, 0x01];
      case "off":
        return [0x55, 0x01, 0x02, 0x00];
      case "set":
        return [0x55, 0x07, 0x01, ...parseColor(command.color)];
      case "brightness":
        if (!Number.isInteger(command.value) || command.value < 0 || command.value > 100) {
          throw new Error("Brightness must be a whole number from 0 to 100.");
        }
        return [0x55, 0x03, 0x01, 0xff, Math.trunc(command.value * 153 / 1000)];
    }
  }
  switch (command.kind) {
    case "on":
      return [0x7e, 0x04, 0x04, 0x01, 0xff, 0xff, 0xff, 0x00, 0xef];
    case "off":
      return [0x7e, 0x04, 0x04, 0x00, 0x00, 0x00, 0xff, 0x00, 0xef];
    case "set":
      return [0x7e, 0x07, 0x05, 0x03, ...parseColor(command.color), 0x10, 0xef];
    case "brightness":
      if (!Number.isInteger(command.value) || command.value < 0 || command.value > 100) {
        throw new Error("Brightness must be a whole number from 0 to 100.");
      }
      return [0x7e, 0x04, 0x01, command.value, 0xff, 0xff, 0xff, 0x00, 0xef];
  }
}
