import type { SourceContext } from '../core/types';
import { GRAPH_ORIGIN } from '../lib/oauth/microsoft-config';
import { readOnlyFetch } from '../lib/read-only-fetch';

type HeadersMap = Record<string, string>;

interface Page<T> {
  value: T[];
  '@odata.nextLink'?: string;
}

export function graphPath(path: string, query: Record<string, string>): string {
  return `/v1.0${path}?${new URLSearchParams(query)}`;
}

function retryDelay(value: string | null): number {
  if (!value) return 1000;
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? 1000 : Math.max(0, date - Date.now());
}

async function waitForRetry(delay: number, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  // setTimeout clamps very large values to 1 ms. Never retry early in that case.
  if (delay > 2_147_483_647) throw new Error('Microsoft Graph asked Downlink to retry much later.');
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, delay);
    function abort() {
      clearTimeout(timer);
      reject(signal?.reason);
    }
    signal?.addEventListener('abort', abort, { once: true });
  });
}

export function microsoftGraph(ctx: SourceContext, accountId: string) {
  if (!accountId || !ctx.getAccessToken) throw new Error('Select a connected Microsoft account in Settings.');
  const getAccessToken = ctx.getAccessToken;
  const tenant = ctx.accounts?.find((account) => account.accountId === accountId)?.tenantId;
  const request = readOnlyFetch(ctx.fetch);

  async function get<T>(path: string, headers: HeadersMap = {}): Promise<T> {
    const url = new URL(path, GRAPH_ORIGIN);
    // Pagination URLs are supplied by Graph. Follow only HTTPS Graph v1.0 URLs.
    if (url.origin !== GRAPH_ORIGIN || !url.pathname.startsWith('/v1.0/') || url.username || url.password) {
      throw new Error('Invalid Microsoft Graph URL.');
    }
    ctx.signal?.throwIfAborted();
    let token = await getAccessToken(accountId);
    let renewed = false;
    let retried = false;
    while (true) {
      ctx.signal?.throwIfAborted();
      const response = await request(url, {
        method: 'GET', headers: { ...headers, Authorization: `Bearer ${token}` },
        credentials: 'omit', signal: ctx.signal,
      });
      if (response.ok) return await response.json() as T;
      if (response.status === 401 && !renewed) {
        renewed = true;
        token = await getAccessToken(accountId, token);
      } else if (response.status === 429 && !retried) {
        retried = true;
        await waitForRetry(retryDelay(response.headers.get('Retry-After')), ctx.signal);
      } else if (response.status === 401) {
        throw new Error('Microsoft Graph rejected the renewed token. Reconnect your account in Settings.');
      } else if (response.status === 403) {
        throw new Error(`Microsoft Graph denied access. Reconnect your account or ask your tenant administrator for consent${tenant ? ` (${tenant})` : ''}.`);
      } else if (response.status === 429) {
        throw new Error('Microsoft Graph is throttling requests. Try again later.');
      } else {
        throw new Error(`Microsoft Graph request failed (HTTP ${response.status}).`);
      }
    }
  }

  async function* pages<T>(first: string, limit: number, headers?: HeadersMap): AsyncGenerator<T[]> {
    let path: string | undefined = first;
    const seen = new Set<string>();
    while (path && seen.size < limit && !seen.has(path)) {
      seen.add(path);
      const response: Page<T> = await get<Page<T>>(path, headers);
      yield response.value;
      path = response['@odata.nextLink'];
    }
  }

  return { get, pages };
}

export function boundedInt(value: number, fallback: number, max: number): number {
  return Number.isFinite(value) && value >= 1 ? Math.min(max, Math.floor(value)) : fallback;
}

export function httpsLink(value?: string | null): string | undefined {
  if (!value) return;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch {
    // Malformed links are displayed as text instead.
  }
}
