export function newNoteTitle(requested: string, fallback: string): string {
  return requested.trim() || fallback;
}
