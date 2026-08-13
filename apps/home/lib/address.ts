export const DEFAULT_ADDRESSES = ["BE:69:07:07:9F:08", "24:09:14:09:3F:04"] as const;

export function normalizeAddress(value: string): string {
  const parts = value.trim().split(":");
  if (parts.length !== 6 || parts.some((part) => !/^[0-9a-fA-F]{1,2}$/.test(part))) {
    throw new Error("Enter six hexadecimal address parts separated by colons.");
  }
  return parts.map((part) => part.padStart(2, "0").toUpperCase()).join(":");
}
