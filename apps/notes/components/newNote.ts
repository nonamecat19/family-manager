export function newNoteTitle(requested: string, fallback: string): string {
  return requested.trim() || fallback;
}

export function splitTitle(typed: string, limit: number): { title: string; rest: string } {
  const title = typed.trim();
  const letters = Array.from(title);
  return letters.length <= limit ? { title, rest: "" } : { title: letters.slice(0, limit).join(""), rest: title };
}
