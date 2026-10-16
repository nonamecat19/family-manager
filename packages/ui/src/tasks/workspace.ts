import { listFits, shellLayout, type ShellLayout } from "../shell/layout.ts";

export function tasksSideBySide(width: number, layout: ShellLayout = shellLayout(width)): boolean {
  return listFits(width, layout);
}
