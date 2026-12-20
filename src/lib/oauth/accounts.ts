import { browser } from 'wxt/browser';
import type { BriefRefresh } from '../../core/brief-refresh';
import { normalizeSettings, SETTINGS_CONFLICT, type Settings } from '../../core/settings';
import type { BriefResult } from '../../core/types';
import { connectGmail, disconnectGmail, GmailHelperError, gmailAccessToken } from './google-local';
import { GITHUB_SOURCE_ID } from './github-config';
import type { GithubReviews } from './github-reviews';
import { authorizeMicrosoft, MicrosoftAuthError, refreshMicrosoft, type MicrosoftTokens } from './microsoft';

interface StoredTokens extends MicrosoftTokens {
  clientId: string;
  revision: string;
}

type TokenStore = Record<string, StoredTokens>;

async function loadAccountState() {
  const { settings, tokens, oauthReconnect } = await browser.storage.local.get(['settings', 'tokens', 'oauthReconnect']);
  return {
    settings: normalizeSettings(settings),
    tokens: (tokens as TokenStore | undefined) ?? {},
    reconnect: new Set((oauthReconnect as string[] | undefined) ?? []),
  };
}

// Account and preference mutations have one writer, the background script.
// Network calls run outside this queue so sign-in and refresh don't lock Settings.
let writeQueue: Promise<unknown> = Promise.resolve();
let briefRevision = 0;
let githubRevision = 0;
function writeAccountState<T>(update: () => Promise<T>): Promise<T> {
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
  return writeAccountState(async () => {
    if (revision !== briefRevision) return false;
    if (outcome && outcome.githubRevision !== githubRevision) {
      brief = stripGithub(brief, (await loadAccountState()).settings);
    }
    await browser.storage.local.set({
      ...(outcome ? { briefRefresh: outcome.refresh } : {}),
      ...(outcome?.keepLastBrief ? {} : { brief }),
    });
    return true;
  });
}

export function clearAccountBrief(): Promise<void> {
  return writeAccountState(async () => {
    await browser.storage.local.set({ brief: null, briefRefresh: null, githubReviews: null });
    briefRevision++;
    githubRevision++;
  });
}

export function dropExpiredGithubBriefData(): Promise<void> {
  return writeAccountState(async () => {
    const stored = await browser.storage.local.get(['brief', 'settings']);
    const brief = (stored.brief as BriefResult | undefined) ?? null;
    await browser.storage.local.set({
      brief: brief ? stripGithub(brief, normalizeSettings(stored.settings)) : null,
      githubReviews: null,
    });
    githubRevision++;
  });
}

export function saveGithubReviews(reviews: GithubReviews, instanceId: string, revision: number): Promise<boolean> {
  return writeAccountState(async () => {
    if (revision !== githubRevision) return false;
    const { settings } = await loadAccountState();
    if (!settings.sources.some((source) => source.sourceId === GITHUB_SOURCE_ID && source.instanceId === instanceId && source.enabled)) {
      return false;
    }
    await browser.storage.local.set({ githubReviews: reviews });
    return true;
  });
}

async function updateSettings(data: { settings: Settings; tokens?: TokenStore; oauthReconnect?: string[] }, clearBrief: boolean) {
  // Store the new settings and eviction together. Generation commits through the same queue.
  const update: typeof data & { brief?: null; briefRefresh?: null } = clearBrief ? { ...data, brief: null, briefRefresh: null } : data;
  await browser.storage.local.set(update);
  if (clearBrief) briefRevision++;
}

function bindTokens(tokens: MicrosoftTokens, clientId: string): StoredTokens {
  return { ...tokens, clientId, revision: crypto.randomUUID() };
}

function invalidateOldClient(tokens: TokenStore, reconnect: Set<string>, clientId: string | undefined) {
  for (const [id, record] of Object.entries(tokens)) {
    if (record.clientId !== clientId) {
      delete tokens[id];
      reconnect.add(id);
    }
  }
}

export async function savePreferences(preferences: Omit<Settings, 'accounts' | 'oauth'>): Promise<number> {
  return writeAccountState(async () => {
    const { settings } = await loadAccountState();
    if (preferences.revision !== settings.revision) throw new Error(SETTINGS_CONFLICT);
    const next = normalizeSettings({
      ...preferences, revision: settings.revision + 1, accounts: settings.accounts, oauth: settings.oauth,
    });
    if (!next.sources.some((source) => source.sourceId === GITHUB_SOURCE_ID && source.enabled)) {
      await browser.storage.local.set({ githubReviews: null });
    }
    const briefInputs = ({ sources, provider, language, persona, modelConsent, briefMaxTokens }: Settings) =>
      [sources, provider, language, persona, modelConsent, briefMaxTokens];
    await updateSettings({ settings: next }, JSON.stringify(briefInputs(next)) !== JSON.stringify(briefInputs(settings)));
    return next.revision;
  });
}

export async function connectMicrosoft(clientId: string, accountId?: string): Promise<string> {
  const { settings } = await loadAccountState();
  const existing = settings.accounts.find((account) => account.accountId === accountId && account.provider === 'microsoft');
  if (accountId && !existing) throw new Error('This Microsoft account is no longer connected.');
  const { account, tokens: newTokens } = await authorizeMicrosoft(clientId, true, existing);
  await writeAccountState(async () => {
    const { settings, tokens, reconnect } = await loadAccountState();
    if (accountId && !settings.accounts.some((entry) => entry.accountId === accountId)) {
      throw new Error('This Microsoft account was disconnected during sign-in.');
    }
    settings.oauth.microsoftClientId = clientId;
    const i = settings.accounts.findIndex((entry) => entry.accountId === account.accountId);
    if (i < 0) settings.accounts.push(account);
    else settings.accounts[i] = account;
    invalidateOldClient(tokens, reconnect, clientId);
    tokens[account.accountId] = bindTokens(newTokens, clientId);
    reconnect.delete(account.accountId);
    await updateSettings({ settings, tokens, oauthReconnect: [...reconnect] }, true);
  });
  return account.accountId;
}

