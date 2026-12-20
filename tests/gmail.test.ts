import { describe, expect, it, vi } from 'vitest';
import type { SourceContext } from '../src/core/types';
import { readOnlyFetch } from '../src/lib/read-only-fetch';
import { gmailSource } from '../src/sources/gmail';
import { googleCalendarSource } from '../src/sources/google-calendar';

const account = { accountId: 'google:123', provider: 'google', label: 'Fixture Gmail' } as const;
const config = { account: account.accountId, maxItems: 3, mode: 'unread' };

function context(underlying: typeof fetch): SourceContext {
  return {
    now: new Date('2026-04-04T07:00:00Z'), timeZone: 'Europe/Warsaw', locale: 'en',
    accounts: [account], getAccessToken: vi.fn(async (_id, rejected) => rejected ? 'fresh' : 'old'),
    fetch: readOnlyFetch(underlying),
  };
}

describe('Gmail Inbox', () => {
  it('only reads metadata for messages that are still unread and in the inbox', async () => {
    const ctx = context(vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input));
      expect(init?.method).toBe('GET');
      expect(init?.redirect).toBe('error');
      expect(url.origin).toBe('https://gmail.googleapis.com');
      if (url.pathname.endsWith('/messages')) {
        expect(url.searchParams.getAll('labelIds')).toEqual(['INBOX', 'UNREAD']);
        expect(url.searchParams.get('q')).toMatch(new RegExp(`^after:(${Date.parse('2026-04-02T07:00:00Z') / 1000 - 1}|${Date.parse('2026-03-28T07:00:00Z') / 1000 - 1}) before:\\d+$`));
        expect(url.searchParams.get('maxResults')).toBe('3');
        return Response.json({ messages: [{ id: 'm1' }, { id: 'm2' }, { id: 'gone' }] });
      }
      expect(url.searchParams.get('format')).toBe('metadata');
      expect(url.searchParams.getAll('metadataHeaders')).toEqual(['Subject', 'From']);
      expect(url.searchParams.get('fields')).toBe('id,labelIds,internalDate,snippet,payload(headers)');
      if (url.pathname.endsWith('/gone')) return new Response(null, { status: 404 });
      if (url.pathname.endsWith('/m2')) return Response.json({ id: 'm2', labelIds: ['INBOX'], internalDate: String(Date.parse('2026-04-04T06:00:00Z')) });
      return Response.json({
        id: 'm1', labelIds: ['INBOX', 'UNREAD'], internalDate: String(Date.parse('2026-04-04T06:00:00Z')),
        snippet: 'Preview', payload: { headers: [{ name: 'Subject', value: 'Example' }, { name: 'From', value: 'Fixture Sender' }] },
      });
    }));
    expect(await gmailSource.collect(config, ctx)).toEqual([
      expect.objectContaining({ title: 'Example', detail: 'Fixture Sender — Preview', start: '2026-04-04T06:00:00.000Z' }),
    ]);
    expect(gmailSource.defaultPrivacy).toBe('redacted');
  });

  it('shares one renewed token across simultaneous unauthorized requests', async () => {
    const ctx = context(vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/messages')) return Response.json({ messages: [{ id: 'm1' }, { id: 'm2' }] });
      if (new Headers(init?.headers).get('Authorization') !== 'Bearer fresh') return new Response(null, { status: 401 });
      return Response.json({ id: url.pathname.split('/').pop(), labelIds: ['INBOX', 'UNREAD'], internalDate: String(Date.parse('2026-04-04T06:00:00Z')) });
    }));
    expect(await gmailSource.collect(config, ctx)).toHaveLength(2);
    expect(ctx.getAccessToken).toHaveBeenCalledTimes(2);
    expect(ctx.getAccessToken).toHaveBeenLastCalledWith(account.accountId, 'old');
  });

  it('leaves room for earlier read mail and excludes messages outside the last week', async () => {
    const ctx = context(vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      const split = Date.parse('2026-04-02T07:00:00Z') / 1000;
      if (url.pathname.endsWith('/messages')) {
        expect(url.searchParams.getAll('labelIds')).toEqual(['INBOX']);
        return Response.json({ messages: url.searchParams.get('q')?.endsWith(`before:${split}`)
          ? [{ id: 'earlier-read' }, { id: 'outside-window' }]
          : [{ id: 'recent' }, { id: 'future' }] });
      }
      const id = url.pathname.split('/').pop();
      const dates: Record<string, string> = {
        recent: '2026-04-04T06:30:00Z', future: '2026-04-04T07:00:01Z',
        'earlier-read': '2026-03-28T07:00:00Z', 'outside-window': '2026-03-28T06:59:59Z',
      };
      return Response.json({ id, labelIds: ['INBOX'], internalDate: String(Date.parse(dates[id ?? ''] ?? '')) });
    }));
    const items = await gmailSource.collect({ ...config, maxItems: 4, mode: 'today' }, ctx);
    expect(items).toEqual([
      expect.objectContaining({ id: 'recent', meta: { unread: false } }),
      expect.objectContaining({ id: 'earlier-read', meta: { unread: false } }),
    ]);
  });
});

it('reads today’s primary Calendar across a DST transition, follows pages and skips declined events', async () => {
  const ctx = context(vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input));
    expect(init?.method).toBe('GET');
    expect(url.href).toContain('https://www.googleapis.com/calendar/v3/calendars/primary/events');
    expect(url.searchParams.get('timeMin')).toBe('2026-03-28T23:00:00.000Z');
    expect(url.searchParams.get('timeMax')).toBe('2026-03-29T22:00:00.000Z');
    expect(url.searchParams.get('singleEvents')).toBe('true');
    if (url.searchParams.get('pageToken')) return Response.json({ items: [
      { id: 'declined', attendees: [{ self: true, responseStatus: 'declined' }] },
    ] });
    return Response.json({ nextPageToken: 'next', items: [{
      id: 'event', summary: 'Example event', start: { date: '2026-03-29' }, end: { date: '2026-03-30' },
    }] });
  }));
  ctx.now = new Date('2026-03-29T06:00:00Z');
  expect(await googleCalendarSource.collect({ account: account.accountId }, ctx)).toEqual([
    expect.objectContaining({ allDay: true, title: 'Example event', start: '2026-03-28T23:00:00.000Z', end: '2026-03-29T22:00:00.000Z' }),
  ]);
});
