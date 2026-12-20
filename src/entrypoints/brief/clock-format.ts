function resolveLocale(language?: string): string {
  try {
    return Intl.DateTimeFormat.supportedLocalesOf(language ? [language] : [])[0] ?? 'en';
  } catch {
    return 'en';
  }
}

export function briefClockFormat(language: string | undefined, timeZone: string) {
  const locale = resolveLocale(language);
  const date = new Intl.DateTimeFormat(locale, { weekday: 'long', month: 'long', day: 'numeric', timeZone });
  const hourCycle = ['ru', 'pl', 'uk', 'de', 'es', 'fr'].includes(locale.split('-')[0] ?? '') ? 'h23' : undefined;
  const hourMinute = { hour: '2-digit', minute: '2-digit', hourCycle } as const;
  const time = new Intl.DateTimeFormat(locale, { ...hourMinute, timeZone });
  const wallTime = new Intl.DateTimeFormat(locale, { ...hourMinute, timeZone: 'UTC' });

  return {
    locale,
    date: date.format,
    time: time.format,
    wallTime: (value: string) => {
      const hour = new Date(`2000-01-01T${value}:00Z`);
      return Number.isFinite(hour.getTime()) ? wallTime.format(hour) : value;
    },
  };
}

export type BriefClockFormat = ReturnType<typeof briefClockFormat>;
