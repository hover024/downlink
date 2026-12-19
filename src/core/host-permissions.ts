import type { ProviderSettings } from './settings';

const LOOPBACK_HOSTS = ['localhost', '127.0.0.1'];

export const optionalWebHosts = ['https://*/*', ...LOOPBACK_HOSTS.map((host) => `http://${host}/*`)];

export function webHostPermission(value: string): string {
  const url = new URL(value);
  if (url.username || url.password) throw new Error('Use a URL without embedded credentials.');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOOPBACK_HOSTS.includes(url.hostname))) {
    throw new Error('Use HTTPS or a local HTTP server on localhost or 127.0.0.1.');
  }
  // Firefox match patterns have no port. Fetch still uses the original URL.
  return `${url.protocol}//${url.hostname}/*`;
}

export function modelHostPermission(provider: ProviderSettings): string {
  const defaultUrl = provider.id === 'anthropic' ? 'https://api.anthropic.com' : 'https://api.openai.com';
  return webHostPermission(provider.baseUrl || defaultUrl);
}
