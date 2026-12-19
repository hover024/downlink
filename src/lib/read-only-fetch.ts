import { GITHUB_API } from './oauth/github-config';
import { GRAPH_ORIGIN } from './oauth/microsoft-config';

const PROTECTED_HOSTS = new Set([new URL(GRAPH_ORIGIN).hostname, 'gmail.googleapis.com', 'www.googleapis.com', new URL(GITHUB_API).hostname]);

export function readOnlyFetch(fetchImpl: typeof fetch): typeof fetch {
  return async (input, init) => {
    const request = input instanceof Request ? input : undefined;
    const url = new URL(request?.url ?? String(input));
    if (!PROTECTED_HOSTS.has(url.hostname)) return fetchImpl(input, init);

    if ([request?.method, init?.method].some((method) => method && method.toUpperCase() !== 'GET')) {
      throw new Error('Downlink only allows GET requests to Microsoft Graph, Google and GitHub APIs.');
    }
    return fetchImpl(input, { ...init, method: 'GET', redirect: 'error' });
  };
}
