import { GITHUB_API } from './oauth/github-config';
import { GRAPH_ORIGIN } from './oauth/microsoft-config';
import { COMMONS, COMMONS_THUMBNAILS, COMMONS_UPLOAD } from './wikimedia-background';

const PROTECTED_HOSTS = new Set([
  new URL(GRAPH_ORIGIN).hostname, 'gmail.googleapis.com', 'www.googleapis.com', new URL(GITHUB_API).hostname,
  new URL(COMMONS).hostname, new URL(COMMONS_UPLOAD).hostname, new URL(COMMONS_THUMBNAILS).hostname,
]);

export function readOnlyFetch(fetchImpl: typeof fetch): typeof fetch {
  return async (input, init) => {
    const request = input instanceof Request ? input : undefined;
    const url = new URL(request?.url ?? String(input));
    if (!PROTECTED_HOSTS.has(url.hostname)) return fetchImpl(input, init);

    if ([request?.method, init?.method].some((method) => method && method.toUpperCase() !== 'GET')) {
      throw new Error('Downlink only allows GET requests to provider data APIs.');
    }
    return fetchImpl(input, { ...init, method: 'GET', redirect: 'error' });
  };
}
