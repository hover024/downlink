import { browser } from 'wxt/browser';
import type { BriefRefresh } from '../core/brief-refresh';
import { normalizeSettings, SETTINGS_CONFLICT, type Settings } from '../core/settings';
import type { BriefResult } from '../core/types';
import { GITHUB_SOURCE_ID } from './oauth/github-config';
import { STORAGE_KEYS as K } from './storage-keys';
import type { GithubReviews } from '../sources/github-reviews';

/** Everything lives in `storage.local`: nothing is synced to any server. */
const BRIEF_CACHE_VERSION = 1;

export interface RunStatus {
  running: boolean;
  startedAt?: string;
}

export async function loadSettings(): Promise<Settings> {
  const got = await browser.storage.local.get(K.settings);
  return normalizeSettings(got[K.settings]);
}

export async function loadReconnectAccounts(): Promise<string[]> {
  const got = await browser.storage.local.get(K.oauthReconnect);
  return (got[K.oauthReconnect] as string[] | undefined) ?? [];
}

export async function loadBrief(): Promise<BriefResult | null> {
  const got = await browser.storage.local.get(K.brief);
  return readBriefCache(got[K.brief]);
}

export async function loadBriefRefresh(): Promise<BriefRefresh | null> {
  const got = await browser.storage.local.get(K.briefRefresh);
  return (got[K.briefRefresh] as BriefRefresh | undefined) ?? null;
}

export async function loadGithubReviews(): Promise<GithubReviews | null> {
  const got = await browser.storage.local.get(K.githubReviews);
  return (got[K.githubReviews] as GithubReviews | undefined) ?? null;
}

export async function loadStatus(): Promise<RunStatus> {
  const got = await browser.storage.local.get(K.status);
  return (got[K.status] as RunStatus | undefined) ?? { running: false };
}

export async function saveStatus(status: RunStatus): Promise<void> {
  await writeStorage(() => browser.storage.local.set({ [K.status]: status }));
}

/** Subscribe to changes of one key; returns an unsubscribe function. */
export function onKeyChange<T>(
  key: typeof K[keyof typeof K],
  cb: (value: T) => void,
): () => void {
  const listener = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    if (area !== 'local' || !(key in changes)) return;
    const value = changes[key]!.newValue;
    cb((key === K.brief ? readBriefCache(value) : value) as T);
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

/** Older unversioned snapshots remain readable when their basic contract matches. */
export function readBriefCache(raw: unknown): BriefResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<BriefResult> & { cacheVersion?: number };
  if ((candidate.cacheVersion !== undefined && candidate.cacheVersion !== BRIEF_CACHE_VERSION)
    || typeof candidate.generatedAt !== 'string' || !Array.isArray(candidate.items)
    || !Array.isArray(candidate.groups) || !Array.isArray(candidate.errors)
    || (candidate.document !== null && !Array.isArray(candidate.document?.sections))) return null;
  return candidate as BriefResult;
}

// Account and preference mutations have one writer, the background script.
// Network calls run outside this queue so sign-in and refresh don't lock Settings.
let writeQueue: Promise<unknown> = Promise.resolve();
let briefRevision = 0;
let githubRevision = 0;
export function writeStorage<T>(update: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(update);
  writeQueue = next.catch(() => undefined);
  return next;
}

export function getBriefRevision(): number {
  return briefRevision;
}

export function getGithubRevision(): number {
  return githubRevision;
}

function stripGithub(brief: BriefResult, settings: Settings): BriefResult {
  const ids = new Set(settings.sources.filter((source) => source.sourceId === GITHUB_SOURCE_ID).map((source) => source.instanceId));
  const githubItems = new Set(brief.items.filter(({ sourceId }) => sourceId === GITHUB_SOURCE_ID).map(({ id }) => id));
  for (const group of brief.groups) if (group.itemIds.some((id) => githubItems.has(id))) ids.add(group.instanceId);
  const removeSummary = brief.groups.some((group) => ids.has(group.instanceId) && group.privacy !== 'local' && group.itemIds.length);
  return {
    ...brief,
    items: brief.items.filter(({ sourceId }) => sourceId !== GITHUB_SOURCE_ID),
    groups: brief.groups.filter(({ instanceId }) => !ids.has(instanceId)),
    ...(removeSummary ? { document: null, model: undefined, usage: undefined } : {}),
  };
}

export async function saveBriefForRevision(
  brief: BriefResult, revision: number,
  outcome?: { refresh: BriefRefresh; keepLastBrief: boolean; githubRevision: number },
): Promise<boolean> {
  return writeStorage(async () => {
    if (revision !== briefRevision) return false;
    if (outcome && outcome.githubRevision !== githubRevision) {
      brief = stripGithub(brief, await loadSettings());
    }
    await browser.storage.local.set({
      ...(outcome ? { [K.briefRefresh]: outcome.refresh } : {}),
      ...(outcome?.keepLastBrief ? {} : { [K.brief]: { ...brief, cacheVersion: BRIEF_CACHE_VERSION } }),
    });
    return true;
  });
}

export function clearAccountBrief(): Promise<void> {
  return writeStorage(async () => {
    await browser.storage.local.set({ [K.brief]: null, [K.briefRefresh]: null, [K.githubReviews]: null });
    briefRevision++;
    githubRevision++;
  });
}

export function dropExpiredGithubBriefData(): Promise<void> {
  return writeStorage(async () => {
    const stored = await browser.storage.local.get([K.brief, K.settings]);
    const brief = readBriefCache(stored[K.brief]);
    await browser.storage.local.set({
      [K.brief]: brief ? stripGithub(brief, normalizeSettings(stored[K.settings])) : null,
      [K.githubReviews]: null,
    });
    githubRevision++;
  });
}

export function saveGithubReviews(reviews: GithubReviews, instanceId: string, revision: number): Promise<boolean> {
  return writeStorage(async () => {
    if (revision !== githubRevision) return false;
    const settings = await loadSettings();
    if (!settings.sources.some((source) => source.sourceId === GITHUB_SOURCE_ID && source.instanceId === instanceId && source.enabled)) {
      return false;
    }
    await browser.storage.local.set({ [K.githubReviews]: reviews });
    return true;
  });
}

export async function updateSettings(data: { settings: Settings; tokens?: Record<string, unknown>; oauthReconnect?: string[] }, clearBrief: boolean) {
  // Store the new settings and eviction together. Generation commits through the same queue.
  const update: typeof data & { brief?: null; briefRefresh?: null } = clearBrief ? { ...data, brief: null, briefRefresh: null } : data;
  await browser.storage.local.set(update);
  if (clearBrief) briefRevision++;
}

export async function savePreferences(preferences: Omit<Settings, 'accounts' | 'oauth'>): Promise<number> {
  return writeStorage(async () => {
    const settings = await loadSettings();
    if (preferences.revision !== settings.revision) throw new Error(SETTINGS_CONFLICT);
    const next = normalizeSettings({
      ...preferences, revision: settings.revision + 1, accounts: settings.accounts, oauth: settings.oauth,
    });
    if (!next.sources.some((source) => source.sourceId === GITHUB_SOURCE_ID && source.enabled)) {
      await browser.storage.local.set({ [K.githubReviews]: null });
    }
    const briefInputs = ({ sources, provider, language, persona, modelConsent, modelBinding, briefMaxTokens }: Settings) =>
      [sources, provider, language, persona, modelConsent, modelBinding, briefMaxTokens];
    await updateSettings({ settings: next }, JSON.stringify(briefInputs(next)) !== JSON.stringify(briefInputs(settings)));
    return next.revision;
  });
}
