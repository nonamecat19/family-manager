import { Direction } from "@fm/sdk/capture/v1/capture_pb";
import { MoneySchema } from "@fm/sdk/capture/v1/capture_pb";
import { create } from "@bufbuild/protobuf";
import type { CapturedNotification, Money } from "@fm/sdk/capture/v1/capture_pb";

function createMoney(amountMinor: bigint, currencyCode: string): Money {
  return create(MoneySchema, { amountMinor, currencyCode });
}

export interface ParsedNotification {
  amount?: Money;
  direction?: Direction;
  merchant?: string;
  cardHint?: string;
  balance?: Money;
  occurredAt?: Date;
  currency?: string;
}

export type BankParser = (notification: CapturedNotification) => ParsedNotification | null;

const BANK_PARSERS: Array<{ packageName: string; parser: BankParser; verified: boolean }> = [
  {
    packageName: "com.ftband.mono",
    verified: true,
    parser: parseMonobank,
  },
  {
    packageName: "ua.privatbank.ap24",
    verified: true,
    parser: parsePrivat24,
  },
  {
    packageName: "ua.com.pumb.mobile",
    verified: false,
    parser: parsePUMB,
  },
  {
    packageName: "ua.alfabank.mobile.android",
    verified: false,
    parser: parseSense,
  },
  {
    packageName: "ru.alfabank.mobile.ua.android",
    verified: false,
    parser: parseSense,
  },
  {
    packageName: "com.abank.mobile",
    verified: false,
    parser: parseABank,
  },
  {
    packageName: "com.raiffeisenbank.mobile",
    verified: false,
    parser: parseRaiffeisen,
  },
];

export function getBankParser(packageName: string): { parser: BankParser; verified: boolean } | null {
  const entry = BANK_PARSERS.find((b) => b.packageName === packageName);
  return entry ? { parser: entry.parser, verified: entry.verified } : null;
}

export function getVerifiedParsers(): Array<{ packageName: string; parser: BankParser }> {
  return BANK_PARSERS.filter((b) => b.verified).map((b) => ({ packageName: b.packageName, parser: b.parser }));
}

function parseMonobank(notification: CapturedNotification): ParsedNotification | null {
  const text = notification.text ?? "";
  const title = notification.title ?? "";
  const combined = `${title} ${text}`.trim();

  const debitMatch = combined.match(
    /([\d\s,]+(?:\.\d{1,2})?)\s*(UAH|USD|EUR)\s+(?:списано|debited|покупка|перевод).*?(?:карта|card)?\s*(\d{4})?/i,
  );
  if (debitMatch) {
    const amountMinor = BigInt(Math.round(parseFloat(debitMatch[1]!.replace(/[,\s]/g, "")) * 100));
    return {
      amount: createMoney(amountMinor, debitMatch[2]!),
      direction: Direction.DEBIT,
      cardHint: debitMatch[3] ? `•••• ${debitMatch[3]}` : undefined,
      merchant: extractMerchant(combined),
      occurredAt: notification.postedAt ? new Date(Number(notification.postedAt.seconds) * 1000) : undefined,
    };
  }

  const creditMatch = combined.match(
    /([\d\s,]+(?:\.\d{1,2})?)\s*(UAH|USD|EUR)\s+(?:зараховано|credited|пополнение).*?(?:карта|card)?\s*(\d{4})?/i,
  );
  if (creditMatch) {
    const amountMinor = BigInt(Math.round(parseFloat(creditMatch[1]!.replace(/[,\s]/g, "")) * 100));
    return {
      amount: createMoney(amountMinor, creditMatch[2]!),
      direction: Direction.CREDIT,
      cardHint: creditMatch[3] ? `•••• ${creditMatch[3]}` : undefined,
      merchant: extractMerchant(combined),
      occurredAt: notification.postedAt ? new Date(Number(notification.postedAt.seconds) * 1000) : undefined,
    };
  }

  return null;
}

function parsePrivat24(notification: CapturedNotification): ParsedNotification | null {
  const text = notification.text ?? "";
  const title = notification.title ?? "";
  const combined = `${title} ${text}`.trim();

  const debitMatch = combined.match(
    /списано\s+([\d\s,]+(?:\.\d{1,2})?)\s*(UAH|USD|EUR).*?(?:карта|card)\s*(\d{4})?/i,
  );
  if (debitMatch) {
    const amountMinor = BigInt(Math.round(parseFloat(debitMatch[1]!.replace(/[,\s]/g, "")) * 100));
    return {
      amount: createMoney(amountMinor, debitMatch[2]!),
      direction: Direction.DEBIT,
      cardHint: debitMatch[3] ? `•••• ${debitMatch[3]}` : undefined,
      merchant: extractMerchant(combined),
      occurredAt: notification.postedAt ? new Date(Number(notification.postedAt.seconds) * 1000) : undefined,
    };
  }

  const creditMatch = combined.match(
    /зараховано\s+([\d\s,]+(?:\.\d{1,2})?)\s*(UAH|USD|EUR).*?(?:карта|card)\s*(\d{4})?/i,
  );
  if (creditMatch) {
    const amountMinor = BigInt(Math.round(parseFloat(creditMatch[1]!.replace(/[,\s]/g, "")) * 100));
    return {
      amount: createMoney(amountMinor, creditMatch[2]!),
      direction: Direction.CREDIT,
      cardHint: creditMatch[3] ? `•••• ${creditMatch[3]}` : undefined,
      merchant: extractMerchant(combined),
      occurredAt: notification.postedAt ? new Date(Number(notification.postedAt.seconds) * 1000) : undefined,
    };
  }

  return null;
}

