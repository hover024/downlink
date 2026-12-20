import { describe, expect, it, vi } from 'vitest';
import { runPipeline } from '../src/core/pipeline';
import { defaultSettings } from '../src/core/settings';
import type { SourceInstance } from '../src/core/types';
import { parseFeed, rssSource } from '../src/sources/rss';

const feed = new URL('https://news.example.com/feeds/updates.xml');
const context = (fetch: typeof globalThis.fetch) => ({
  fetch,
  locale: 'en',
  now: new Date('2026-12-18T12:00:00Z'),
  timeZone: 'Europe/Warsaw',
});

describe('RSS and Atom', () => {
  it('orders recent RSS articles, strips markup, resolves links and removes duplicates', () => {
    const xml = `<?xml version="1.0"?>
      <rss version="2.0"><channel>
        <title>News</title>
        <item>
          <title>Older &amp; good</title>
          <guid isPermaLink="false">old-4</guid>
          <link>old-story</link>
          <pubDate>Wed, 16 Dec 2026 10:00:00 GMT</pubDate>
        </item>
        <item>
          <title>Headline</title>
          <link>/story</link>
          <guid isPermaLink="false">new-5</guid>
          <description><![CDATA[<p>A <b>story</b>.</p><script>hidden</script><img src="https://tracker.example.com/a">]]></description>
          <pubDate>Fri, 18 Dec 2026 08:00:00 GMT</pubDate>
        </item>
        <item><title>Same ID</title><link>/different-story</link><guid isPermaLink="false">new-5</guid></item>
        <item><title>Same link</title><link>https://news.example.com/story</link></item>
        <item><description>Undated &lt;b&gt;story&lt;/b&gt;</description></item>
      </channel></rss>`;

    expect(parseFeed(xml, feed, 8)).toEqual([
      { id: 'rss-2', sourceId: 'rss', kind: 'article', title: 'Headline', detail: 'A story.',
        start: '2026-12-18T08:00:00.000Z', url: 'https://news.example.com/story' },
      { id: 'rss-1', sourceId: 'rss', kind: 'article', title: 'Older & good', start: '2026-12-16T10:00:00.000Z',
        url: 'https://news.example.com/feeds/old-story' },
      { id: 'rss-3', sourceId: 'rss', kind: 'article', title: 'Undated story' },
    ]);
    expect(parseFeed(xml, feed, 1).map(({ title }) => title)).toEqual(['Headline']);
  });

  it('reads namespaced Atom entries, honoring text type, link relationship and XML base', () => {
    const xml = `<a:feed xmlns:a="http://www.w3.org/2005/Atom" xmlns:media="https://media.example.com/" xml:base="/articles/">
      <a:entry xml:base="2026/">
        <a:id>tag:news.example.com,2026:one</a:id>
        <media:title>Foreign title</media:title><a:title type="text">Read &lt;this&gt;</a:title>
        <a:link rel="self" href="entry.xml"/><a:link rel="enclosure" href="clip.mp3"/>
        <a:link rel="alternate" href="one"/>
        <a:updated>2026-12-18T10:30:00+01:00</a:updated>
        <a:summary type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml"><p>Visible <em>preview</em>.</p><script>hidden</script></div></a:summary>
      </a:entry>
      <a:entry>
        <a:id>tag:news.example.com,2026:two</a:id>
        <a:title type="html">&lt;b&gt;Two&lt;/b&gt;</a:title>
        <a:link href="javascript:alert(1)"/>
        <a:published>2026-12-16T00:00:00Z</a:published>
        <a:updated>2026-12-18T10:30:00Z</a:updated>
        <a:content src="https://news.example.com/external"/>
      </a:entry>
    </a:feed>`;

    expect(parseFeed(xml, feed, 8)).toEqual([
      { id: 'rss-1', sourceId: 'rss', kind: 'article', title: 'Read <this>', detail: 'Visible preview.',
        start: '2026-12-18T09:30:00.000Z', url: 'https://news.example.com/articles/2026/one' },
      { id: 'rss-2', sourceId: 'rss', kind: 'article', title: 'Two', start: '2026-12-16T00:00:00.000Z' },
    ]);
    expect(parseFeed('<feed xmlns="http://www.w3.org/2005/Atom"/>', feed, 8)).toEqual([]);
  });

  it('accepts a permalink GUID and caps returned headlines even with an excessive setting', () => {
    const entries = Array.from({ length: 270 }, (_, index) =>
      `<item><title>Headline ${index}</title><guid>https://example.com/${index}</guid>
       ${index === 269 ? '<pubDate>Fri, 18 Dec 2026 08:00:00 GMT</pubDate>' : ''}</item>`,
    );
    const items = parseFeed(`<rss><channel>${entries.join('')}</channel></rss>`, feed, 9999);
    expect(items).toHaveLength(25);
    expect(items[0]).toMatchObject({ title: 'Headline 0', url: 'https://example.com/0' });
    expect(items.some(({ title }) => title === 'Headline 269')).toBe(false);
  });

  it('accepts RDF feeds and mixed-case root names', () => {
    const rdf = '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/"><channel/>'
      + '<item><title>RDF headline</title><link>https://news.example.com/rdf</link></item></rdf:RDF>';
    expect(parseFeed(rdf, feed, 8)).toMatchObject([{ title: 'RDF headline', url: 'https://news.example.com/rdf' }]);
    expect(parseFeed('<RsS><channel><item><title>Headline</title></item></channel></RsS>', feed, 8)).toHaveLength(1);
  });

  it('rejects truncated XML and decodes each layer at most once', () => {
    expect(() => parseFeed('<rss><channel><item><title>Incomplete</title></item>', feed, 8)).toThrow('before a tag closed');
    const xml = '<rss><channel><item><title>A &amp;amp; B</title><description>Summary &amp;amp; example</description></item></channel></rss>';
    expect(parseFeed(xml, feed, 8)).toMatchObject([{ title: 'A &amp; B', detail: 'Summary &amp; example' }]);
  });

  it('rejects HTML responses, declarations and excessive XML depth', () => {
    expect(() => parseFeed('<html><title>Sign in</title></html>', feed, 4)).toThrow('not an RSS or Atom feed');
    expect(() => parseFeed('<!DOCTYPE rss SYSTEM "https://example.com/feed.dtd"><rss><channel/></rss>', feed, 4))
      .toThrow('declares a document type');
    expect(() => parseFeed(`<rss><channel>${'<x>'.repeat(70)}</channel></rss>`, feed, 4)).toThrow('nested too deeply');
  });
});

