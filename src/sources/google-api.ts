import type { SourceContext } from '../core/types';
import { GMAIL_ORIGIN, GOOGLE_CALENDAR_ORIGIN } from '../lib/oauth/google-config';

/** Each collection run shares a token and at most one retry after a Google 401. */
export async function googleGet(ctx: SourceContext, accountId: string): Promise<(url: URL) => Promise<Response>> {
  const account = ctx.accounts?.find((entry) => entry.provider === 'google' && entry.accountId === accountId);
  if (!account || !ctx.getAccessToken) throw new Error('Connect your Google account in Downlink Settings.');
  const getToken = ctx.getAccessToken;
  const token = await getToken(accountId);
  let renewed: Promise<string> | undefined;

  function get(url: URL, accessToken: string) {
    return ctx.fetch(url, {
      method: 'GET', headers: { Authorization: `Bearer ${accessToken}` },
      credentials: 'omit', redirect: 'error', signal: ctx.signal,
    });
  }

  return async (url) => {
    if (url.origin !== GMAIL_ORIGIN && url.origin !== GOOGLE_CALENDAR_ORIGIN) {
      throw new Error('Unexpected Google API origin.');
    }
    const current = renewed ? await renewed : token;
    const response = await get(url, current);
    if (response.status !== 401 || current !== token) return response;
    renewed ??= getToken(accountId, token);
    return get(url, await renewed);
  };
}
