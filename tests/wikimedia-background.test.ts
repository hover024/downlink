import { afterEach, describe, expect, it, vi } from 'vitest';
import { backgroundTheme } from '../src/core/background-theme';
import type { BriefResult } from '../src/core/types';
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
const brief: BriefResult = {
  generatedAt: `${day}T08:00:00Z`, document: { headline: 'Fixture', sections: [] }, items: [], groups: [], errors: [],
};
const picture = () => new Response(new Uint8Array([255, 216, 255]), { headers: { 'content-type': 'image/jpeg' } });
const category = (call: [RequestInfo | URL, RequestInit?] | undefined) =>
  new URL(String(call?.[0])).searchParams.get('gcmtitle');

afterEach(() => vi.restoreAllMocks());

describe('Wikimedia daily background', () => {
  it('uses only allowlisted model themes from a successful brief for today', () => {
    const themed = { ...brief, photoTheme: 'mist' };
    expect(backgroundTheme(themed, day, 'UTC')).toBe('mist');
    expect(backgroundTheme(themed, '2026-12-21', 'UTC')).toBeUndefined();
    expect(backgroundTheme({ ...themed, document: null }, day, 'UTC')).toBeUndefined();
    const untrusted = { ...brief, photoTheme: 'private fixture text' };
    expect(backgroundTheme(untrusted, day, 'UTC')).toBeUndefined();
    expect(backgroundTheme(brief, day, 'UTC')).toBeUndefined();
  });

  it('filters licenses and image origins, avoids yesterday’s photo and downloads anonymously', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ query: { pages: [
        page('previous'), page('unclear', 'unknown'), page('external', 'CC BY 4.0', 'https://example.invalid'), page('new'),
      ] } }))
      .mockResolvedValueOnce(picture());
    const photo = await findBackgroundPhoto(readOnlyFetch(fetchImpl), 'night', {
      files: [`${COMMONS}/wiki/File:previous.jpg`], places: ['Hong Kong'],
    });
    expect(photo).toEqual({
      place: 'Singapore',
      title: 'new', author: 'Fixture photographer', fileUrl: `${COMMONS}/wiki/File:new.jpg`,
      license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', image: 'data:image/jpeg;base64,/9j/',
    });
    const [, init] = fetchImpl.mock.calls[0]!;
    expect(category(fetchImpl.mock.calls[0])).toBe('Category:Night in Singapore');
    expect(init).toMatchObject({ method: 'GET', credentials: 'omit', redirect: 'error' });
    expect(fetchImpl.mock.calls[1]?.[1]).toMatchObject({ method: 'GET', credentials: 'omit', redirect: 'error' });
  });

  it('chooses a different random place, skipping locations recently shown', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ query: { pages: [page('daily')] } }))
      .mockResolvedValueOnce(picture());
    await expect(findBackgroundPhoto(fetchImpl, undefined, { places: ['Iceland', 'Norway'], files: [] }))
      .resolves.toMatchObject({ title: 'daily', place: 'Canada' });
    expect(category(fetchImpl.mock.calls[0])).toBe('Category:Featured pictures of landscapes in Canada');
  });

  it('tries another place if a themed photo cannot be downloaded', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ query: { pages: [page('france')] } }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ query: { pages: [page('switzerland')] } }))
      .mockResolvedValueOnce(picture());
    await expect(findBackgroundPhoto(fetchImpl, 'mist', { places: [], files: [] }))
      .resolves.toMatchObject({ title: 'switzerland', place: 'Switzerland' });
  });

  it.each([COMMONS, COMMONS_UPLOAD, COMMONS_THUMBNAILS])('enforces GET for %s', async (origin) => {
    const fetchImpl = vi.fn<typeof fetch>();
    await expect(readOnlyFetch(fetchImpl)(origin, { method: 'POST' })).rejects.toThrow('only allows GET');
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
