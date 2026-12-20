import { DomHandler, DomUtils, Parser } from 'htmlparser2';
import { webHostPermission } from '../core/host-permissions';
import type { BriefItem } from '../core/types';
import type { SourceIntegration } from './integration';

type Element = Parameters<typeof DomUtils.getAttributeValue>[0];

interface FeedConfig {
  [key: string]: string | number | undefined;
  url: string;
  maxItems: number;
}

const MAX_FEED_BYTES = 512 * 1024;
const MAX_ENTRIES = 250;
const DEFAULT_ITEMS = 8;
const MAX_ITEMS = 25;
const ATOM_NAMESPACE = 'http://www.w3.org/2005/Atom';
const HIDDEN_CONTENT = new Set(['script', 'style', 'template']);
const BLOCK_TAGS = new Set(['br', 'div', 'li', 'p', 'section']);

function publicHttpsUrl(value: string, base?: URL): URL | undefined {
  if (!value.trim() || value.length > 2048) return;
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    return;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return;

  const hostname = url.hostname.replace(/\.$/, '');
  if (!hostname.includes('.') || /^\d+(?:\.\d+){3}$/.test(hostname) ||
      hostname.endsWith('.localhost') || hostname.endsWith('.local')) return;
  return url;
}

function feedUrl(value: string): URL {
  const url = publicHttpsUrl(value);
  if (!url) throw new Error('Enter a public HTTPS feed URL without embedded credentials.');
  return url;
}

class FeedXml extends DomHandler {
  private positions: Parameters<DomHandler['onparserinit']>[0] | undefined;

  constructor(private readonly xml: string) { super(null, { xmlMode: true }); }

  override onparserinit(parser: Parameters<DomHandler['onparserinit']>[0]) {
    this.positions = parser;
    super.onparserinit(parser);
  }

  override onclosetag(_name?: string, implied?: boolean) {
    const end = this.positions?.endIndex ?? 0;
    if (implied && this.xml.slice(end - 1, end + 1) !== '/>') throw new Error('The feed XML ended before a tag closed.');
    super.onclosetag();
  }

  override onopentag(name: string, attributes: Record<string, string>) {
    if (this.tagStack.length > 64) throw new Error('The feed XML is nested too deeply.');
    super.onopentag(name, attributes);
  }

  override onprocessinginstruction(name: string, data: string) {
    if (name.toLowerCase() === '!doctype') throw new Error('The feed XML declares a document type.');
    super.onprocessinginstruction(name, data);
  }
}

function localName(name: string): string {
  return name.slice(name.lastIndexOf(':') + 1);
}

function plainHtml(value: string, decodeEntities = true): string {
  const parts: string[] = [];
  let hidden = 0;
  const parser = new Parser({
    onopentag(name) { if (HIDDEN_CONTENT.has(localName(name))) hidden++; },
    ontext(text) { if (!hidden) parts.push(text); },
    onclosetag(name) {
      if (HIDDEN_CONTENT.has(localName(name))) hidden--;
      if (!hidden && BLOCK_TAGS.has(localName(name))) parts.push(' ');
    },
  }, { decodeEntities });
  parser.end(value.slice(0, 16_384));
  return parts.join('');
}

function text(element?: Element): string {
  return element ? DomUtils.textContent(element).trim() : '';
}

function preview(element: Element | undefined, htmlByDefault: boolean, limit: number): string {
  if (!element) return '';
  const type = element.attribs.type;
  if (type && !htmlByDefault && type !== 'text' && type !== 'html' && type !== 'xhtml' && !type.startsWith('text/')) return '';
  const content = type === 'xhtml' || element.children.some(DomUtils.isTag)
    ? plainHtml(DomUtils.getInnerHTML(element, { xmlMode: true }))
    : type === 'html' || type === 'text/html' || htmlByDefault
      ? plainHtml(text(element), element.children.every((node) => node.type === 'cdata')) : text(element);
  return content.replace(/\s+/gu, ' ').trim().slice(0, limit);
}

function atomName(element: Element, parent: Element): boolean {
  const index = element.name.indexOf(':');
  const attribute = index < 0 ? 'xmlns' : `xmlns:${element.name.slice(0, index)}`;
  // The feed, entry and link can each declare or inherit the Atom namespace.
  for (let node: Element | undefined = element; node; node = node.parent && DomUtils.isTag(node.parent) ? node.parent : undefined) {
    const namespace = node.attribs[attribute];
    if (namespace !== undefined) return namespace === ATOM_NAMESPACE;
    if (node === parent) break;
  }
  // Some publishers omit the default namespace.
  return index < 0;
}

function itemLimit(value: number): number {
  const count = Number(value);
  return Number.isFinite(count) && count > 0 ? Math.min(MAX_ITEMS, Math.floor(count) || 1) : DEFAULT_ITEMS;
}

