import { browser } from 'wxt/browser';
import { normalizeSettings, type Settings } from '../core/settings';
import type { BriefResult } from '../core/types';

/** Everything lives in `storage.local`: nothing is synced to any server. */
const SETTINGS_KEY = 'settings';
const BRIEF_KEY = 'brief';
const STATUS_KEY = 'status';

export interface RunStatus {
  running: boolean;
  startedAt?: string;
}

export async function loadSettings(): Promise<Settings> {
  const got = await browser.storage.local.get(SETTINGS_KEY);
  return normalizeSettings(got[SETTINGS_KEY]);
}

export async function saveSettings(settings: Settings): Promise<void> {
  await browser.storage.local.set({ [SETTINGS_KEY]: settings });
}

export async function loadBrief(): Promise<BriefResult | null> {
  const got = await browser.storage.local.get(BRIEF_KEY);
  return (got[BRIEF_KEY] as BriefResult | undefined) ?? null;
}

export async function saveBrief(brief: BriefResult): Promise<void> {
  await browser.storage.local.set({ [BRIEF_KEY]: brief });
}

export async function loadStatus(): Promise<RunStatus> {
  const got = await browser.storage.local.get(STATUS_KEY);
  return (got[STATUS_KEY] as RunStatus | undefined) ?? { running: false };
}

export async function saveStatus(status: RunStatus): Promise<void> {
  await browser.storage.local.set({ [STATUS_KEY]: status });
}

/** Subscribe to changes of one key; returns an unsubscribe function. */
export function onKeyChange<T>(key: 'settings' | 'brief' | 'status', cb: (value: T) => void): () => void {
  const listener = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    if (area === 'local' && key in changes) cb(changes[key]!.newValue as T);
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
