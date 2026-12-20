import { STORAGE_KEYS } from './storage-keys';
import { browser } from 'wxt/browser';
import { backgroundTheme, type BackgroundTheme } from '../core/background-theme';
import { localDateKey } from '../core/dates';
import { requireSiteAccess } from './data-consent';
import { readOnlyFetch } from './read-only-fetch';
import { loadBrief, loadSettings, writeStorage } from './storage';
import { BACKGROUND_ORIGINS, findBackgroundPhoto, type BackgroundPhoto } from './wikimedia-background';

const KEY = STORAGE_KEYS.dailyBackground;
const RETRY_DELAY = 15 * 60_000;

interface BackgroundCache {
  day?: string;
  theme?: BackgroundTheme;
  photo?: BackgroundPhoto;
  recent: string[];
  recentPlaces?: string[];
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
  const settings = await loadSettings();
  if (!settings.dailyBackground) return {};
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const day = localDateKey(new Date(), zone);
  const [stored, brief] = await Promise.all([
    browser.storage.local.get(KEY),
    settings.modelConsent ? loadBrief() : Promise.resolve(null),
  ]);
  const theme = backgroundTheme(brief, day, zone);
  const cached = stored[KEY] as BackgroundCache | undefined;
  // Photos from the old picker have no place and cannot be used for rotation.
  const previous = cached?.photo?.place ? cached.photo : undefined;
  if (!change && cached?.day === day && previous && cached.theme === theme) return { photo: previous };
  if (!change && cached?.retryAt && cached.retryAt > Date.now()) {
    return { photo: previous, error: cached.error };
  }
  try {
    await requireSiteAccess(BACKGROUND_ORIGINS);
    const recent = cached?.recent ?? [];
    const recentPlaces = cached?.recentPlaces ?? (previous ? [previous.place] : []);
    const photo = await findBackgroundPhoto(readOnlyFetch(fetch), theme, { files: recent, places: recentPlaces });
    if (!(await loadSettings()).dailyBackground) return {};
    await writeStorage(() => browser.storage.local.set({
      [KEY]: {
        day, photo, ...(theme ? { theme } : {}),
        recent: [photo.fileUrl, ...recent].slice(0, 14),
        recentPlaces: [photo.place, ...recentPlaces.filter((place) => place !== photo.place)].slice(0, 6),
      } satisfies BackgroundCache,
    }));
    return { photo };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Downlink could not load a photo.';
    await writeStorage(() => browser.storage.local.set({
      [KEY]: { recent: [], ...cached, error: message, retryAt: Date.now() + RETRY_DELAY } satisfies BackgroundCache,
    }));
    return { photo: previous, error: message };
  }
}