/** Parse a bounded RSS or Atom feed without opening any URL from its XML. */
export function parseFeed(xml: string, url: URL, maxItems: number): BriefItem[] {
  const handler = new FeedXml(xml);
  new Parser(handler, { xmlMode: true }).end(xml);
  const roots = handler.dom.filter(DomUtils.isTag);
  const root = roots[0];
  if (roots.length !== 1 || !root) throw new Error('The response is not an RSS or Atom feed.');
  const name = localName(root.name).toLowerCase();
  const atom = name === 'feed' && atomName(root, root);
  const rdf = name === 'rdf';
  const channel = atom || rdf ? root : name === 'rss' && root.children.find(
    (node): node is Element => DomUtils.isTag(node) && node.name.toLowerCase() === 'channel',
  );
  if (!channel) throw new Error('The response is not an RSS or Atom feed.');

  const seenIds = new Set<string>();
  const seenUrls = new Set<string>();
  const items: BriefItem[] = [];
  const fields = (element: Element, fieldName: string) => element.children.filter(
    (node): node is Element => DomUtils.isTag(node) &&
      (atom ? localName(node.name).toLowerCase() === fieldName.toLowerCase() && atomName(node, root)
        : node.name.toLowerCase() === fieldName.toLowerCase()),
  );
  for (const entry of fields(channel, atom ? 'entry' : 'item').slice(0, MAX_ENTRIES)) {
    const field = (name: string) => fields(entry, name)[0];
    const guid = field(atom ? 'id' : 'guid');
    const identifier = text(guid);
    const summary = field(atom ? 'summary' : 'description') ?? field(atom ? 'content' : 'content:encoded');
    const detail = preview(summary, !atom, 420);
    const title = preview(field('title'), false, 220) || detail.slice(0, 220);
    if (!title) continue;

    const base = [root, channel === root ? undefined : channel, entry].reduce<URL>(
      (previous, node) => publicHttpsUrl(node?.attribs['xml:base'] ?? '', previous) ?? previous, url,
    );
    const links = fields(entry, 'link').filter(({ attribs }) => !atom || !attribs.rel || attribs.rel === 'alternate');
    const article = links.map((link) => publicHttpsUrl(
      atom ? link.attribs.href ?? '' : text(link), publicHttpsUrl(link.attribs['xml:base'] ?? '', base) ?? base,
    )).find(Boolean) ?? (!atom && guid?.attribs.isPermaLink !== 'false' ? publicHttpsUrl(identifier) : undefined);
    const articleUrl = article?.href;
    if ((identifier && seenIds.has(identifier)) || (articleUrl && seenUrls.has(articleUrl))) continue;
    if (identifier) seenIds.add(identifier);
    if (articleUrl) seenUrls.add(articleUrl);

    const dates = atom ? ['published', 'updated'] : ['pubDate', 'dc:date'];
    const date = dates.map((name) => Date.parse(text(field(name)))).find(Number.isFinite);
    items.push({
      id: `rss-${items.length + 1}`,
      sourceId: 'rss',
      kind: 'article',
      title,
      ...(detail && detail !== title ? { detail } : {}),
      ...(articleUrl ? { url: articleUrl } : {}),
      ...(date === undefined ? {} : { start: new Date(date).toISOString() }),
    });
  }
  items.sort((left, right) => (right.start ?? '').localeCompare(left.start ?? ''));
  return items.slice(0, itemLimit(maxItems));
}

async function readFeed(response: Response, signal?: AbortSignal): Promise<string> {
  if (Number(response.headers.get('content-length')) > MAX_FEED_BYTES) {
    void response.body?.cancel().catch(() => undefined);
    throw new Error('The feed exceeds 512 KB.');
  }
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let finished = false;
  try {
    for (;;) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) {
        finished = true;
        break;
      }
      size += value.byteLength;
      if (size > MAX_FEED_BYTES) throw new Error('The feed exceeds 512 KB.');
      chunks.push(value);
    }
  } finally {
    if (!finished) void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  signal?.throwIfAborted();
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const label = body[0] === 0xff && body[1] === 0xfe ? 'utf-16le'
    : body[0] === 0xfe && body[1] === 0xff ? 'utf-16be'
      : /^\s*<\?xml[^?]*\bencoding=["']([^"']+)["']/i.exec(new TextDecoder().decode(body.subarray(0, 256)))?.[1];
  return new TextDecoder(label).decode(body);
}

export const rssSource: SourceIntegration<FeedConfig> = {
  id: 'rss',
  name: 'RSS / Atom feed',
  description: 'Recent headlines from a public RSS or Atom feed. Add one source per feed.',
  defaultPrivacy: 'full',
  dataPermissions: { collect: [], modelWhenFull: [] },
  defaultConfig: { url: '', maxItems: DEFAULT_ITEMS },
  settings: [
    { key: 'url', label: 'Feed URL', type: 'url', required: true, placeholder: 'https://example.com/feed.xml',
      help: 'Use the final public HTTPS URL, without redirects or sign-in.' },
    { key: 'maxItems', label: 'Maximum headlines', type: 'number', min: 1, max: MAX_ITEMS, step: 1 },
  ],
  requiredOrigins: ({ url }) => url ? [webHostPermission(feedUrl(url).href)] : [],

  async collect(config, ctx) {
    if (!config.url) throw new Error('Set a feed URL in Settings.');
    const url = feedUrl(config.url);
    const response = await ctx.fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/atom+xml, application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.1' },
      credentials: 'omit',
      redirect: 'error',
      signal: ctx.signal,
    });
    if (!response.ok) throw new Error(`The feed returned HTTP ${response.status}.`);
    return parseFeed(await readFeed(response, ctx.signal), url, config.maxItems);
  },
};
