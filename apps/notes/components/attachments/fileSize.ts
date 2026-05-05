export type SizeKey = "files.sizeBytes" | "files.sizeKilobytes" | "files.sizeMegabytes";

const KILOBYTE = 1024;
const MEGABYTE = 1024 * 1024;

export function fileSize(
  bytes: number,
  t: (key: SizeKey, values: { size: string }) => string,
  number: (value: number, options?: Intl.NumberFormatOptions) => string,
): string {
  const size = Math.max(0, bytes);
  if (size < KILOBYTE) return t("files.sizeBytes", { size: number(size) });
  if (size < MEGABYTE) {
    const kilobytes = size / KILOBYTE;
    return t("files.sizeKilobytes", { size: number(kilobytes, { maximumFractionDigits: kilobytes < 10 ? 1 : 0 }) });
  }
  return t("files.sizeMegabytes", { size: number(size / MEGABYTE, { maximumFractionDigits: 1 }) });
}
