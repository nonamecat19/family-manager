export function pickerTime(wire: string): string {
  const match = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(wire);
  return match ? `${match[1]}:${match[2]}` : "";
}

export function wireTime(picked: string, original: string): string {
  if (picked === "") return "";
  if (picked === pickerTime(original)) return original;
  return `${picked}:00`;
}

export function assigneeInitials(members: readonly { userId: string; displayName: string }[]): (userId: string) => string {
  const names = new Map(members.map((member) => [member.userId, member.displayName]));
  return (userId) => (names.get(userId) ?? "").trim().slice(0, 2).toUpperCase();
}

export function daysUntilBirthday(day: number, month: number, now: Date = new Date()): number {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const next = new Date(today.getFullYear(), month - 1, day);
  if (next < today) next.setFullYear(today.getFullYear() + 1);
  return Math.ceil((next.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export function isBirthdayToday(day: number, month: number, now: Date = new Date()): boolean {
  return now.getDate() === day && now.getMonth() + 1 === month;
}

export type DueWord = "overdue" | "today" | "tomorrow";

export function dueWord(dueOn: string, overdue: boolean, now: Date = new Date()): { word: DueWord } | { date: Date; thisYear: boolean } {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const due = new Date(dueOn + "T00:00:00");
  const days = Math.floor((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (days < 0 || (days === 0 && overdue)) return { word: "overdue" };
  if (days === 0) return { word: "today" };
  if (days === 1) return { word: "tomorrow" };
  return { date: due, thisYear: due.getFullYear() === today.getFullYear() };
}
