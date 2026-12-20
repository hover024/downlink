import { STORAGE_KEYS } from '../lib/storage-keys';
import { writeStorage } from '../lib/storage';
import { browser } from 'wxt/browser';
import type { GarminCard, StravaCard } from './models';

export const GARMIN_CARD = STORAGE_KEYS.garminCard;
export const STRAVA_CARD = STORAGE_KEYS.stravaCard;
export type FitnessCards = { [GARMIN_CARD]?: GarminCard; [STRAVA_CARD]?: StravaCard };

export async function readFitnessCard<K extends keyof FitnessCards>(key: K): Promise<FitnessCards[K]> {
  const values = await browser.storage.local.get(key) as FitnessCards;
  return values[key];
}

export function watchFitnessCard<K extends keyof FitnessCards>(key: K, callback: (card: FitnessCards[K]) => void): () => void {
  const listener: Parameters<typeof browser.storage.onChanged.addListener>[0] = (changes, area) => {
    if (area === 'local' && changes[key]) callback(changes[key].newValue as FitnessCards[K]);
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

export async function saveStravaCard(card: StravaCard): Promise<void> {
  await writeStorage(() => browser.storage.local.set({ [STRAVA_CARD]: card }));
}

export async function clearStravaCard(): Promise<void> {
  await writeStorage(() => browser.storage.local.remove(STRAVA_CARD));
}
