import { DomUtils, parseDocument } from 'htmlparser2';
import type { BackgroundTheme } from '../core/background-theme';

export const COMMONS = 'https://commons.wikimedia.org';
export const COMMONS_UPLOAD = 'https://upload.wikimedia.org';
export const COMMONS_THUMBNAILS = 'https://thumb.wikimedia.org';
export const BACKGROUND_ORIGINS = [`${COMMONS}/*`, `${COMMONS_UPLOAD}/*`, `${COMMONS_THUMBNAILS}/*`];
const MAX_IMAGE_BYTES = 2_500_000;
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const CATEGORIES: Record<BackgroundTheme, string> = {
  rain: 'Forests in fog',
  agenda: 'Featured pictures of cityscapes',
  news: 'Night cityscapes',
  clear: 'Featured pictures of Yosemite National Park',
};

interface PhotoCredit {
  title: string;
  author: string;
  fileUrl: string;
  license: string;
  licenseUrl?: string;
}

interface RemotePhoto extends PhotoCredit {
  imageUrl: string;
}

export interface BackgroundPhoto extends PhotoCredit {
  image: string;
}

interface ImageInfo {
  thumburl?: string;
  descriptionurl?: string;
  mime?: string;
  width?: number;
  height?: number;
  extmetadata?: { [key: string]: { value?: string } | undefined };
}

interface CommonsResponse {
  error?: unknown;
  expandtemplates?: { wikitext?: string };
  query?: { pages?: { title?: string; index?: number; imageinfo?: ImageInfo[] }[] };
}

const IMAGE_INFO = {
  prop: 'imageinfo',
  iiprop: 'url|size|mime|extmetadata',
  iiurlwidth: '1280',
  iiextmetadatafilter: 'Artist|Attribution|LicenseShortName|LicenseUrl',
};

function text(value?: string): string {
  return value ? DomUtils.textContent(parseDocument(value)).replace(/\s+/g, ' ').trim().slice(0, 240) : '';
}

function atOrigin(value: string | undefined, origin: string, prefix: string): string | undefined {
  if (!value) return;
  try {
    const url = new URL(value);
    if (url.origin === origin && !url.username && !url.password && url.pathname.startsWith(prefix)) return url.href;
  } catch {
    return undefined;
  }
}

function asPhoto(title: string, info: ImageInfo | undefined): RemotePhoto | undefined {
  if (!info || !IMAGE_TYPES.has(info.mime ?? '') || !info.width || !info.height
    || info.width < 1200 || info.width / info.height < 1.35) return;
  const imageUrl = atOrigin(info.thumburl, COMMONS_THUMBNAILS, '/wikipedia/commons/')
    ?? atOrigin(info.thumburl, COMMONS_UPLOAD, '/wikipedia/commons/');
  const fileUrl = atOrigin(info.descriptionurl, COMMONS, '/wiki/File:');
  const license = text(info.extmetadata?.LicenseShortName?.value);
  const licenseUrl = atOrigin(info.extmetadata?.LicenseUrl?.value, 'https://creativecommons.org', '/');
  const author = text(info.extmetadata?.Attribution?.value ?? info.extmetadata?.Artist?.value);
  const cc = /^CC BY(?:-SA)? [\d.]+$/i.test(license) && licenseUrl?.includes('/licenses/');
  const publicDomain = /^(?:CC0|public domain|PD)(?:\b|$)/i.test(license);
  if (!imageUrl || !fileUrl || !(cc || publicDomain) || (cc && !author)) return;
  return { title: title.replace(/^File:/, '').replace(/\.[a-z]+$/i, ''), author, fileUrl, imageUrl, license, licenseUrl };
}

async function query(fetchImpl: typeof fetch, params: Record<string, string>, signal: AbortSignal): Promise<CommonsResponse> {
  const url = new URL('/w/api.php', COMMONS);
  url.search = new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', ...params }).toString();
  const response = await fetchImpl(url, {
    credentials: 'omit', referrerPolicy: 'no-referrer', signal,
    headers: { 'Api-User-Agent': 'Downlink/0.2 (https://github.com/hover024/downlink)' },
  });
  if (!response.ok) throw new Error(`Wikimedia Commons returned HTTP ${response.status}.`);
  const body = await response.json() as CommonsResponse;
  if (body.error) throw new Error('Wikimedia Commons could not look up a photo.');
  return body;
}

function photos(result: CommonsResponse): RemotePhoto[] {
  return (result.query?.pages ?? [])
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0) || (a.title ?? '').localeCompare(b.title ?? '', 'en'))
    .flatMap(({ title, imageinfo }) => {
      const photo = title && asPhoto(title, imageinfo?.[0]);
      return photo ? [photo] : [];
    });
}

async function categoryPhotos(fetchImpl: typeof fetch, theme: BackgroundTheme, signal: AbortSignal) {
  return photos(await query(fetchImpl, {
    action: 'query', generator: 'categorymembers', gcmnamespace: '6', gcmtype: 'file', gcmlimit: '16',
    gcmtitle: `Category:${CATEGORIES[theme]}`, ...IMAGE_INFO,
  }, signal));
}

async function pictureOfTheDay(fetchImpl: typeof fetch, day: string, signal: AbortSignal) {
  const result = await query(fetchImpl, { action: 'expandtemplates', text: `{{Potd/${day}}}`, prop: 'wikitext' }, signal);
  const name = result.expandtemplates?.wikitext?.trim();
  if (!name || name.length > 255 || /[{}<>|\n]/.test(name)) return [];
  return photos(await query(fetchImpl, { action: 'query', titles: `File:${name}`, ...IMAGE_INFO }, signal));
}

export async function findBackgroundPhoto(
  fetchImpl: typeof fetch, day: string, theme: BackgroundTheme | undefined, recent: readonly string[],
): Promise<BackgroundPhoto> {
  const signal = AbortSignal.timeout(15_000);
  const rotate = (candidates: RemotePhoto[]) => {
    const offset = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000) % (candidates.length || 1);
    const ranked = [...candidates.slice(offset), ...candidates.slice(0, offset)];
    return ranked.find(({ fileUrl }) => !recent.includes(fileUrl)) ?? ranked.find(({ fileUrl }) => fileUrl !== recent[0]);
  };
  const match = theme && rotate(await categoryPhotos(fetchImpl, theme, signal));
  const photo = match || rotate(await pictureOfTheDay(fetchImpl, day, signal))
    || (theme !== 'clear' && rotate(await categoryPhotos(fetchImpl, 'clear', signal)));
  if (!photo) throw new Error('No new landscape photo is available today.');

  const response = await fetchImpl(photo.imageUrl, { credentials: 'omit', referrerPolicy: 'no-referrer', signal });
  const mime = response.headers.get('content-type')?.split(';')[0] ?? '';
  if (!response.ok || !IMAGE_TYPES.has(mime) || Number(response.headers.get('content-length')) > MAX_IMAGE_BYTES) {
    throw new Error('The Wikimedia photo could not be downloaded.');
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) throw new Error('The Wikimedia photo could not be downloaded.');
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 16_384) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 16_384));
  }
  const { imageUrl: _imageUrl, ...credit } = photo;
  return { ...credit, image: `data:${mime};base64,${btoa(binary)}` };
}
