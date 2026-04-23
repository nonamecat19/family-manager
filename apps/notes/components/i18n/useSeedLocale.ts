import { useUserSettings } from "@fm/api";
import { useEffect, useState } from "react";

import { deviceLocale, headlessI18n } from "./index.ts";
import { seedLocale } from "./seedLocale.ts";

export function useSeedLocale(): string | null {
  const settings = useUserSettings();
  const [localLocale, setLocalLocale] = useState<string>();
  useEffect(() => {
    let live = true;
    headlessI18n()
      .then((headless) => live && setLocalLocale(headless.locale))
      .catch(() => live && setLocalLocale(deviceLocale()));
    return () => {
      live = false;
    };
  }, []);
  const account = settings.data?.settings;
  return seedLocale({
    accountLocale: account?.locale,
    accountChosen: Boolean(account?.updatedAt),
    accountSettled: !settings.isPending,
    localLocale,
  });
}
