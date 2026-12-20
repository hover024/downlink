import { modelDestination } from './host-permissions';
import { DEFAULT_GARMIN_LOOKBACK, normalizeGarminLookback } from './garmin-lookback';
import { MAIL_LOOKBACK_HOURS } from './mail-window';
import type { Account, ProviderConfig, SourceInstance } from './types';

export type ProviderSettings = ProviderConfig;

export const SETTINGS_VERSION = 2;

export interface Settings {
  version: typeof SETTINGS_VERSION;
  revision: number;
  /** Local time the brief is generated each day, `HH:MM`. */
  briefTime: string;
  openBriefOnSchedule: boolean;
  dailyBackground: boolean;
  garminLookbackDays: number;
  /** Language of the brief, BCP 47 (`ru`, `en`, `pl`...). */
  language: string;
  /** Free text the model gets as extra guidance: role, priorities, tone. */
  persona: string;
  provider: ProviderSettings;
  briefMaxTokens: number;
  modelConsent: boolean;
  /** Destination confirmed when the model key or sharing selection was entered. */
  modelBinding?: string;
  sources: SourceInstance[];
  accounts: Account[];
  oauth: { microsoftClientId?: string; googleClientId?: string };
}

export const DEFAULT_MODEL = 'claude-sonnet-5-5';
export const DEFAULT_BRIEF_MAX_TOKENS = 8_000;
export const MIN_BRIEF_MAX_TOKENS = 1_000;
export const MAX_BRIEF_MAX_TOKENS = 16_000;
export const SETTINGS_CONFLICT = 'Settings changed in another tab. Reload saved settings and try again.';

export function isBriefMaxTokens(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value)
    && value >= MIN_BRIEF_MAX_TOKENS && value <= MAX_BRIEF_MAX_TOKENS;
}

export function defaultSettings(): Settings {
  return {
    version: SETTINGS_VERSION,
    revision: 0,
    briefTime: '07:30',
    openBriefOnSchedule: true,
    dailyBackground: false,
    garminLookbackDays: DEFAULT_GARMIN_LOOKBACK,
    language: 'en',
    persona: '',
    provider: { id: 'anthropic', apiKey: '', model: DEFAULT_MODEL },
    briefMaxTokens: DEFAULT_BRIEF_MAX_TOKENS,
    modelConsent: false,
    sources: [],
    accounts: [],
    oauth: {},
  };
}

/** Merge stored settings over defaults so new fields get sane values after updates. */
export function normalizeSettings(raw: unknown): Settings {
  const base = defaultSettings();
  if (!raw || typeof raw !== 'object') return base;
  const stored = raw as StoredSettings;
  const s = migrateSettings(stored, stored.version ?? 1);
  const provider = restoreBoundDestination({ ...base.provider, ...s.provider }, s.modelBinding);
  return {
    version: SETTINGS_VERSION,
    revision: typeof s.revision === 'number' && Number.isSafeInteger(s.revision) && s.revision >= 0 ? s.revision : 0,
    briefTime: s.briefTime ?? base.briefTime,
    openBriefOnSchedule: typeof s.openBriefOnSchedule === 'boolean' ? s.openBriefOnSchedule : base.openBriefOnSchedule,
    dailyBackground: s.dailyBackground === true,
    garminLookbackDays: normalizeGarminLookback(s.garminLookbackDays),
    language: s.language ?? base.language,
    persona: s.persona ?? base.persona,
    provider,
    briefMaxTokens: isBriefMaxTokens(s.briefMaxTokens) ? s.briefMaxTokens : base.briefMaxTokens,
    modelConsent: s.modelConsent === true,
    modelBinding: typeof s.modelBinding === 'string' ? s.modelBinding : undefined,
    sources: Array.isArray(s.sources) ? s.sources : [],
    accounts: Array.isArray(s.accounts) ? s.accounts : [],
    oauth: {
      microsoftClientId: s.oauth?.microsoftClientId,
      googleClientId: s.oauth?.googleClientId,
    },
  };
}

type StoredSettings = Omit<Partial<Settings>, 'version'> & { version?: number };

function migrateSettings(raw: StoredSettings, fromVersion: number): StoredSettings {
  if (fromVersion < 2) {
    return { ...raw, version: 2, sources: Array.isArray(raw.sources) ? raw.sources.map(normalizeMailSettings) : [] };
  }
  return raw;
}

function restoreBoundDestination(provider: ProviderSettings, binding?: string): ProviderSettings {
  if (provider.baseUrl?.trim() || !binding || binding === modelDestination(provider)) return provider;
  try {
    const [id, baseUrl] = JSON.parse(binding) as [unknown, unknown];
    if (id === provider.id && typeof baseUrl === 'string') {
      const restored = { ...provider, baseUrl };
      if (modelDestination(restored) === binding) return restored;
    }
  } catch {
    // Keep saved credentials, but generation will require a matching destination.
  }
  return provider;
}

function normalizeMailSettings(source: SourceInstance): SourceInstance {
  const config = source?.config;
  if (source?.sourceId === 'gmail' && config?.mode === 'today') {
    return { ...source, config: { ...config, mode: 'all' } };
  }
  if (source?.sourceId === 'm365-mail' && config && config.mode === undefined) {
    const onlyLastHours = config.onlyLastHours === 24 ? MAIL_LOOKBACK_HOURS : config.onlyLastHours;
    return { ...source, config: { ...config, mode: 'unread', onlyLastHours } };
  }
  return source;
}

export function updateModelDestination(settings: Settings, provider: ProviderSettings): Settings {
  if (modelDestination(settings.provider) === modelDestination(provider)) return { ...settings, provider };
  return { ...settings, provider: { ...provider, apiKey: '' }, modelConsent: false, modelBinding: undefined };
}

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function parseBriefTime(value: string): { hours: number; minutes: number } {
  const m = TIME_RE.exec(value);
  if (!m) return { hours: 7, minutes: 30 };
  return { hours: Number(m[1]), minutes: Number(m[2]) };
}

/** Next occurrence of `HH:MM` local time strictly after `now`. */
export function nextBriefAt(briefTime: string, now: Date): Date {
  const { hours, minutes } = parseBriefTime(briefTime);
  const next = new Date(now);
  next.setHours(hours, minutes, 0, 0);
  if (next.getTime() <= now.getTime()) {
    next.setDate(next.getDate() + 1);
    next.setHours(hours, minutes, 0, 0);
  }
  return next;
}

/** Most recent scheduled time at or before `now`. */
export function lastScheduledAt(briefTime: string, now: Date): Date {
  const { hours, minutes } = parseBriefTime(briefTime);
  const last = new Date(now);
  last.setHours(hours, minutes, 0, 0);
  if (last.getTime() > now.getTime()) {
    last.setDate(last.getDate() - 1);
    last.setHours(hours, minutes, 0, 0);
  }
  return last;
}

/**
 * True when the cached brief predates the latest scheduled run, e.g. the
 * laptop was asleep at 07:30. The background script then catches up.
 */
export function isBriefStale(generatedAt: string | undefined, briefTime: string, now: Date): boolean {
  if (!generatedAt) return true;
  const t = Date.parse(generatedAt);
  if (Number.isNaN(t)) return true;
  return t < lastScheduledAt(briefTime, now).getTime();
}
