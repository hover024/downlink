import { beforeEach, describe, expect, it, vi } from 'vitest';
import background from '../src/entrypoints/background';
import { defaultSettings } from '../src/core/settings';
import { GARMIN_CARD } from '../src/fitness/storage';

const fake = vi.hoisted(() => ({
  db: {} as Record<string, unknown>,
  alarm: vi.fn<(handler: (alarm: { name: string }) => Promise<void>) => void>(),
  install: vi.fn<(handler: (details: { reason: string }) => Promise<void>) => void>(),
  toolbar: vi.fn<(handler: () => void) => void>(),
  createTab: vi.fn(),
  updateTab: vi.fn(),
  contexts: vi.fn(),
}));

vi.mock('wxt/browser', () => ({
  browser: {
    action: { onClicked: { addListener: fake.toolbar } },
    browserAction: { onClicked: { addListener: fake.toolbar } },
    alarms: {
      onAlarm: { addListener: fake.alarm }, get: async () => ({ name: 'daily-brief' }),
      create: async () => {}, clear: async () => {},
    },
    runtime: {
      getURL: (path: string) => `moz-extension://fixture${path}`,
      getContexts: fake.contexts,
      onInstalled: { addListener: fake.install },
      onStartup: { addListener: vi.fn() },
      onMessage: { addListener: vi.fn() },
    },
    tabs: { create: fake.createTab, update: fake.updateTab },
    storage: {
      local: {
        get: async (keys: string[] | string) => Object.fromEntries(
          (Array.isArray(keys) ? keys : [keys]).map((key) => [key, fake.db[key]]),
        ),
        set: async () => {},
      },
    },
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  fake.contexts.mockResolvedValue([]);
  fake.db = { settings: defaultSettings(), [GARMIN_CARD]: { device: 'Fixture watch' } };
  background.main();
});

it('opens the live setup page when installed and stays in the current tab on update', async () => {
  const installed = fake.install.mock.calls[0]![0];
  await installed({ reason: 'install' });
  await installed({ reason: 'update' });
  expect(fake.createTab).toHaveBeenCalledOnce();
  expect(fake.createTab).toHaveBeenCalledWith({ url: 'moz-extension://fixture/brief.html' });
});

it('opens a standalone brief for fitness-only users on the daily alarm', async () => {
  await fake.alarm.mock.calls[0]![0]({ name: 'daily-brief' });
  expect(fake.createTab).toHaveBeenCalledOnce();
  expect(fake.createTab).toHaveBeenCalledWith({ url: 'moz-extension://fixture/brief.html' });
});

it('activates an existing brief on the daily alarm', async () => {
  fake.contexts.mockResolvedValue([{ tabId: 31 }]);
  await fake.alarm.mock.calls[0]![0]({ name: 'daily-brief' });
  expect(fake.updateTab).toHaveBeenCalledWith(31, { active: true });
  expect(fake.createTab).not.toHaveBeenCalled();
});

describe('scheduled tab opening', () => {
  it('respects the opt-out and skips opening during a collection retry', async () => {
    await fake.alarm.mock.calls[0]![0]({ name: 'brief-retry' });
    fake.db.settings = { ...defaultSettings(), openBriefOnSchedule: false };
    await fake.alarm.mock.calls[0]![0]({ name: 'daily-brief' });
    expect(fake.createTab).not.toHaveBeenCalled();
  });
});
