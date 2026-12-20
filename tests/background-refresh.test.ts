import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defaultSettings } from '../src/core/settings';
import type { BriefResult } from '../src/core/types';
import background from '../src/entrypoints/background';
import { loadBrief, loadBriefRefresh, loadSettings, saveBriefForRevision, savePreferences, getBriefRevision } from '../src/lib/storage';

const fake = vi.hoisted(() => ({
  db: {} as Record<string, unknown>,
  alarm: vi.fn<(handler: (alarm: { name: string }) => Promise<void>) => void>(),
  alarmCreate: vi.fn(),
  alarmClear: vi.fn(),
  fetch: vi.fn<typeof fetch>(),
}));

vi.mock('../src/lib/data-consent', () => ({
  requireDataPermissions: async () => {},
  requireSiteAccess: async () => {},
}));

vi.mock('wxt/browser', () => ({
  browser: {
    browserAction: { onClicked: { addListener: vi.fn() } },
    action: { onClicked: { addListener: vi.fn() } },
    alarms: {
      onAlarm: { addListener: fake.alarm }, get: async () => ({ name: 'daily-brief' }),
      create: fake.alarmCreate, clear: fake.alarmClear,
    },
    runtime: {
      onInstalled: { addListener: vi.fn() }, onStartup: { addListener: vi.fn() }, onMessage: { addListener: vi.fn() },
    },
    storage: {
      local: {
        get: async (keys: string[] | string) => Object.fromEntries(
          (Array.isArray(keys) ? keys : [keys]).map((key) => [key, structuredClone(fake.db[key])]),
        ),
        set: async (updates: Record<string, unknown>) => { Object.assign(fake.db, structuredClone(updates)); },
      },
    },
  },
}));

const today = new Date(2026, 11, 20, 7, 45);
const yesterday = new Date(2026, 11, 19, 7, 45);
const feedUrl = 'https://feed.example.test/rss';
const rss = (title: string) => new Response(
  `<rss version="2.0"><channel><title>Fixture</title><item><title>${title}</title><guid>${title}</guid><pubDate>${today.toUTCString()}</pubDate></item></channel></rss>`,
);
const cached = (generatedAt: Date): BriefResult => ({
  generatedAt: generatedAt.toISOString(), document: null, items: [], errors: [],
  groups: [{ instanceId: 'rss', label: 'Fixture feed', privacy: 'local', itemIds: [] }],
});
const fire = (name = 'daily-brief') => fake.alarm.mock.calls[0]![0]({ name });

beforeEach(async () => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 20, 7, 31));
  fake.db = {
    settings: { ...defaultSettings(), briefTime: '07:30', openBriefOnSchedule: false, sources: [
      { sourceId: 'rss', instanceId: 'rss', label: 'Fixture feed', enabled: true, privacy: 'local', config: { url: feedUrl } },
    ] },
  };
  await saveBriefForRevision(cached(new Date(2026, 11, 20, 7, 30)), getBriefRevision());
  fake.fetch.mockReset().mockImplementation(async () => rss('Fresh headline'));
  vi.stubGlobal('fetch', fake.fetch);
  background.main();
  await vi.waitFor(() => expect(fake.alarmClear).toHaveBeenCalledWith('brief-retry'));
  fake.alarmClear.mockClear();
  vi.setSystemTime(today);
  await saveBriefForRevision(cached(yesterday), getBriefRevision());
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('catches up from the daily alarm after the scheduled time', async () => {
  await fire();
  expect(fake.fetch).toHaveBeenCalledOnce();
  expect(await loadBrief()).toMatchObject({ generatedAt: today.toISOString(), items: [{ title: 'Fresh headline' }] });
});

it('keeps the successful brief on a temporary failure and retries at the next alarm', async () => {
  fake.fetch.mockRejectedValueOnce(new TypeError('Fixture network unavailable'));
  await fire();
  expect(await loadBrief()).toMatchObject(cached(yesterday));
  expect(await loadBriefRefresh()).toMatchObject({ failures: 1, successfulAt: yesterday.toISOString(), retryAt: today.getTime() + 60_000 });
  expect(fake.alarmCreate).toHaveBeenCalledWith('brief-retry', { when: today.getTime() + 60_000 });

  vi.setSystemTime(today.getTime() + 60_000);
  await fire('brief-retry');
  expect(fake.fetch).toHaveBeenCalledTimes(2);
  expect(await loadBrief()).toMatchObject({ items: [{ title: 'Fresh headline' }] });
  expect(fake.alarmClear).toHaveBeenCalledWith('brief-retry');
});

it('regenerates when settings change during collection and stores only the new revision', async () => {
  const pending = Promise.withResolvers<Response>();
  fake.fetch.mockReturnValueOnce(pending.promise);
  const alarm = fire();
  await vi.waitFor(() => expect(fake.fetch).toHaveBeenCalledOnce());
  const settings = await loadSettings();
  const url = 'https://edited.example.test/rss';
  await savePreferences({ ...settings, sources: [{ ...settings.sources[0]!, config: { url } }] });
  expect(await loadBrief()).toBeNull();

  pending.resolve(rss('Stale headline'));
  await alarm;
  expect(fake.fetch).toHaveBeenCalledTimes(2);
  expect(String(fake.fetch.mock.calls[1]?.[0])).toBe(url);
  expect(await loadBrief()).toMatchObject({ items: [{ title: 'Fresh headline' }] });
});
