export interface RawAppExtra {
  apiBaseUrl?: string;
  serviceUrls?: Record<string, string>;
  telegramBot?: string;
  googleWebClientId?: string;
  apiEnv?: string;
}

export interface AppExtra {
  apiBaseUrl: string;
  serviceUrls: Record<string, string> | undefined;
  telegramBot: string | undefined;
  googleWebClientId: string | undefined;
  apiEnv: string | undefined;
}

export function appExtra(extra: unknown, defaultBaseUrl: string): AppExtra {
  const raw = extra as RawAppExtra | null | undefined;
  return {
    apiBaseUrl: raw?.apiBaseUrl ?? defaultBaseUrl,
    serviceUrls: raw?.serviceUrls,
    telegramBot: raw?.telegramBot,
    googleWebClientId: raw?.googleWebClientId,
    apiEnv: raw?.apiEnv,
  };
}

export function authUrlOf(extra: Pick<AppExtra, "apiBaseUrl" | "serviceUrls">): string {
  return extra.serviceUrls?.auth ?? extra.apiBaseUrl;
}
