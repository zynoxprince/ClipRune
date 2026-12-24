/** What the days of a week and the months are called in a language. */
export function datesIn(language: string): string[] {
  const days = new Intl.DateTimeFormat(language, { weekday: "long" });
  const months = new Intl.DateTimeFormat(language, { month: "long" });
  return Array.from({ length: 12 }, (_, at) => [
    days.format(new Date(2026, 0, at + 1)),
    months.format(new Date(2026, at, 1)),
  ]).flat();
}
