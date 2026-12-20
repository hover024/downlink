import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultSettings, normalizeSettings } from '../src/core/settings';
import { modelDestination } from '../src/core/host-permissions';
import {
  connectMicrosoft, disconnectAccount, getAccessToken,
} from '../src/lib/oauth/accounts';
import { dropExpiredGithubBriefData, getBriefRevision, getGithubRevision, saveBriefForRevision, savePreferences } from '../src/lib/storage';
import type { BriefResult } from '../src/core/types';
import { MICROSOFT_SCOPES } from '../src/lib/oauth/microsoft-config';

const fake = vi.hoisted(() => ({
  db: {} as Record<string, unknown>,
  launch: vi.fn<(options: { url: string; interactive: boolean }) => Promise<string>>(),
  redirect: 'https://downlink-test.example/',
}));

vi.mock('wxt/browser', () => ({
  browser: {
    identity: { getRedirectURL: () => fake.redirect, launchWebAuthFlow: fake.launch },
    storage: {
      local: {
        get: async (keys: string | string[]) => Object.fromEntries(
          (typeof keys === 'string' ? [keys] : keys).map((key) => [key, structuredClone(fake.db[key])]),
        ),
        set: async (data: Record<string, unknown>) => Object.assign(fake.db, structuredClone(data)),
      },
    },
  },
}));

const clientId = '00000000-0000-4000-8000-000000000001';
const tenantA = '00000000-0000-4000-8000-000000000002';
const tenantB = '00000000-0000-4000-8000-000000000003';
const oid = '00000000-0000-4000-8000-000000000004';
const endpointOrigin = 'https://login.microsoftonline.com';
const accountId = `microsoft:${tenantA}:${oid}`;
const requiredScopes = 'User.Read Calendars.Read Mail.Read Chat.Read';
const encode = (data: object) => Buffer.from(JSON.stringify(data)).toString('base64url');

let tenant: string;
let nonce: string;
let sequence: number;
const tokenFetch = vi.fn<typeof fetch>();

function grant(extra: object = {}, claimOverrides: object = {}) {
  const claims = {
    aud: clientId, nonce, iss: `${endpointOrigin}/${tenant}/v2.0`, tid: tenant, oid,
    exp: Date.now() / 1000 + 300, preferred_username: 'dev@example.invalid',
    ...claimOverrides,
  };
  const idToken = `${encode({ alg: 'RS256' })}.${encode(claims)}.fixture`;
  return Response.json({
    access_token: `fixture-access-${++sequence}`,
    refresh_token: `fixture-refresh-${sequence}`,
    token_type: 'Bearer',
    expires_in: 3600,
    id_token: idToken,
    scope: 'https://graph.microsoft.com/User.Read https://graph.microsoft.com/Calendars.Read Mail.Read Chat.Read profile openid',
    ...extra,
  });
}

beforeEach(() => {
  fake.db = { settings: defaultSettings() };
  tenant = tenantA;
  sequence = 0;
  fake.launch.mockReset().mockImplementation(async ({ url }) => {
    const request = new URL(url);
    nonce = request.searchParams.get('nonce')!;
    const callback = new URL(fake.redirect);
    callback.searchParams.set('code', 'fixture-code');
    callback.searchParams.set('state', request.searchParams.get('state')!);
    return callback.href;
  });
  tokenFetch.mockReset().mockImplementation(async () => grant());
  vi.stubGlobal('fetch', tokenFetch);
});

afterEach(() => vi.unstubAllGlobals());

