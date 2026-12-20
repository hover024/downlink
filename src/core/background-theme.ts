import { localDateKey } from './dates';
import type { BriefResult } from './types';

export const BACKGROUND_THEMES = ['mist', 'snow', 'coast', 'mountains', 'countryside', 'city', 'night'] as const;
export type BackgroundTheme = typeof BACKGROUND_THEMES[number];

export function readPhotoTheme(value: unknown): BackgroundTheme | undefined {
  return BACKGROUND_THEMES.find((theme) => theme === value);
}

export function backgroundTheme(brief: BriefResult | null, day: string, zone: string): BackgroundTheme | undefined {
  if (!brief?.document || !('photoTheme' in brief) || !Number.isFinite(Date.parse(brief.generatedAt))
    || localDateKey(new Date(brief.generatedAt), zone) !== day) return;
  return readPhotoTheme(brief.photoTheme);
}
