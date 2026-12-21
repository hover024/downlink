import type { ProviderConfig } from './types';

export const OPENAI_API_BASE = 'https://api.openai.com/v1';
export const ANTHROPIC_API_BASE = 'https://api.anthropic.com';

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

export function modelBaseUrl(provider: ProviderConfig): string {
  const defaultUrl = provider.id === 'anthropic' ? ANTHROPIC_API_BASE : OPENAI_API_BASE;
  const url = new URL(provider.baseUrl?.trim() || defaultUrl);
  webHostPermission(url.href);
  if (url.search || url.hash) throw new Error('Use an API base URL without a query or fragment.');
  return url.href.replace(/\/+$/, '');
}

export function modelDestination(provider: ProviderConfig): string | undefined {
  try {
    return JSON.stringify([provider.id, modelBaseUrl(provider)]);
  } catch {
    return undefined;
  }
}

export function modelHostPermission(provider: ProviderConfig): string {
  return webHostPermission(modelBaseUrl(provider));
}

export function modelKeyRequired(provider: ProviderConfig, keyOptional = false): boolean {
  return !keyOptional || modelDestination(provider) === JSON.stringify(['openai-compatible', OPENAI_API_BASE]);
}
