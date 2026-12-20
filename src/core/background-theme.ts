import { localDateKey } from './dates';
import type { BriefResult } from './types';

export type BackgroundTheme = 'rain' | 'agenda' | 'news' | 'clear';

export function backgroundTheme(brief: BriefResult | null, day: string, zone: string): BackgroundTheme | undefined {
  if (!brief || !Number.isFinite(Date.parse(brief.generatedAt))
    || localDateKey(new Date(brief.generatedAt), zone) !== day) return;

  const forecast = brief.items.find(({ kind, meta }) => kind === 'weather' && typeof meta?.rainChanceMaxPct === 'number');
  if (Number(forecast?.meta?.rainChanceMaxPct) >= 60 || Number(forecast?.meta?.precipitationMm) >= 2) return 'rain';

  const agenda = brief.items.filter(({ kind }) => kind === 'event' || kind === 'reminder').length;
  const news = brief.items.filter(({ kind }) => kind === 'article').length;
  if (agenda >= 3 && agenda >= news) return 'agenda';
  if (news > 0) return 'news';
  if (forecast) return 'clear';
}
