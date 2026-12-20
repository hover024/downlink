import { describe, expect, it } from 'vitest';
import { defaultSettings, lastScheduledAt, nextBriefAt, normalizeSettings, updateModelDestination } from '../src/core/settings';
import { modelDestination, webHostPermission } from '../src/core/host-permissions';
import { normalizeBriefLayout } from '../src/entrypoints/brief/layout';

it('uses 8000 tokens for old settings and preserves valid limits', () => {
  expect(normalizeSettings({ language: 'ru' })).toMatchObject({ language: 'ru', briefMaxTokens: 8_000 });
  for (const briefMaxTokens of [1_000, 5_250, 16_000]) {
    expect(normalizeSettings({ briefMaxTokens }).briefMaxTokens).toBe(briefMaxTokens);
  }
  for (const briefMaxTokens of [999, 16_001, 2_500.5, '2000', NaN]) {
    expect(normalizeSettings({ briefMaxTokens }).briefMaxTokens).toBe(8_000);
  }
});

it('opens the brief on schedule by default and preserves an explicit opt-out', () => {
  expect(normalizeSettings({ briefTime: '08:30' })).toMatchObject({ briefTime: '08:30', openBriefOnSchedule: true });
  expect(normalizeSettings({ openBriefOnSchedule: false }).openBriefOnSchedule).toBe(false);
});

const newYork = process.env.TZ === 'America/New_York';
const transition = newYork ? {
  spring: '2026-03-07T07:30:00-05:00', springNext: '2026-03-08T11:30:00.000Z',
  fall: '2026-10-31T07:30:00-04:00', fallNext: '2026-11-01T12:30:00.000Z',
  gap: '2026-03-08T03:45:00-04:00', gapLast: '2026-03-08T07:30:00.000Z', gapNext: '2026-03-09T06:30:00.000Z',
} : {
  spring: '2026-03-28T07:30:00+01:00', springNext: '2026-03-29T05:30:00.000Z',
  fall: '2026-10-24T07:30:00+02:00', fallNext: '2026-10-25T06:30:00.000Z',
  gap: '2026-03-29T03:45:00+02:00', gapLast: '2026-03-29T01:30:00.000Z', gapNext: '2026-03-30T00:30:00.000Z',
};

describe('local brief schedule at daylight saving transitions', () => {
  it('keeps 07:30 across spring and autumn clock changes', () => {
    expect(nextBriefAt('07:30', new Date(transition.spring)).toISOString()).toBe(transition.springNext);
    expect(nextBriefAt('07:30', new Date(transition.fall)).toISOString()).toBe(transition.fallNext);
  });

  it('normalizes a nonexistent hour on that day only', () => {
    const now = new Date(transition.gap);
    expect(lastScheduledAt('02:30', now).toISOString()).toBe(transition.gapLast);
    expect(nextBriefAt('02:30', now).toISOString()).toBe(transition.gapNext);
  });
});

it('allows a port in the URL while requesting the common browser host pattern', () => {
  expect(webHostPermission('http://localhost:11434/v1')).toBe('http://localhost/*');
  expect(webHostPermission('https://models.example:8443/v1')).toBe('https://models.example/*');
  expect(() => webHostPermission('http://models.example/v1')).toThrow('Use HTTPS');
});

it('upgrades the default inbox lookback and keeps explicit mailbox choices', () => {
  const normalize = (sourceId: string, config: Record<string, string | number>) =>
    normalizeSettings({ sources: [{ sourceId, config }] }).sources[0]?.config;
  expect(normalize('gmail', { mode: 'today' })).toEqual({ mode: 'all' });
  expect(normalize('gmail', { mode: 'unread' })).toEqual({ mode: 'unread' });
  expect(normalize('m365-mail', { onlyLastHours: 24 })).toEqual({ mode: 'unread', onlyLastHours: 168 });
  expect(normalize('m365-mail', { onlyLastHours: 24, mode: 'all' })).toEqual({ mode: 'all', onlyLastHours: 24 });
  expect(normalize('m365-mail', { onlyLastHours: 72 })).toEqual({ mode: 'unread', onlyLastHours: 72 });
});

it('keeps the existing Cards layout as the fallback', () => {
  expect(['cards', 'journal', 'dashboard', 'older-value', undefined].map(normalizeBriefLayout))
    .toEqual(['cards', 'journal', 'dashboard', 'cards', 'cards']);
});

it('keeps credentials and consent bound to the same API destination', () => {
  const provider = { ...defaultSettings().provider, apiKey: 'fixture-key' };
  const bound = { ...defaultSettings(), provider, modelConsent: true, modelBinding: modelDestination(provider) };
  const equivalent = { ...provider, baseUrl: 'https://API.ANTHROPIC.COM:443/' };
  expect(updateModelDestination(bound, equivalent)).toMatchObject({ modelConsent: true, provider: { apiKey: 'fixture-key' } });
  const changed = { ...provider, baseUrl: 'https://models.example.test/other' };
  expect(updateModelDestination(bound, changed)).toMatchObject({ modelConsent: false, provider: { apiKey: '' } });
  expect(normalizeSettings({ ...bound, provider: changed })).toMatchObject({ modelConsent: true, provider: { apiKey: 'fixture-key' } });
  expect(normalizeSettings({ ...bound, modelBinding: undefined })).toMatchObject({ provider: { apiKey: 'fixture-key' } });
  expect(updateModelDestination(bound, { ...provider, id: 'openai-compatible' })).toMatchObject({
    modelConsent: false, provider: { apiKey: '' },
  });
});

it('migrates a saved v1 snapshot without losing credentials, accounts or source privacy', () => {
  const provider = { id: 'anthropic', apiKey: 'fixture-key', model: 'fixture-model' };
  const approved = { ...provider, baseUrl: 'https://previous.example.test' };
  const v1 = {
    version: 1, revision: 28, language: 'ru', briefTime: '08:15', dailyBackground: true, garminLookbackDays: 7,
    provider, modelConsent: true, modelBinding: modelDestination(approved), briefMaxTokens: 7_500,
    oauth: { microsoftClientId: 'fixture-client' },
    accounts: [{ accountId: 'fixture-account', provider: 'google', label: 'Fixture' }],
    sources: [
      { instanceId: 'inbox', sourceId: 'gmail', label: 'Inbox', privacy: 'full', enabled: true, config: { mode: 'today' } },
      { instanceId: 'bills', sourceId: 'payments-due', label: 'Bills', privacy: 'local', enabled: true, config: {} },
    ],
  };
  const migrated = normalizeSettings(v1);
  expect(migrated).toMatchObject({
    version: 2, revision: v1.revision, language: v1.language, briefMaxTokens: v1.briefMaxTokens, dailyBackground: true,
    garminLookbackDays: 7, accounts: v1.accounts, oauth: { microsoftClientId: 'fixture-client' },
    provider: approved, modelBinding: v1.modelBinding, modelConsent: true,
  });
  expect(migrated.sources).toEqual([{ ...v1.sources[0], config: { mode: 'all' } }, v1.sources[1]]);
  expect(normalizeSettings(migrated)).toEqual(migrated);
});
