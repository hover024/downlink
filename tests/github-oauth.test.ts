import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requireSiteAccess } from '../src/lib/data-consent';
import { handleGithubMessage, getGithubAccessToken } from '../src/lib/oauth/github-account';
import { renewGithubToken } from '../src/lib/oauth/github-device';
import type { GithubConnectionStatus, GithubMessage } from '../src/lib/oauth/github-messages';

const fake = vi.hoisted(() => {
  const makeStorage = () => ({
    values: {} as Record<string, unknown>,
    async get(key: string) { return { [key]: structuredClone(this.values[key]) }; },
    async set(values: Record<string, unknown>) { Object.assign(this.values, structuredClone(values)); },
    async remove(key: string) { delete this.values[key]; },
  });
  return { local: makeStorage(), session: makeStorage(), clearBrief: vi.fn(async () => undefined) };
});

vi.mock('wxt/browser', () => ({ browser: { storage: { local: fake.local, session: fake.session } } }));
vi.mock('../src/lib/data-consent', () => ({
  requireDataPermissions: vi.fn(async () => undefined), requireSiteAccess: vi.fn(async () => undefined),
}));
vi.mock('../src/lib/oauth/accounts', () => ({ clearAccountBrief: fake.clearBrief, dropExpiredGithubBriefData: fake.clearBrief }));

const CLIENT = 'FixturePublicClientId';
const CODE = {
  device_code: 'fixture-device-code', user_code: 'DEMO-1234', verification_uri: 'https://github.com/login/device',
  expires_in: 900, interval: 5,
};
const TOKEN = {
  access_token: 'fixture-access', token_type: 'bearer', scope: 'notifications', expires_in: 3600, refresh_token: 'fixture-refresh',
};
let now: number;
const fetchMock = vi.fn<typeof fetch>();

function message(command: GithubMessage): Promise<GithubConnectionStatus> {
  return new Promise((resolve, reject) => {
    handleGithubMessage(command, undefined, (response) => {
      const data = response as GithubConnectionStatus | { error: string };
      if ('error' in data) reject(new Error(data.error));
      else resolve(data);
    });
  });
}

beforeEach(() => {
  fake.local.values = {};
  fake.session.values = {};
  fake.clearBrief.mockClear();
  now = 100_000;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('GitHub device flow', () => {
  it('keeps device codes and tokens out of settings replies and respects slow_down in concurrent tabs', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(CODE))
      .mockResolvedValueOnce(Response.json({ error: 'slow_down', interval: 10 }))
      .mockResolvedValueOnce(Response.json(TOKEN));
    const start = await message({ type: 'github-start', clientId: CLIENT });
    expect(start.attempt).toMatchObject({ userCode: CODE.user_code, nextPollAt: 105_000 });
    expect(JSON.stringify(start)).not.toContain(CODE.device_code);
    const [url, options] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://github.com/login/device/code');
    expect(options).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'error' });
    expect(Object.fromEntries(options!.body as URLSearchParams)).toEqual({ client_id: CLIENT, scope: 'notifications' });

    const poll = { type: 'github-poll', attemptId: start.attempt!.id } as const;
    await message(poll);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    now += 5_000;
    expect((await Promise.all([message(poll), message(poll)])).map((reply) => reply.attempt?.nextPollAt)).toEqual([115_000, 115_000]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    now += 10_000;
    const connected = await message(poll);
    expect(connected).toMatchObject({ connected: true, attempt: undefined });
    expect(JSON.stringify(connected)).not.toContain(TOKEN.access_token);
    expect(await getGithubAccessToken()).toBe(TOKEN.access_token);
    await message({ type: 'github-disconnect' });
    await expect(getGithubAccessToken()).rejects.toThrow('Reconnect GitHub');
    expect(fake.clearBrief).toHaveBeenCalledTimes(2);
    expect(fake.session.values).toEqual({});
    expect(fake.local.values).toEqual({});
  });

  it('does not contact GitHub for a cancelled or expired device code', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(CODE)).mockResolvedValueOnce(Response.json(CODE));
    const reply = await message({ type: 'github-start', clientId: CLIENT });
    await message({ type: 'github-cancel', attemptId: reply.attempt!.id });
    now += 10_000;
    expect((await message({ type: 'github-poll', attemptId: reply.attempt!.id })).attempt).toBeUndefined();
    const second = await message({ type: 'github-start', clientId: CLIENT });
    now += 900_000;
    expect((await message({ type: 'github-poll', attemptId: second.attempt!.id })).attempt).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('reports revoked browser access while preserving the GitHub account', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(CODE)).mockResolvedValueOnce(Response.json(TOKEN));
    const start = await message({ type: 'github-start', clientId: CLIENT });
    now += 5_000;
    await message({ type: 'github-poll', attemptId: start.attempt!.id });
    vi.mocked(requireSiteAccess).mockRejectedValueOnce(new Error('Host access revoked'));
    await expect(message({ type: 'github-status' })).resolves.toMatchObject({ connected: true, accessGranted: false });
    await expect(message({ type: 'github-status' })).resolves.toMatchObject({ connected: true, accessGranted: true });
    await expect(getGithubAccessToken()).resolves.toBe(TOKEN.access_token);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('refreshes without a client secret and rejects broader grants', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(TOKEN))
      .mockResolvedValueOnce(Response.json({ ...TOKEN, scope: 'notifications,repo' }));
    await expect(renewGithubToken(CLIENT, 'fixture-old-refresh', fetchMock)).resolves.toMatchObject({ refreshToken: TOKEN.refresh_token });
    const [, options] = fetchMock.mock.calls[0]!;
    expect(Object.fromEntries(options!.body as URLSearchParams)).toEqual({
      client_id: CLIENT, grant_type: 'refresh_token', refresh_token: 'fixture-old-refresh',
    });
    await expect(renewGithubToken(CLIENT, 'fixture-old-refresh', fetchMock)).rejects.toThrow('unexpected permissions');
  });
});
