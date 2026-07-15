export function isApplePlatform(platform: string): boolean {
  return /mac|iphone|ipad|ipod/i.test(platform);
}

function currentPlatform(): string {
  if (typeof navigator === "undefined") return "";
  const data = (navigator as { userAgentData?: { platform?: string } }).userAgentData;
  return data?.platform || navigator.platform || "";
}

export function shortcutLabel(key: string, apple = isApplePlatform(currentPlatform())): string {
  return apple ? `⌘${key.toUpperCase()}` : `Ctrl+${key.toUpperCase()}`;
}