describe('RSS source integration', () => {
  const config = { url: feed.href, maxItems: 2 };

  it('declares only its feed host and makes a read-only request without credentials or redirects', async () => {
    const fetch = vi.fn(async () => new Response('<rss><channel><item><title>Headline</title></item></channel></rss>'));
    const { signal } = new AbortController();
    expect(rssSource.requiredOrigins?.(config)).toEqual(['https://news.example.com/*']);
    expect(rssSource.dataPermissions).toEqual({ collect: [], modelWhenFull: [] });
    expect(await rssSource.collect(config, { ...context(fetch), signal })).toHaveLength(1);
    expect(fetch).toHaveBeenCalledExactlyOnceWith(feed, expect.objectContaining({ method: 'GET', credentials: 'omit', redirect: 'error', signal }));
  });

  it.each([
    'http://news.example.com/feeds/rss', 'https://localhost/feed', 'https://192.168.1.1/rss',
    'https://user:pass@example.com/feed', 'https://machine.local/feed', 'https://[::1]/feed',
  ])('does not request access to a non-public HTTPS feed (%s)', async (url) => {
    const fetch = vi.fn();
    const invalid = { ...config, url };
    expect(() => rssSource.requiredOrigins?.(invalid)).toThrow('public HTTPS feed URL');
    await expect(rssSource.collect(invalid, context(fetch))).rejects.toThrow('public HTTPS feed URL');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('stops reading an oversized response even without a content-length header', async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new Uint8Array(512 * 1024 + 1)); },
      cancel,
    });
    const fetch = vi.fn(async () => new Response(body));
    await expect(rssSource.collect(config, context(fetch))).rejects.toThrow('exceeds 512 KB');
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('uses the XML encoding declaration when decoding the response', async () => {
    const content = '<?xml version="1.0" encoding="windows-1252"?><rss><channel><item><title>Café</title></item></channel></rss>';
    const bytes = Uint8Array.from(content, (character) => character.charCodeAt(0));
    const fetch = vi.fn(async () => new Response(bytes));
    expect(await rssSource.collect(config, context(fetch))).toMatchObject([{ title: 'Café' }]);
  });

  it('collects separately configured feeds without sharing article IDs', async () => {
    const feeds = ['https://first.example.com/feed', 'https://second.example.com/feed'];
    const instances: SourceInstance[] = feeds.map((url, index) => ({
      sourceId: rssSource.id, instanceId: `feed-${index}`, label: url, config: { url }, enabled: true, privacy: 'local',
    }));
    const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
      const { hostname } = new URL(input instanceof Request ? input.url : input);
      return new Response(`<rss><channel><item><title>${hostname}</title></item></channel></rss>`);
    });
    const brief = await runPipeline({ ...defaultSettings(), sources: instances }, {
      sources: { [rssSource.id]: rssSource }, providers: {}, fetch,
    });
    expect(brief.items).toMatchObject([
      { id: 'feed-0:rss-1', title: 'first.example.com' },
      { id: 'feed-1:rss-1', title: 'second.example.com' },
    ]);
  });
});