function parsePUMB(notification: CapturedNotification): ParsedNotification | null {
  const text = notification.text ?? "";
  const title = notification.title ?? "";
  const combined = `${title} ${text}`.trim();

  const match = combined.match(
    /(?:списано|зараховано)\s+([\d\s,]+(?:\.\d{1,2})?)\s*(UAH|USD|EUR).*?(?:карта|card)\s*(\d{4})?/i,
  );
  if (match) {
    const direction = /списано/i.test(combined) ? Direction.DEBIT : Direction.CREDIT;
    const amountMinor = BigInt(Math.round(parseFloat(match[1]!.replace(/[,\s]/g, "")) * 100));
    return {
      amount: createMoney(amountMinor, match[2]!),
      direction,
      cardHint: match[3] ? `•••• ${match[3]}` : undefined,
      merchant: extractMerchant(combined),
      occurredAt: notification.postedAt ? new Date(Number(notification.postedAt.seconds) * 1000) : undefined,
    };
  }

  return null;
}

function parseSense(notification: CapturedNotification): ParsedNotification | null {
  const text = notification.text ?? "";
  const title = notification.title ?? "";
  const combined = `${title} ${text}`.trim();

  const match = combined.match(
    /([\d\s,]+(?:\.\d{1,2})?)\s*(UAH|USD|EUR)\s+(?:списано|зараховано|debited|credited).*?(?:карта|card)?\s*(\d{4})?/i,
  );
  if (match) {
    const direction = /списано|debited/i.test(combined) ? Direction.DEBIT : Direction.CREDIT;
    const amountMinor = BigInt(Math.round(parseFloat(match[1]!.replace(/[,\s]/g, "")) * 100));
    return {
      amount: createMoney(amountMinor, match[2]!),
      direction,
      cardHint: match[3] ? `•••• ${match[3]}` : undefined,
      merchant: extractMerchant(combined),
      occurredAt: notification.postedAt ? new Date(Number(notification.postedAt.seconds) * 1000) : undefined,
    };
  }

  return null;
}

function parseABank(notification: CapturedNotification): ParsedNotification | null {
  const text = notification.text ?? "";
  const title = notification.title ?? "";
  const combined = `${title} ${text}`.trim();

  const match = combined.match(
    /(?:списание|зачисление)\s+([\d\s,]+(?:\.\d{1,2})?)\s*(UAH|USD|EUR).*?(?:карта|card)\s*(\d{4})?/i,
  );
  if (match) {
    const direction = /списание/i.test(combined) ? Direction.DEBIT : Direction.CREDIT;
    const amountMinor = BigInt(Math.round(parseFloat(match[1]!.replace(/[,\s]/g, "")) * 100));
    return {
      amount: createMoney(amountMinor, match[2]!),
      direction,
      cardHint: match[3] ? `•••• ${match[3]}` : undefined,
      merchant: extractMerchant(combined),
      occurredAt: notification.postedAt ? new Date(Number(notification.postedAt.seconds) * 1000) : undefined,
    };
  }

  return null;
}

function parseRaiffeisen(notification: CapturedNotification): ParsedNotification | null {
  const text = notification.text ?? "";
  const title = notification.title ?? "";
  const combined = `${title} ${text}`.trim();

  const match = combined.match(
    /(?:списано|зараховано)\s+([\d\s,]+(?:\.\d{1,2})?)\s*(UAH|USD|EUR).*?(?:карта|card)\s*(\d{4})?/i,
  );
  if (match) {
    const direction = /списано/i.test(combined) ? Direction.DEBIT : Direction.CREDIT;
    const amountMinor = BigInt(Math.round(parseFloat(match[1]!.replace(/[,\s]/g, "")) * 100));
    return {
      amount: createMoney(amountMinor, match[2]!),
      direction,
      cardHint: match[3] ? `•••• ${match[3]}` : undefined,
      merchant: extractMerchant(combined),
      occurredAt: notification.postedAt ? new Date(Number(notification.postedAt.seconds) * 1000) : undefined,
    };
  }

  return null;
}

function extractMerchant(text: string): string | undefined {
  const patterns = [
    /(?:в|at|у)\s+([A-Za-zА-Яа-я0-9\s\-.]{2,30})(?:\s+(?:карта|card)|\s*$)/i,
    /(?:магазин|store|merchant)[:\s]+([A-Za-zА-Яа-я0-9\s\-.]{2,30})/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match && match[1]!.trim().length > 1) {
      return match[1]!.trim();
    }
  }
  return undefined;
}
