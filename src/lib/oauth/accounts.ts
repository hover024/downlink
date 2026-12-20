import { STORE_BUILD } from '../../core/store-build';
import { browser } from 'wxt/browser';
import { normalizeSettings } from '../../core/settings';
import { connectGmail, disconnectGmail, GmailHelperError, gmailAccessToken } from './google-local';
import { updateSettings, writeStorage } from '../storage';
import { STORAGE_KEYS as K } from '../storage-keys';
import { authorizeMicrosoft, MicrosoftAuthError, refreshMicrosoft, type MicrosoftTokens } from './microsoft';

interface StoredTokens extends MicrosoftTokens {
  clientId: string;
  revision: string;
}

type TokenStore = Record<string, StoredTokens>;

async function loadAccountState() {
  const { settings, tokens, oauthReconnect } = await browser.storage.local.get([K.settings, K.tokens, K.oauthReconnect]);
  return {
    settings: normalizeSettings(settings),
    tokens: (tokens as TokenStore | undefined) ?? {},
    reconnect: new Set((oauthReconnect as string[] | undefined) ?? []),
  };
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

export async function connectMicrosoft(clientId: string, accountId?: string): Promise<string> {
  const { settings } = await loadAccountState();
  const existing = settings.accounts.find((account) => account.accountId === accountId && account.provider === 'microsoft');
  if (accountId && !existing) throw new Error('This Microsoft account is no longer connected.');
  const { account, tokens: newTokens } = await authorizeMicrosoft(clientId, true, existing);
  await writeStorage(async () => {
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
    await writeStorage(async () => {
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
  await writeStorage(async () => {
    const { settings, tokens, reconnect } = await loadAccountState();
    if (!STORE_BUILD && settings.accounts.some((account) => account.accountId === accountId && account.provider === 'google')) {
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
  if (!STORE_BUILD && account?.provider === 'google') {
    if (reconnect.has(accountId)) throw new Error('Reconnect Gmail in Downlink Settings.');
    const pending = googleRenewals.get(accountId);
    if (pending) return pending;
    const renewal = gmailAccessToken(accountId).catch(async (error: unknown) => {
      if (error instanceof GmailHelperError && error.requiresSignIn) {
        await writeStorage(async () => {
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
        return writeStorage(async () => {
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
    return writeStorage(async () => {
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
