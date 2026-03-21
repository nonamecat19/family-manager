export function toISODate(d: Date): string {
  const year = d.getFullYear();
  const month = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function monday(date: Date): Date {
  const start = new Date(date);
  start.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return start;
}

export function weekRange(date: Date): { from: string; to: string } {
  const start = monday(date);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return { from: toISODate(start), to: toISODate(end) };
}

export interface WeekDay {
  iso: string;
  name: string;
  num: number;
  isToday: boolean;
}

export function buildWeek(date: Date, weekdayShort: (date: Date) => string): WeekDay[] {
  const start = monday(date);
  const todayISO = toISODate(new Date());
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const iso = toISODate(d);
    const name = weekdayShort(d);
    return { iso, name: name.charAt(0).toUpperCase() + name.slice(1), num: d.getDate(), isToday: iso === todayISO };
  });
}
