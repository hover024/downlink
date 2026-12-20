import { browser } from 'wxt/browser';
import { backgroundTheme } from '../core/background-theme';
import { localDateKey } from '../core/dates';
import { requireSiteAccess } from './data-consent';
import { readOnlyFetch } from './read-only-fetch';
import { loadBrief, loadSettings } from './storage';
import { BACKGROUND_ORIGINS, findBackgroundPhoto, type BackgroundPhoto } from './wikimedia-background';

const KEY = 'dailyBackground';
const RETRY_DELAY = 15 * 60_000;

interface BackgroundCache {
  day?: string;
  photo?: BackgroundPhoto;
  recent: string[];
  retryAt?: number;
  error?: string;
}

export interface BackgroundResult {
  photo?: BackgroundPhoto;
  error?: string;
}

let pending = Promise.resolve();

export function dailyBackground(change: boolean): Promise<BackgroundResult> {
  const next = pending.then(() => selectBackground(change));
  pending = next.then(() => {}, () => {});
  return next;
}

async function selectBackground(change: boolean): Promise<BackgroundResult> {
  if (!(await loadSettings()).dailyBackground) return {};
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const day = localDateKey(new Date(), zone);
  const stored = await browser.storage.local.get(KEY);
  const cached = stored[KEY] as BackgroundCache | undefined;
  if (!change && cached?.day === day && cached.photo) return { photo: cached.photo };
  if (!change && cached?.retryAt && cached.retryAt > Date.now()) {
    return { photo: cached.photo, error: cached.error };
  }
  try {
    await requireSiteAccess(BACKGROUND_ORIGINS);
    const theme = backgroundTheme(await loadBrief(), day, zone);
    const photo = await findBackgroundPhoto(readOnlyFetch(fetch), day, theme, cached?.recent ?? []);
    if (!(await loadSettings()).dailyBackground) return {};
    const recent = [photo.fileUrl, ...(cached?.recent ?? []).filter((url) => url !== photo.fileUrl)].slice(0, 14);
    await browser.storage.local.set({ [KEY]: { day, photo, recent } satisfies BackgroundCache });
    return { photo };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Downlink could not load a photo.';
    await browser.storage.local.set({
      [KEY]: { recent: [], ...cached, error: message, retryAt: Date.now() + RETRY_DELAY } satisfies BackgroundCache,
    });
    return { photo: cached?.photo, error: message };
  }
}
