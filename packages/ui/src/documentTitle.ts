export type TitleRoute<K extends string = string> = readonly [pattern: RegExp, key: K];

export function titleKeyFor<K extends string>(pathname: string, routes: readonly TitleRoute<K>[]): K | null {
  const path = (pathname.split(/[?#]/)[0] ?? "").replace(/\/+$/, "") || "/";
  return routes.find(([pattern]) => pattern.test(path))?.[1] ?? null;
}

export function pageTitle(screen: string | null, app: string): string {
  return screen && screen !== app ? `${screen} · ${app}` : app;
}
