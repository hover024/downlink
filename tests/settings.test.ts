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

describe('local brief schedule in Warsaw', () => {
  it('opens the brief on schedule by default and preserves an explicit opt-out', () => {
    expect(normalizeSettings({ briefTime: '08:30' })).toMatchObject({ briefTime: '08:30', openBriefOnSchedule: true });
    expect(normalizeSettings({ openBriefOnSchedule: false }).openBriefOnSchedule).toBe(false);
  });

  it('keeps 07:30 across spring and autumn clock changes', () => {
    expect(nextBriefAt('07:30', new Date('2026-03-28T07:30:00+01:00')).toISOString()).toBe('2026-03-29T05:30:00.000Z');
    expect(nextBriefAt('07:30', new Date('2026-10-24T07:30:00+02:00')).toISOString()).toBe('2026-10-25T06:30:00.000Z');
  });

  it('normalizes a nonexistent hour on that day only', () => {
    const now = new Date('2026-03-29T03:45:00+02:00');
    expect(lastScheduledAt('02:30', now).toISOString()).toBe('2026-03-29T01:30:00.000Z');
    expect(nextBriefAt('02:30', now).toISOString()).toBe('2026-03-30T00:30:00.000Z');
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
  expect(normalizeSettings({ ...bound, provider: changed })).toMatchObject({ modelConsent: false, provider: { apiKey: '' } });
  expect(normalizeSettings({ ...bound, modelBinding: undefined })).toMatchObject({ modelConsent: false, provider: { apiKey: '' } });
  expect(updateModelDestination(bound, { ...provider, id: 'openai-compatible' })).toMatchObject({
    modelConsent: false, provider: { apiKey: '' },
  });
});
