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
const DAY_MS = 86_400_000;

/** Resolve a wall time in an IANA zone while preserving explicit offsets. */
export function asInstant(localTime: string, zone: string): number {
  if (/(?:Z|[+-]\d{2}:\d{2})$/i.test(localTime)) return Date.parse(localTime);
  const wallTime = Date.parse(`${localTime}Z`);
  if (!Number.isFinite(wallTime)) return NaN;
  const format = new Intl.DateTimeFormat('en', { timeZone: zone, timeZoneName: 'longOffset' });
  const offset = (at: number) => {
    const name = format.formatToParts(at).find((part) => part.type === 'timeZoneName')?.value;
    const match = /GMT([+-])(\d{2}):(\d{2})/.exec(name ?? '');
    return match ? (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3])) * 60_000 : 0;
  };
  const before = wallTime - offset(wallTime - DAY_MS);
  const after = wallTime - offset(wallTime + DAY_MS);
  // Choose the first occurrence in a repeated hour; move forward through a gap.
  const exact = [before, after].filter((at) => at + offset(at) === wallTime);
  return exact.length ? Math.min(...exact) : Math.max(before, after);
}

export function localDayRange(now: Date, timeZone: string): { start: number; end: number } {
  const today = localDateKey(now, timeZone);
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
  return { start: asInstant(`${today}T00:00:00`, timeZone), end: asInstant(`${tomorrow}T00:00:00`, timeZone) };
}