let googleConnection: Promise<string> | undefined;

export function connectGoogle(accountId?: string): Promise<string> {
  // A reopened Settings page should follow the same Google sign-in window.
  googleConnection ??= (async () => {
    const { settings } = await loadAccountState();
    const existing = settings.accounts.find((account) => account.provider === 'google');
    if (accountId && existing?.accountId !== accountId) throw new Error('This Gmail account is no longer connected.');
    const account = await connectGmail(existing?.accountId);
    await writeAccountState(async () => {
      const { settings, reconnect } = await loadAccountState();
      settings.accounts = [...settings.accounts.filter((entry) => entry.provider !== 'google'), account];
      reconnect.delete(account.accountId);
      await updateSettings({ settings, oauthReconnect: [...reconnect] }, true);
    });
    return account.accountId;
  })().finally(() => { googleConnection = undefined; });
  return googleConnection;
}

export async function disconnectAccount(accountId: string): Promise<void> {
  await writeAccountState(async () => {
    const { settings, tokens, reconnect } = await loadAccountState();
    if (settings.accounts.some((account) => account.accountId === accountId && account.provider === 'google')) {
      if (googleConnection) throw new Error('Finish Gmail sign-in before disconnecting.');
      await disconnectGmail(accountId);
    }
    settings.accounts = settings.accounts.filter((account) => account.accountId !== accountId);
    delete tokens[accountId];
    reconnect.delete(accountId);
    await updateSettings({ settings, tokens, oauthReconnect: [...reconnect] }, true);
  });
}

const renewals = new Map<string, { revision: string; token: Promise<string> }>();
const googleRenewals = new Map<string, Promise<string>>();
const RECONNECT = 'Reconnect your Microsoft account in Settings.';
const EXPIRY_MARGIN_MS = 60_000;

export async function getAccessToken(accountId: string, rejectedToken?: string): Promise<string> {
  const { settings, tokens, reconnect } = await loadAccountState();
  const account = settings.accounts.find((entry) => entry.accountId === accountId);
  if (account?.provider === 'google') {
    if (reconnect.has(accountId)) throw new Error('Reconnect Gmail in Downlink Settings.');
    const pending = googleRenewals.get(accountId);
    if (pending) return pending;
    const renewal = gmailAccessToken(accountId).catch(async (error: unknown) => {
      if (error instanceof GmailHelperError && error.requiresSignIn) {
        await writeAccountState(async () => {
          const current = await loadAccountState();
          if (!googleConnection && current.settings.accounts.some((entry) => entry.accountId === accountId)) {
            current.reconnect.add(accountId);
            await browser.storage.local.set({ oauthReconnect: [...current.reconnect] });
          }
        });
      }
      throw error;
    }).finally(() => googleRenewals.delete(accountId));
    googleRenewals.set(accountId, renewal);
    return renewal;
  }
  const tenantId = account?.tenantId;
  if (!tenantId || account.provider !== 'microsoft') throw new Error('Select a connected Microsoft account in Settings.');
  const stored = tokens[accountId];
  if (!stored || reconnect.has(accountId)) throw new Error(RECONNECT);

  const pending = renewals.get(accountId);
  if (pending?.revision === stored.revision) return pending.token;
  if (stored.accessToken !== rejectedToken && stored.expiresAt > Date.now() + EXPIRY_MARGIN_MS) return stored.accessToken;

  const renewal = (async () => {
    let updated: MicrosoftTokens | undefined;
    if (stored.refreshToken) {
      try {
        updated = await refreshMicrosoft(stored.clientId, tenantId, stored.refreshToken);
      } catch (error) {
        if (!(error instanceof MicrosoftAuthError && error.requiresSignIn)) throw error;
      }
    }
    if (!updated) {
      try {
        updated = (await authorizeMicrosoft(stored.clientId, false, account)).tokens;
      } catch (error) {
        if (!(error instanceof MicrosoftAuthError && error.requiresSignIn)) throw error;
        return writeAccountState(async () => {
          const current = await loadAccountState();
          const active = current.tokens[accountId];
          if (active && active.revision !== stored.revision) return active.accessToken;
          if (active) {
            delete current.tokens[accountId];
            current.reconnect.add(accountId);
            await browser.storage.local.set({ tokens: current.tokens, oauthReconnect: [...current.reconnect] });
          }
          throw new Error(error.message.startsWith('Reconnect') ? error.message : RECONNECT);
        });
      }
    }

    const renewed = updated;
    return writeAccountState(async () => {
      const current = await loadAccountState();
      const active = current.tokens[accountId];
      if (!active) throw new Error(RECONNECT);
      if (active.revision !== stored.revision) return active.accessToken;
      current.tokens[accountId] = bindTokens(renewed, stored.clientId);
      await browser.storage.local.set({ tokens: current.tokens });
      return renewed.accessToken;
    });
  })();
  renewals.set(accountId, { revision: stored.revision, token: renewal });
  try {
    return await renewal;
  } finally {
    if (renewals.get(accountId)?.token === renewal) renewals.delete(accountId);
  }
}
