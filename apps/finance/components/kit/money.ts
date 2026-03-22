import { minorUnits, toInput, type Money } from "@fm/api";
import { createFormatters, interpolate, type Locale } from "@fm/i18n";

import { en } from "../i18n/translations/en.ts";
import { uk } from "../i18n/translations/uk.ts";
import { kitLocale } from "./locale.ts";


const SYMBOLS: Record<string, string> = {
  UAH: "₴",
  USD: "$",
  EUR: "€",
  GBP: "£",
  PLN: "zł",
};

export function currencySymbol(code: string): string {
  return SYMBOLS[code.toUpperCase()] ?? `${code.toUpperCase()} `;
}

export const MINUS = "−";

export interface MoneyFormatOptions {
  sign?: "auto" | "always" | "never";
  hideSymbol?: boolean;
  decimals?: boolean;
  locale?: Locale;
}

const NBSP = " ";
const COMPACT = { en, uk };
const NUMBERS = { en: createFormatters("en", "UTC"), uk: createFormatters("uk", "UTC") };

function digits(value: number, places: number, locale: Locale): string {
  return NUMBERS[locale].number(value, {
    minimumFractionDigits: places,
    maximumFractionDigits: places,
  });
}

function compose(body: string, amountMinor: number, currencyCode: string, opts: MoneyFormatOptions): string {
  const sign = opts.sign === "never" ? "" : amountMinor < 0 ? MINUS : opts.sign === "always" ? "+" : "";
  if (opts.hideSymbol) return `${sign}${body}`;
  const symbol = currencySymbol(currencyCode);
  return (opts.locale ?? kitLocale()) === "uk"
    ? `${sign}${body}${NBSP}${symbol.trim()}`
    : `${sign}${symbol}${body}`;
}

export function formatMinor(
  amountMinor: number,
  currencyCode: string,
  opts: MoneyFormatOptions = {},
): string {
  const places = minorUnits(currencyCode);
  const scale = 10 ** places;
  const magnitude = Math.abs(Math.trunc(amountMinor));
  const whole = Math.trunc(magnitude / scale);
  const fraction = magnitude % scale;

  const showFraction = opts.decimals ?? (places > 0 && fraction !== 0);
  const body = digits(
    showFraction ? magnitude / scale : whole,
    showFraction ? places : 0,
    opts.locale ?? kitLocale(),
  );

  return compose(body, amountMinor, currencyCode, opts);
}

export function formatMoney(m: Money, opts: MoneyFormatOptions = {}): string {
  return formatMinor(m.amountMinor, m.currencyCode, opts);
}

export function formatCompact(m: Money, opts: MoneyFormatOptions = {}): string {
  const places = minorUnits(m.currencyCode);
  const units = Math.abs(m.amountMinor) / 10 ** places;
  const locale = opts.locale ?? kitLocale();

  const step = (value: number, key: "money.compact.thousand" | "money.compact.million"): string => {
    const shown = value < 10 ? Math.round(value * 10) / 10 : Math.round(value);
    const body = interpolate(COMPACT[locale][key], {
      value: NUMBERS[locale].number(shown, { maximumFractionDigits: 1, useGrouping: false }),
    });
    return compose(body, m.amountMinor, m.currencyCode, opts);
  };
  if (units >= 1_000_000) return step(units / 1_000_000, "money.compact.million");
  if (units >= 1_000) return step(units / 1_000, "money.compact.thousand");
  return formatMoney(m, opts);
}

export function amountInput(m: Money): string {
  return kitLocale() === "uk" ? toInput(m).replace(".", ",") : toInput(m);
}

export function formatPercent(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

export function zeroLike(m: Money | undefined, currencyCode = "UAH"): Money {
  return { amountMinor: 0, currencyCode: m?.currencyCode ?? currencyCode };
}
