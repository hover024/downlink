import { describe, expect, it, vi } from 'vitest';
import { backgroundTheme } from '../src/core/background-theme';
import type { BriefItem, BriefResult } from '../src/core/types';
import { readOnlyFetch } from '../src/lib/read-only-fetch';
import { COMMONS, COMMONS_THUMBNAILS, COMMONS_UPLOAD, findBackgroundPhoto } from '../src/lib/wikimedia-background';

function page(name: string, license = 'CC BY 4.0', host = COMMONS_THUMBNAILS) {
  return {
    title: `File:${name}.jpg`,
    imageinfo: [{
      thumburl: `${host}/wikipedia/commons/thumb/${name}.jpg`,
      descriptionurl: `${COMMONS}/wiki/File:${name}.jpg`,
      mime: 'image/jpeg', width: 1800, height: 1000,
      extmetadata: {
        Artist: { value: '<a href="https://example.invalid/">Fixture photographer</a>' },
        LicenseShortName: { value: license },
        LicenseUrl: { value: 'https://creativecommons.org/licenses/by/4.0/' },
      },
    }],
  };
}

const day = '2026-12-20';
const brief = (items: BriefItem[]): BriefResult => ({
  generatedAt: `${day}T08:00:00Z`, document: null, items, groups: [], errors: [],
});

describe('Wikimedia daily background', () => {
  it('uses only generic topics derived from the current brief', () => {
    const article: BriefItem = { id: 'fixture', sourceId: 'rss', kind: 'article', title: 'Private fixture title' };
    expect(backgroundTheme(brief([article]), day, 'UTC')).toBe('news');
    expect(backgroundTheme(brief([article]), '2026-12-21', 'UTC')).toBeUndefined();
    expect(backgroundTheme(brief([{ ...article, kind: 'weather', meta: { rainChanceMaxPct: 90 } }]), day, 'UTC')).toBe('rain');
    expect(backgroundTheme(brief(Array.from({ length: 3 }, () => ({ ...article, kind: 'event' }))), day, 'UTC')).toBe('agenda');
  });

  it('filters licenses and image origins, avoids yesterday’s photo and downloads anonymously', async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ query: { pages: [
        page('previous'), page('unclear', 'unknown'), page('external', 'CC BY 4.0', 'https://example.invalid'), page('new'),
      ] } }))
      .mockResolvedValueOnce(new Response(new Uint8Array([255, 216, 255]), { headers: { 'content-type': 'image/jpeg' } }));
    const photo = await findBackgroundPhoto(readOnlyFetch(fetchImpl), day, 'news', [`${COMMONS}/wiki/File:previous.jpg`]);
    expect(photo).toEqual({
      title: 'new', author: 'Fixture photographer', fileUrl: `${COMMONS}/wiki/File:new.jpg`,
      license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', image: 'data:image/jpeg;base64,/9j/',
    });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(new URL(String(url)).searchParams.get('gcmtitle')).toBe('Category:Night cityscapes');
    expect(init).toMatchObject({ method: 'GET', credentials: 'omit', redirect: 'error' });
    expect(fetchImpl.mock.calls[1]?.[1]).toMatchObject({ method: 'GET', credentials: 'omit', redirect: 'error' });
  });

  it('starts with the Commons Picture of the Day when the brief has no theme', async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ expandtemplates: { wikitext: 'daily.jpg' } }))
      .mockResolvedValueOnce(Response.json({ query: { pages: [page('daily')] } }))
      .mockResolvedValueOnce(new Response('fixture', { headers: { 'content-type': 'image/jpeg' } }));
    await expect(findBackgroundPhoto(fetchImpl, day, undefined, [])).resolves.toMatchObject({ title: 'daily' });
    expect(new URL(String(fetchImpl.mock.calls[0]?.[0])).searchParams.get('text')).toBe(`{{Potd/${day}}}`);
  });

  it.each([COMMONS, COMMONS_UPLOAD, COMMONS_THUMBNAILS])('enforces GET for %s', async (origin) => {
    const fetchImpl = vi.fn<typeof fetch>();
    await expect(readOnlyFetch(fetchImpl)(origin, { method: 'POST' })).rejects.toThrow('only allows GET');
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
