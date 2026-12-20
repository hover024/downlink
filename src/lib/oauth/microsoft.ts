import { browser } from 'wxt/browser';
import type { Account } from '../../core/types';
import { GRAPH_ORIGIN, MICROSOFT_GRAPH_SCOPES, MICROSOFT_LOGIN_ORIGIN, MICROSOFT_SCOPES } from './microsoft-config';

const GUID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const SCOPE = MICROSOFT_SCOPES.join(' ');
const OIDC_SCOPES = new Set(['openid', 'profile', 'email', 'offline_access']);
const GRAPH_SCOPES = MICROSOFT_GRAPH_SCOPES.map((scope) => scope.toLowerCase());
const WRITABLE_SCOPE = /readwrite|write|send|manage|fullcontrol|delete/i;

export interface MicrosoftTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
}

interface TokenResponse {
  scope?: string;
  token_type?: string;
  access_token?: string;
  refresh_token?: string;
  id_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
  error_codes?: number[];
}

export class MicrosoftAuthError extends Error {
  constructor(message: string, readonly requiresSignIn = false) {
    super(message);
  }
}

function authError(body: TokenResponse, tenant: string, fallback: string): MicrosoftAuthError {
  const codes = (body.error_codes ?? []).map(String).concat(body.error_description?.match(/AADSTS\d+/g)?.map((code) => code.slice(6)) ?? []);
  if (codes.some((code) => ['65001', '90093', '90094'].includes(code)) || body.error === 'consent_required') {
    return new MicrosoftAuthError(`Reconnect your Microsoft account. Approval from the tenant administrator may be required (${tenant}).`, true);
  }
  if (codes.includes('9002326') || codes.includes('9002327')) {
    return new MicrosoftAuthError('Entra rejected the browser token exchange. Check the SPA platform and exact redirect URI in Entra.', true);
  }
  const requiresSignIn = ['invalid_grant', 'interaction_required', 'login_required', 'account_selection_required'].includes(body.error ?? '');
  return new MicrosoftAuthError(fallback, requiresSignIn);
}

function randomBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function randomValue(): string {
  return randomBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

function endpoint(tenant: string, action: 'authorize' | 'token'): URL {
  if (tenant !== 'organizations' && !GUID.test(tenant)) throw new Error('Invalid Microsoft tenant ID.');
  return new URL(`/${tenant}/oauth2/v2.0/${action}`, MICROSOFT_LOGIN_ORIGIN);
}

export function validateMicrosoftClientId(clientId: string): void {
  if (!GUID.test(clientId)) throw new Error('Enter the Application (client) ID from Microsoft Entra.');
}

async function exchange(tenant: string, fields: Record<string, string>): Promise<TokenResponse> {
  const response = await fetch(endpoint(tenant, 'token'), {
    method: 'POST',
    body: new URLSearchParams({ ...fields, scope: SCOPE }),
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as TokenResponse;
    throw authError(body, tenant, `Microsoft token request failed (HTTP ${response.status}).`);
  }
  return await response.json().catch(() => {
    throw new MicrosoftAuthError('Microsoft returned an invalid token response.');
  }) as TokenResponse;
}

function readTokens(body: TokenResponse, previousRefreshToken?: string): MicrosoftTokens {
  const scopes = new Set<string>();
  const graphPrefix = `${GRAPH_ORIGIN}/`;
  for (const rawScope of (body.scope ?? '').split(/\s+/).filter(Boolean)) {
    const scope = rawScope.toLowerCase().startsWith(graphPrefix) ? rawScope.slice(graphPrefix.length) : rawScope;
    const scopeName = scope.split('/').pop()!;
    if (WRITABLE_SCOPE.test(scope) || scopeName.toLowerCase() === '.default') {
      const label = /^[a-z0-9._-]{1,100}$/i.test(scopeName) ? ` "${scopeName}"` : '';
      throw new MicrosoftAuthError(`Microsoft returned an unexpected permission${label}. Downlink only accepts read-only permissions.`, true);
    }
    scopes.add(scope.toLowerCase());
  }
  if (!GRAPH_SCOPES.every((scope) => scopes.has(scope))) {
    throw new MicrosoftAuthError('Reconnect and grant the requested read-only permissions. Tenant administrator approval may be required.', true);
  }
  if (!body.access_token || body.token_type?.toLowerCase() !== 'bearer' ||
      typeof body.expires_in !== 'number' || !Number.isFinite(body.expires_in) || body.expires_in <= 0) {
    throw new MicrosoftAuthError('Microsoft returned an invalid token response.');
  }
  if ([...scopes].some((scope) => !OIDC_SCOPES.has(scope) && !GRAPH_SCOPES.includes(scope))) {
    console.warn('Microsoft returned an additional scope. Downlink only uses its configured read-only scopes.');
  }
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token ?? previousRefreshToken,
    expiresAt: Date.now() + body.expires_in * 1000,
  };
}

function readAccount(idToken: string | undefined, clientId: string, nonce: string): Account {
  // The token comes directly from Entra's HTTPS token endpoint in a code exchange.
  // OIDC Core §3.1.3.7 allows TLS server validation here. Check the ID token claims.
  const parts = idToken?.split('.');
  const header = parts?.[0];
  const encoded = parts?.[1];
  if (parts?.length !== 3 || !header || !encoded || !parts[2]) throw new MicrosoftAuthError('Microsoft did not return an ID token.');
  const jwtJson = (value: string): Record<string, unknown> => {
    try {
      const bytes = Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
      const data: unknown = JSON.parse(new TextDecoder().decode(bytes));
      if (data && typeof data === 'object' && !Array.isArray(data)) return data as Record<string, unknown>;
    } catch {
      // Do not surface parsing errors that can include token contents.
    }
    throw new MicrosoftAuthError('Microsoft returned an invalid account identity.');
  };
  const claims = jwtJson(encoded);
  const { tid, oid, preferred_username: username } = claims;
  if (jwtJson(header).alg !== 'RS256' || typeof tid !== 'string' || !GUID.test(tid) || typeof oid !== 'string' || !GUID.test(oid) ||
      claims.iss !== `${MICROSOFT_LOGIN_ORIGIN}/${tid}/v2.0` || claims.aud !== clientId || claims.nonce !== nonce ||
      typeof claims.exp !== 'number' || claims.exp <= Date.now() / 1000) {
    throw new MicrosoftAuthError('Microsoft returned an invalid account identity.');
  }
  return {
    accountId: `microsoft:${tid.toLowerCase()}:${oid.toLowerCase()}`,
    provider: 'microsoft',
    label: typeof username === 'string' && username ? username : (typeof claims.name === 'string' ? claims.name : 'Microsoft 365'),
    username: typeof username === 'string' ? username : undefined,
    tenantId: tid.toLowerCase(),
  };
}

export async function authorizeMicrosoft(clientId: string, interactive: boolean, existing?: Account) {
  validateMicrosoftClientId(clientId);
  const tenant = existing?.tenantId ?? 'organizations';
  const redirect = new URL(browser.identity.getRedirectURL());
  const state = randomValue();
  const nonce = randomValue();
  const verifier = randomValue();
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const url = endpoint(tenant, 'authorize');
  url.search = new URLSearchParams({
    client_id: clientId, response_type: 'code', response_mode: 'query',
    redirect_uri: redirect.href, scope: SCOPE,
    code_challenge_method: 'S256', code_challenge: randomBase64Url(new Uint8Array(digest)),
    prompt: interactive ? 'select_account' : 'none', state, nonce,
    ...(existing?.username ? { login_hint: existing.username } : {}),
  }).toString();

  const callback = await browser.identity.launchWebAuthFlow({
    url: url.href,
    interactive,
    ...(interactive ? {} : { abortOnLoadForNonInteractive: false, timeoutMsForNonInteractive: 10_000 }),
  }).catch(() => {
    throw new MicrosoftAuthError(interactive ? 'Microsoft sign-in did not complete.' : 'Microsoft silent sign-in did not complete.', !interactive);
  });
  if (!callback) throw new MicrosoftAuthError('Microsoft sign-in did not return a redirect.', !interactive);
  const result = new URL(callback);
  if (result.origin !== redirect.origin || result.pathname !== redirect.pathname || result.searchParams.get('state') !== state) {
    throw new MicrosoftAuthError('Microsoft sign-in returned an unexpected redirect or state.', !interactive);
  }
  const error = result.searchParams.get('error');
  if (error) {
    throw authError({ error, error_description: result.searchParams.get('error_description') ?? undefined },
      tenant, 'Microsoft sign-in was not completed. Reconnect in Settings.');
  }
  const code = result.searchParams.get('code');
  if (!code) throw new MicrosoftAuthError('Microsoft sign-in did not return an authorization code.', !interactive);

  const body = await exchange(tenant, {
    client_id: clientId, grant_type: 'authorization_code', code,
    redirect_uri: redirect.href, code_verifier: verifier,
  });
  const account = readAccount(body.id_token, clientId, nonce);
  if (existing && account.accountId !== existing.accountId) {
    throw new MicrosoftAuthError('Microsoft returned a different account. Sign in with the original account to reconnect.', true);
  }
  return { account, tokens: readTokens(body) };
}

export async function refreshMicrosoft(clientId: string, tenant: string, refreshToken: string): Promise<MicrosoftTokens> {
  const body = await exchange(tenant, { client_id: clientId, grant_type: 'refresh_token', refresh_token: refreshToken });
  return readTokens(body, refreshToken);
}
