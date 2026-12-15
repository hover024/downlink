/** Date helpers that respect an explicit IANA time zone. */

/** `YYYY-MM-DD` of `date` as seen in `timeZone`. */
export function localDateKey(date: Date, timeZone: string): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

/** Whole calendar days from `from` to the `YYYY-MM-DD` date `target`, in `timeZone`. */
export function daysUntil(target: string, from: Date, timeZone: string): number {
  const today = Date.parse(`${localDateKey(from, timeZone)}T00:00:00Z`);
  const t = Date.parse(`${target}T00:00:00Z`);
  return Math.round((t - today) / 86_400_000);
}

/** Day of month (1–31) of `date` in `timeZone`. */
export function localDayOfMonth(date: Date, timeZone: string): number {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone, day: 'numeric' }).format(date));
}
