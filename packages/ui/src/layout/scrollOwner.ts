import { createContext, useContext } from "react";

export const ScrollOwner = createContext<string | null>(null);

export const NESTED_LIST =
  "List owns scrolling: render it outside ScrollArea or another List, and pass the content around it as header or footer.";

export function useNoScrollOwner(): void {
  if (useContext(ScrollOwner) !== null) throw new Error(NESTED_LIST);
}
