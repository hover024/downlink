import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localDateKey } from '../src/core/dates';
import { dailyBackground } from '../src/lib/daily-background';

const mocks = vi.hoisted(() => ({
  values: {} as Record<string, unknown>,
  loadBrief: vi.fn(),
  loadSettings: vi.fn(),
  findBackgroundPhoto: vi.fn(),
}));
vi.mock('wxt/browser', () => ({
  browser: {
    storage: {
      local: {
        get: async () => ({ ...mocks.values }),
        set: async (entries: Record<string, unknown>) => Object.assign(mocks.values, entries),
      },
    },
  },
}));
vi.mock('../src/lib/storage', () => ({ loadBrief: mocks.loadBrief, loadSettings: mocks.loadSettings, writeStorage: (work: () => Promise<unknown>) => work() }));
vi.mock('../src/lib/data-consent', () => ({ requireSiteAccess: async () => {} }));
vi.mock(import('../src/lib/wikimedia-background'), async (original) => ({
  ...await original(),
  findBackgroundPhoto: mocks.findBackgroundPhoto,
}));

const now = new Date('2026-12-20T12:00:00Z');
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const photo = { place: 'Iceland', fileUrl: 'fixture-first.jpg' };
const second = { place: 'Canada', fileUrl: 'fixture-second.jpg' };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  vi.resetAllMocks();
  mocks.values = {};
  mocks.loadSettings.mockResolvedValue({ dailyBackground: true, modelConsent: true });
  mocks.loadBrief.mockResolvedValue(null);
});

afterEach(() => vi.useRealTimers());

describe('cached daily photo', () => {
  it('keeps the photo for the current day and passes the prior location to the next day’s picker', async () => {
    mocks.findBackgroundPhoto.mockResolvedValueOnce(photo).mockResolvedValueOnce(second);
    expect(await dailyBackground(false)).toEqual({ photo });
    expect(await dailyBackground(false)).toEqual({ photo });
    expect(mocks.findBackgroundPhoto).toHaveBeenCalledTimes(1);

    vi.setSystemTime(new Date(now.getTime() + 86_400_000));
    expect(await dailyBackground(false)).toEqual({ photo: second });
    expect(mocks.findBackgroundPhoto).toHaveBeenLastCalledWith(expect.any(Function), undefined, {
      files: [photo.fileUrl], places: [photo.place],
    });
  });

  it('replaces an early random photo when the same day’s model brief arrives', async () => {
    mocks.findBackgroundPhoto.mockResolvedValueOnce(photo).mockResolvedValueOnce(second);
    await dailyBackground(false);
    mocks.loadBrief.mockResolvedValue({ generatedAt: now.toISOString(), document: {}, photoTheme: 'mountains' });
    expect(await dailyBackground(false)).toEqual({ photo: second });
    expect(mocks.findBackgroundPhoto).toHaveBeenLastCalledWith(expect.any(Function), 'mountains', {
      files: [photo.fileUrl], places: [photo.place],
    });
  });

  it('refreshes legacy same-day caches and skips model context with sharing off', async () => {
    mocks.values.dailyBackground = { day: localDateKey(now, zone), photo: { fileUrl: 'legacy.jpg' }, recent: ['legacy.jpg'] };
    mocks.loadSettings.mockResolvedValue({ dailyBackground: true, modelConsent: false });
    mocks.findBackgroundPhoto.mockResolvedValueOnce(second);
    expect(await dailyBackground(false)).toEqual({ photo: second });
    expect(mocks.loadBrief).not.toHaveBeenCalled();
    expect(mocks.findBackgroundPhoto).toHaveBeenLastCalledWith(expect.any(Function), undefined, {
      files: ['legacy.jpg'], places: [],
    });
  });
});
