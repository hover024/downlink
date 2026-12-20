import { STORE_BUILD } from '../core/store-build';
import { GARMIN_ORIGIN, GARMIN_TOKEN_PATH } from '../fitness/garmin-config';

const PROTECTED_HOSTS = [
  'microsoft.com', 'office.com', 'office365.com', 'googleapis.com',
  'api.github.com', ...(STORE_BUILD ? [] : [new URL(GARMIN_ORIGIN).hostname, 'wikimedia.org']),
];

export function readOnlyFetch(fetchImpl: typeof fetch): typeof fetch {
  return async (input, init) => {
    const request = input instanceof Request ? input : undefined;
    const url = new URL(request?.url ?? String(input));
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    if (!PROTECTED_HOSTS.some((domain) => host === domain || host.endsWith('.' + domain))) return fetchImpl(input, init);

    const methods = [request?.method, init?.method].flatMap((method) => method?.toUpperCase() ?? []);
    const garminExchange = !STORE_BUILD && url.origin === GARMIN_ORIGIN && url.pathname === GARMIN_TOKEN_PATH
      && !url.search && !url.hash && !url.username && !url.password && methods.at(-1) === 'POST'
      && methods.every((method) => method === 'POST' || method === 'GET');
    if (garminExchange) return fetchImpl(input, { ...init, method: 'POST', redirect: 'error' });
    if (methods.some((method) => method !== 'GET')) {
      throw new Error('Downlink only allows GET requests to provider data APIs.');
    }
    return fetchImpl(input, { ...init, method: 'GET', redirect: 'error' });
  };
}