describe('Microsoft 365 OAuth', () => {
  it('pins the exact read-only scopes and OpenID Connect claims', () => {
    expect(MICROSOFT_SCOPES).toMatchInlineSnapshot(`
      [
        "openid",
        "profile",
        "offline_access",
        "User.Read",
        "Calendars.Read",
        "Mail.Read",
        "Chat.Read",
      ]
    `);
  });

  it('uses S256 PKCE and stores multitenant accounts and tokens separately', async () => {
    await connectMicrosoft(clientId);
    const url = new URL(fake.launch.mock.calls[0]![0].url);
    const [target, init] = tokenFetch.mock.calls[0]!;
    const body = init?.body as URLSearchParams;
    expect(url.pathname).toBe('/organizations/oauth2/v2.0/authorize');
    expect(url.searchParams.get('redirect_uri')).toBe(fake.redirect);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body.get('code_verifier')!));
    expect(url.searchParams.get('code_challenge')).toBe(Buffer.from(hash).toString('base64url'));
    expect(String(target)).toBe(`${endpointOrigin}/organizations/oauth2/v2.0/token`);
    expect(init).toMatchObject({ method: 'POST', redirect: 'error' });
    expect(body.get('client_secret')).toBeNull();

    tenant = tenantB;
    await connectMicrosoft(clientId);
    const settings = normalizeSettings(fake.db.settings);
    expect(settings.accounts.map((account) => account.tenantId)).toEqual([tenantA, tenantB]);
    expect(JSON.stringify(settings)).not.toContain('fixture-access');
    expect(JSON.stringify(settings)).not.toContain('fixture-refresh');
    expect(Object.keys(fake.db.tokens as object)).toHaveLength(2);
    await savePreferences(defaultSettings());
    expect(normalizeSettings(fake.db.settings).accounts).toHaveLength(2);
    expect(normalizeSettings(fake.db.settings).oauth.microsoftClientId).toBe(clientId);
    expect(Object.keys(fake.db.tokens as object)).toHaveLength(2);
    expect(await getAccessToken(accountId)).toBe('fixture-access-1');
  });

  it('clears the brief on changed preferences and refuses an older generation result', async () => {
    const snapshot = { generatedAt: '2026-12-15T07:30:00Z', document: null, items: [], groups: [], errors: [] };
    const before = getBriefRevision();
    await saveBriefForRevision(snapshot, before);
    expect(fake.db.brief).toEqual({ ...snapshot, cacheVersion: 1 });
    await savePreferences({ ...defaultSettings(), persona: 'New preferences' });
    await saveBriefForRevision(snapshot, before);
    expect(fake.db.brief).toBeNull();
    await saveBriefForRevision(snapshot, getBriefRevision());
    expect(fake.db.brief).toEqual({ ...snapshot, cacheVersion: 1 });
  });

  it('rejects a stale settings draft after another tab disables model sharing', async () => {
    const defaults = defaultSettings();
    const first = { ...defaults, modelConsent: true, modelBinding: modelDestination(defaults.provider) };
    const revision = await savePreferences(first);
    const staleDraft = { ...first, revision };
    await savePreferences({ ...staleDraft, modelConsent: false });
    await expect(savePreferences({ ...staleDraft, language: 'pl' })).rejects.toThrow('Reload saved settings');
    expect(normalizeSettings(fake.db.settings)).toMatchObject({ modelConsent: false, language: 'en', revision: revision + 1 });
  });

  it('evicts expired GitHub data and still commits healthy sources from the same refresh', async () => {
    const source = { sourceId: 'github-notifications', label: 'GitHub', instanceId: 'gh', enabled: true, privacy: 'full', config: {} } as const;
    const previous: BriefResult = {
      generatedAt: '2026-12-20T07:30:00Z', document: { headline: 'GitHub data', sections: [] }, errors: [],
      items: [{ id: 'gh:1', sourceId: source.sourceId, kind: 'message', title: 'Private review' }],
      groups: [{ instanceId: 'gh', label: 'GitHub', privacy: 'full', itemIds: ['gh:1'] }],
    };
    fake.db = { settings: { ...defaultSettings(), sources: [source] }, brief: previous };
    const revision = getBriefRevision();
    const accountRevision = getGithubRevision();
    await dropExpiredGithubBriefData();
    expect(fake.db.brief).toMatchObject({ document: null, items: [], groups: [] });
    expect(getBriefRevision()).toBe(revision);
    const healthy: BriefResult = {
      ...previous,
      items: [...previous.items, { id: 'local:1', sourceId: 'reminders', kind: 'reminder', title: 'Do something today' }],
      groups: [...previous.groups, { instanceId: 'local', label: 'Reminders', privacy: 'local', itemIds: ['local:1'] }],
    };
    const refresh = { attemptedAt: healthy.generatedAt, successfulAt: healthy.generatedAt, windowAt: 0, failures: 0, errors: [] };
    expect(await saveBriefForRevision(healthy, revision, { refresh, keepLastBrief: false, githubRevision: accountRevision })).toBe(true);
    expect(fake.db.brief).toMatchObject({
      document: null, items: [{ id: 'local:1' }], groups: [{ instanceId: 'local' }],
    });
  });

  it('rejects a mismatched OAuth state before exchanging any code', async () => {
    fake.launch.mockResolvedValueOnce(`${fake.redirect}?state=wrong&code=fixture-code`);
    await expect(connectMicrosoft(clientId)).rejects.toThrow('unexpected redirect or state');
    expect(tokenFetch).not.toHaveBeenCalled();
  });

  it.each([
    ['issuer', { iss: 'https://identity.example.invalid' }],
    ['audience', { aud: 'another-client' }],
    ['nonce', { nonce: 'another-sign-in' }],
    ['expiration', { exp: 1 }],
  ])('rejects a Microsoft response with an invalid %s before persisting it', async (_claim, claims) => {
    tokenFetch.mockImplementationOnce(async () => grant({}, claims));
    await expect(connectMicrosoft(clientId)).rejects.toThrow('Microsoft returned an invalid account identity.');
    expect(fake.db.tokens).toBeUndefined();
    expect(normalizeSettings(fake.db.settings).accounts).toEqual([]);
  });

  it('accepts the email OIDC scope without warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      tokenFetch.mockImplementationOnce(async () => grant({ scope: `${requiredScopes} openid profile offline_access email` }));
      await connectMicrosoft(clientId);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it.each([
    ['Mail.ReadWrite', 'Mail.ReadWrite'],
    ['Mail.Send', 'Mail.Send'],
    ['Sites.FULLCONTROL.All', 'Sites.FULLCONTROL.All'],
    ['https://graph.microsoft.com/.default', '.default'],
  ])('rejects %s and names the unexpected permission', async (scope, name) => {
    tokenFetch.mockImplementationOnce(async () => grant({ scope: `${requiredScopes} ${scope}` }));
    await expect(connectMicrosoft(clientId)).rejects.toThrow(`unexpected permission "${name}". Downlink only accepts read-only permissions.`);
    expect(fake.db.tokens).toBeUndefined();
  });

  it('requires reconnecting when Chat.Read is missing', async () => {
    tokenFetch.mockImplementationOnce(async () => grant({ scope: 'User.Read Calendars.Read Mail.Read openid' }));
    await expect(connectMicrosoft(clientId)).rejects.toThrow('Reconnect and grant');
    expect(fake.db.tokens).toBeUndefined();
  });

  it('accepts an unfamiliar read-only scope and warns without logging token data', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      tokenFetch.mockImplementationOnce(async () => grant({ scope: `${requiredScopes} Contacts.Read` }));
      await connectMicrosoft(clientId);
      expect(await getAccessToken(accountId)).toBe('fixture-access-1');
      expect(warn.mock.calls).toEqual([
        ['Microsoft returned an additional scope. Downlink only uses its configured read-only scopes.'],
      ]);
    } finally {
      warn.mockRestore();
    }
  });

  it('shares one forced refresh and never opens a sign-in window for it', async () => {
    await connectMicrosoft(clientId);
    const token = await getAccessToken(accountId);
    expect(await Promise.all([getAccessToken(accountId, token), getAccessToken(accountId, token)]))
      .toEqual(['fixture-access-2', 'fixture-access-2']);
    const [target, init] = tokenFetch.mock.calls[1]!;
    expect(String(target)).toBe(`${endpointOrigin}/${tenantA}/oauth2/v2.0/token`);
    expect((init?.body as URLSearchParams).get('grant_type')).toBe('refresh_token');
    expect(tokenFetch).toHaveBeenCalledTimes(2);
    expect(fake.launch).toHaveBeenCalledTimes(1);
  });

  it('tries prompt=none for the saved tenant and login hint after refresh expires', async () => {
    await connectMicrosoft(clientId);
    tokenFetch.mockResolvedValueOnce(Response.json({ error: 'invalid_grant' }, { status: 400 }));
    expect(await getAccessToken(accountId, 'fixture-access-1')).toBe('fixture-access-2');
    const silent = fake.launch.mock.calls[1]![0];
    expect(silent.interactive).toBe(false);
    const url = new URL(silent.url);
    expect(url.pathname).toBe(`/${tenantA}/oauth2/v2.0/authorize`);
    expect(url.searchParams.get('prompt')).toBe('none');
    expect(url.searchParams.get('login_hint')).toBe('dev@example.invalid');
  });

  it('marks a failed silent sign-in for reconnect and deletes tokens on disconnect', async () => {
    await connectMicrosoft(clientId);
    tokenFetch.mockResolvedValueOnce(Response.json({ error: 'invalid_grant' }, { status: 400 }));
    fake.launch.mockRejectedValueOnce(new Error('Login required'));
    await expect(getAccessToken(accountId, 'fixture-access-1')).rejects.toThrow('Reconnect');
    await expect(getAccessToken(accountId)).rejects.toThrow('Reconnect');
    expect(fake.db.oauthReconnect).toEqual([accountId]);
    expect(fake.launch.mock.calls.map(([options]) => options.interactive)).toEqual([true, false]);
    await disconnectAccount(accountId);
    expect(fake.db.tokens).toEqual({});
    expect(fake.db.oauthReconnect).toEqual([]);
    expect(normalizeSettings(fake.db.settings).accounts).toEqual([]);
  });
});
