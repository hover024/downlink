import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defaultSettings } from '../src/core/settings';
import { modelDestination } from '../src/core/host-permissions';
import type { BriefResult } from '../src/core/types';
import background from '../src/entrypoints/background';
import { loadBrief, loadBriefRefresh, loadSettings, saveBriefForRevision, savePreferences, getBriefRevision } from '../src/lib/storage';

const fake = vi.hoisted(() => ({
  db: {} as Record<string, unknown>,
  alarm: vi.fn<(handler: (alarm: { name: string }) => Promise<void>) => void>(),
  alarmCreate: vi.fn(),
  startup: vi.fn<(handler: () => Promise<void>) => void>(),
  focus: vi.fn<(handler: (windowId: number) => void | Promise<void>) => void>(),
  message: vi.fn<(handler: (input: unknown, sender: unknown, reply: (value: unknown) => void) => boolean) => void>(),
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
    windows: { WINDOW_ID_NONE: -1, onFocusChanged: { addListener: fake.focus } },
    runtime: {
      onInstalled: { addListener: vi.fn() }, onStartup: { addListener: fake.startup }, onMessage: { addListener: fake.message },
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
const open = () => fake.startup.mock.calls[0]![0]();
const focus = (windowId = 1) => fake.focus.mock.calls[0]![0](windowId);
const openBriefPage = () => new Promise<unknown>((resolve, reject) => {
  const handled = fake.message.mock.calls[0]![0]({ type: 'catch-up' }, {}, resolve);
  if (!handled) reject(new Error('Catch-up message was not handled'));
});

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

it('catches up from browser startup after missing the alarm', async () => {
  await open();
  expect(fake.fetch).toHaveBeenCalledOnce();
  expect(await loadBrief()).toMatchObject({ generatedAt: today.toISOString() });
  expect(fake.alarmCreate).toHaveBeenCalledWith('daily-brief', { when: new Date(2026, 11, 21, 7, 30).getTime() });
});

it('catches up when the browser regains focus and skips blur or repeated focus', async () => {
  await focus(-1);
  expect(fake.fetch).not.toHaveBeenCalled();
  await focus();
  await focus(2);
  expect(fake.fetch).toHaveBeenCalledOnce();
  expect(await loadBrief()).toMatchObject({ generatedAt: today.toISOString() });
});

it('shares a single run between startup, the alarm, browser focus and opening the brief', async () => {
  const pending = Promise.withResolvers<Response>();
  fake.fetch.mockReturnValueOnce(pending.promise);
  const completed = Promise.all([open(), fire(), focus(), openBriefPage()]);
  await vi.waitFor(() => expect(fake.fetch).toHaveBeenCalledOnce());
  pending.resolve(rss('Fresh headline'));
  expect((await completed).at(-1)).toMatchObject({ ok: true });
  expect(fake.fetch).toHaveBeenCalledOnce();
  expect(await openBriefPage()).toMatchObject({ ok: true });
  expect(fake.fetch).toHaveBeenCalledOnce();
});

it('can recover when returning later after the alarm retries run out', async () => {
  fake.fetch.mockRejectedValue(new TypeError('Fixture offline'));
  await fire();
  for (let retry = 0; retry < 3; retry++) {
    vi.setSystemTime((await loadBriefRefresh())!.retryAt!);
    await fire('brief-retry');
  }
  expect(fake.fetch).toHaveBeenCalledTimes(4);
  const refresh = (await loadBriefRefresh())!;
  expect(refresh.retryAt).toBeUndefined();
  await focus();
  expect(fake.fetch).toHaveBeenCalledTimes(4);

  vi.setSystemTime(refresh.resumeRetryAt!);
  await fire('brief-retry');
  expect(fake.fetch).toHaveBeenCalledTimes(4);
  fake.fetch.mockReset().mockImplementation(async () => rss('Back online'));
  await focus();
  expect(fake.fetch).toHaveBeenCalledOnce();
  expect(await loadBrief()).toMatchObject({ items: [{ title: 'Back online' }] });
});

it('retries a temporary model failure even when local items are available', async () => {
  const settings = await loadSettings();
  const provider = { ...settings.provider, apiKey: 'fixture-key' };
  await savePreferences({
    ...settings, provider, modelConsent: true, modelBinding: modelDestination(provider),
    sources: [{ ...settings.sources[0]!, privacy: 'full' }],
  });
  const doc = { headline: 'Fresh summary', sections: [] };
  const requests = vi.fn()
    .mockResolvedValueOnce(Response.json({}, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ content: [{ type: 'text', text: JSON.stringify(doc) }] }));
  fake.fetch.mockImplementation(async (_input, init) => init?.method === 'POST' ? requests() : rss('Local headline'));

  await fire();
  expect(await loadBrief()).toMatchObject({ document: null, llmError: 'model_failed', items: [{ title: 'Local headline' }] });
  await focus();
  expect(requests).toHaveBeenCalledOnce();
  vi.setSystemTime((await loadBriefRefresh())!.retryAt!);
  await focus();
  expect(requests).toHaveBeenCalledTimes(2);
  expect(await loadBrief()).toMatchObject({ document: doc });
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
