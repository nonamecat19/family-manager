type FormatNumber = (value: number, options?: Intl.NumberFormatOptions) => string;

export function scaleAmount(amount: string, factor: number, formatNumber: FormatNumber): string {
  if (factor === 1) return amount;
  const match = /^\s*(\d+(?:[.,]\d+)?)\s*(.*)$/.exec(amount);
  if (!match) return amount;
  const value = parseFloat(match[1]!.replace(",", ".")) * factor;
  const rest = match[2] ?? "";
  const scaled = formatNumber(value, { maximumFractionDigits: 2, useGrouping: false });
  return `${scaled}${rest === "" ? "" : ` ${rest}`}`;
}

export function localizeAmount(amount: string, formatNumber: FormatNumber): string {
  return amount.replace(/^\d+(\.\d+)?(?=\s|$)/, (value) =>
    formatNumber(Number(value), { maximumFractionDigits: 2, useGrouping: false }),
  );
}
