import { GITHUB_LOGIN, GITHUB_VERIFY } from './github-config';

const TOKEN_URL = `${GITHUB_LOGIN}/login/oauth/access_token`;
const GRANT = 'urn:ietf:params:oauth:grant-type:device_code';

export interface DeviceCode {
  deviceCode: string;
  userCode: string;
  expiresAt: number;
  intervalMs: number;
}

export interface GithubToken {
  accessToken: string;
  expiresAt?: number;
  refreshToken?: string;
}

export class GithubDeviceError extends Error {
  constructor(message: string, readonly reconnect = false) { super(message); }
}

function isNonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function seconds(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

async function post(fetchImpl: typeof fetch, url: string, fields: Record<string, string>) {
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { accept: 'application/json' },
    body: new URLSearchParams(fields),
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(12_000),
  });
  const body: unknown = await response.json().catch(() => undefined);
  if (!body || typeof body !== 'object') throw new GithubDeviceError(`GitHub returned an invalid OAuth response (${response.status}).`);
  const data = body as Record<string, unknown>;
  if (!response.ok && !isNonEmpty(data.error)) throw new GithubDeviceError(`GitHub sign-in failed (HTTP ${response.status}).`);
  return data;
}

function parseToken(body: Record<string, unknown>, now: number): GithubToken {
  const scopes = typeof body.scope === 'string' ? body.scope.split(/[\s,]+/).filter(Boolean) : [];
  if (!scopes.includes('notifications') || scopes.some((scope) => scope !== 'notifications' && scope !== 'offline_access')) {
    throw new GithubDeviceError('GitHub returned unexpected permissions. Use an OAuth App that requests notifications only.', true);
  }
  if (!isNonEmpty(body.access_token) || typeof body.token_type !== 'string' || body.token_type.toLowerCase() !== 'bearer') {
    throw new GithubDeviceError('GitHub returned an invalid access token.', true);
  }
  const expires = seconds(body.expires_in);
  if (body.expires_in !== undefined && expires === undefined) throw new GithubDeviceError('GitHub returned an invalid token lifetime.', true);
  return {
    accessToken: body.access_token,
    expiresAt: expires === undefined ? undefined : now + expires * 1000,
    refreshToken: isNonEmpty(body.refresh_token) ? body.refresh_token : undefined,
  };
}

export async function beginDeviceCode(clientId: string, fetchImpl: typeof fetch, now = Date.now): Promise<DeviceCode> {
  if (!/^[A-Za-z0-9]{12,64}$/.test(clientId)) throw new GithubDeviceError('Enter the public Client ID of a GitHub OAuth App.');
  const body = await post(fetchImpl, `${GITHUB_LOGIN}/login/device/code`, { client_id: clientId, scope: 'notifications' });
  if (body.error === 'device_flow_disabled') throw new GithubDeviceError('Enable Device Flow in your GitHub OAuth App settings.');
  const expires = seconds(body.expires_in);
  const interval = seconds(body.interval);
  if (!isNonEmpty(body.device_code) || typeof body.user_code !== 'string' || !/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(body.user_code)
    || body.verification_uri !== GITHUB_VERIFY || !expires || !interval) {
    throw new GithubDeviceError('GitHub could not issue a sign-in code. Check your OAuth App Client ID and Device Flow setting.');
  }
  return {
    deviceCode: body.device_code,
    userCode: body.user_code,
    expiresAt: now() + expires * 1000,
    intervalMs: interval * 1000,
  };
}

type PollResult = { status: 'pending'; intervalMs: number } | { status: 'connected'; token: GithubToken };

export async function pollDeviceCode(clientId: string, code: DeviceCode, fetchImpl: typeof fetch, now = Date.now): Promise<PollResult> {
  const body = await post(fetchImpl, TOKEN_URL, { client_id: clientId, device_code: code.deviceCode, grant_type: GRANT });
  switch (body.error) {
    case 'authorization_pending': return { status: 'pending', intervalMs: code.intervalMs };
    case 'slow_down': return { status: 'pending', intervalMs: Math.max(code.intervalMs + 5000, (seconds(body.interval) ?? 0) * 1000) };
    case 'access_denied': throw new GithubDeviceError('GitHub sign-in was declined.', true);
    case 'expired_token': throw new GithubDeviceError('This GitHub sign-in code expired. Start again.', true);
    case undefined: return { status: 'connected', token: parseToken(body, now()) };
    default: throw new GithubDeviceError('GitHub could not complete sign-in. Start again and check your app settings.', true);
  }
}

export async function renewGithubToken(clientId: string, refreshToken: string, fetchImpl: typeof fetch, now = Date.now): Promise<GithubToken> {
  const body = await post(fetchImpl, TOKEN_URL, { client_id: clientId, grant_type: 'refresh_token', refresh_token: refreshToken });
  if (body.error === 'bad_refresh_token' || body.error === 'expired_token') {
    throw new GithubDeviceError('Reconnect GitHub in Downlink Settings.', true);
  }
  if (body.error) throw new GithubDeviceError('GitHub could not renew authorization. Try again.');
  return parseToken(body, now());
}
