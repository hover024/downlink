import { browser } from 'wxt/browser';
import type { BriefRefresh } from '../core/brief-refresh';
import { normalizeSettings, type Settings } from '../core/settings';
import type { BriefResult } from '../core/types';
import { GITHUB_CONNECTION_KEY } from './oauth/github-config';
import type { GithubReviews } from './oauth/github-reviews';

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

export async function loadReconnectAccounts(): Promise<string[]> {
  const got = await browser.storage.local.get('oauthReconnect');
  return (got.oauthReconnect as string[] | undefined) ?? [];
}

export async function loadBrief(): Promise<BriefResult | null> {
  const got = await browser.storage.local.get(BRIEF_KEY);
  return (got[BRIEF_KEY] as BriefResult | undefined) ?? null;
}

export async function loadBriefRefresh(): Promise<BriefRefresh | null> {
  const got = await browser.storage.local.get('briefRefresh');
  return (got.briefRefresh as BriefRefresh | undefined) ?? null;
}

export async function loadGithubReviews(): Promise<GithubReviews | null> {
  const got = await browser.storage.local.get('githubReviews');
  return (got.githubReviews as GithubReviews | undefined) ?? null;
}

export async function loadStatus(): Promise<RunStatus> {
  const got = await browser.storage.local.get(STATUS_KEY);
  return (got[STATUS_KEY] as RunStatus | undefined) ?? { running: false };
}

export async function saveStatus(status: RunStatus): Promise<void> {
  await browser.storage.local.set({ [STATUS_KEY]: status });
}

/** Subscribe to changes of one key; returns an unsubscribe function. */
export function onKeyChange<T>(
  key: 'settings' | 'brief' | 'briefRefresh' | 'githubReviews' | typeof GITHUB_CONNECTION_KEY | 'status' | 'oauthReconnect' | 'briefLayout' | 'paidPayments',
  cb: (value: T) => void,
): () => void {
  const listener = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    if (area === 'local' && key in changes) cb(changes[key]!.newValue as T);
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
