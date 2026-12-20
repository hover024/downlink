import { describe, expect, it, vi } from 'vitest';
import type { SourceContext } from '../src/core/types';
import { readOnlyFetch } from '../src/lib/read-only-fetch';
import { GARMIN_ORIGIN, GARMIN_TOKEN_PATH } from '../src/fitness/garmin-config';
import { m365CalendarSource, mapCalendarEvents } from '../src/sources/m365-calendar';
import { m365MailSource, mapMail } from '../src/sources/m365-mail';
import { findUnreadChats, mapUnreadChatMessages, teamsChatsSource } from '../src/sources/teams-chats';
import { graphPath, microsoftGraph } from '../src/sources/microsoft-graph';

const GRAPH = 'https://graph.microsoft.com';
const account = 'microsoft-fixture';
const readAt = '2026-03-29T06:00:00Z';
const receivedAt = '2026-03-29T07:00:00Z';

const event = {
  id: 'event-1', subject: 'Demo event',
  start: { dateTime: '2026-03-29T12:00:00.0000000', timeZone: 'Europe/Warsaw' },
  end: { dateTime: '2026-03-29T13:00:00.0000000', timeZone: 'Europe/Warsaw' },
  onlineMeeting: { joinUrl: 'https://meet.example.invalid/event-1' },
};
const mail = {
  id: 'mail-1', subject: 'Demo mail', receivedDateTime: receivedAt, isRead: false,
  from: { emailAddress: { name: 'Demo Sender' } }, bodyPreview: 'p'.repeat(450), importance: 'high',
};
const chat = {
  id: 'fixture:chat',
  topic: 'Demo chat',
  viewpoint: { lastMessageReadDateTime: readAt },
  lastMessagePreview: { createdDateTime: receivedAt, from: { user: { id: 'peer' } } },
};
const message = {
  id: 'msg-1', createdDateTime: receivedAt,
  messageType: 'message',
  from: { user: { id: 'peer', displayName: 'Demo Peer' } },
  body: { contentType: 'html', content: '<p>Hello &amp; welcome</p><p>Second line<script>discard</script></p>' },
};

function setup(respond: (url: URL) => Response) {
  const fetch = vi.fn<typeof globalThis.fetch>(async (input) => respond(new URL(String(input))));
  const getAccessToken = vi.fn(async (_id: string, rejected?: string) => rejected ? 'fixture-renewed' : 'fixture-access');
  const ctx: SourceContext = {
    now: new Date('2026-03-29T09:00:00Z'), timeZone: 'Europe/Warsaw', locale: 'en', fetch, getAccessToken,
    accounts: [{ accountId: account, label: 'Demo account', provider: 'microsoft', tenantId: 'demo-tenant' }],
  };
  return { ctx, fetch, getAccessToken };
}

describe('read-only network guard', () => {
  it.each(['POST', 'PATCH', 'DELETE'])('blocks %s on Graph and Google API hosts', async (method) => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    const guarded = readOnlyFetch(fetch);
    for (const host of ['graph.microsoft.com.', 'GRAPH.microsoft.com', 'gmail.googleapis.com', 'www.googleapis.com',
      'outlook.office.com', 'outlook.office365.com', 'api.github.com', 'commons.wikimedia.org', new URL(GARMIN_ORIGIN).hostname]) {
      const url = `https://${host}/example`;
      await expect(guarded(url, { method })).rejects.toThrow('only allows GET');
      await expect(guarded(new Request(url, { method }), { method: 'GET' })).rejects.toThrow('only allows GET');
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('limits Garmin token exchange to its exact HTTPS endpoint and the POST method', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response());
    const guarded = readOnlyFetch(fetch);
    const url = GARMIN_ORIGIN + GARMIN_TOKEN_PATH;
    await guarded(url, { method: 'POST' });
    expect(fetch).toHaveBeenCalledWith(url, { method: 'POST', redirect: 'error' });
    await expect(guarded(url, { method: 'DELETE' })).rejects.toThrow('only allows GET');
    await expect(guarded(url + '/extra', { method: 'POST' })).rejects.toThrow('only allows GET');
    await expect(guarded(url + '?other=true', { method: 'POST' })).rejects.toThrow('only allows GET');
    await expect(guarded(GARMIN_ORIGIN + '/activitylist-service/activities', { method: 'POST' })).rejects.toThrow('only allows GET');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('Microsoft Graph source requests', () => {
  it('uses only GET, requests only allowed fields where supported, and never opens or marks messages read', async () => {
    const { ctx, fetch } = setup((url) => {
      switch (url.pathname) {
        case '/v1.0/me/calendarView':
          expect(url.searchParams.get('startDateTime')).toBe('2026-03-28T23:00:00.000Z');
          expect(url.searchParams.get('endDateTime')).toBe('2026-03-29T22:00:00.000Z');
          expect(url.searchParams.get('$select')).toContain('responseStatus');
          return Response.json({ value: [event] });
        case '/v1.0/me/mailFolders/inbox/messages': {
          const filter = url.searchParams.get('$filter');
          const older = filter?.startsWith('receivedDateTime ge 2026-03-22T09:00:00.000Z');
          expect(filter).toBe(older
            ? 'receivedDateTime ge 2026-03-22T09:00:00.000Z and receivedDateTime lt 2026-03-27T09:00:00.000Z and isRead eq false'
            : 'receivedDateTime ge 2026-03-27T09:00:00.000Z and receivedDateTime lt 2026-03-29T09:00:00.001Z and isRead eq false');
          expect(url.searchParams.get('$select')?.split(',')).not.toContain('body');
          return Response.json({ value: older ? [] : [mail] });
        }
        case '/v1.0/me/mailFolders/inbox': return Response.json({ unreadItemCount: 22 });
        case '/v1.0/me': return Response.json({ id: 'self' });
        case '/v1.0/me/chats':
          expect(url.searchParams.get('$expand')).toBe('lastMessagePreview');
          if (url.searchParams.has('$skiptoken')) return Response.json({ value: [chat] });
          url.searchParams.set('$skiptoken', 'next');
          return Response.json({ value: [], '@odata.nextLink': url.href });
        case '/v1.0/chats/fixture%3Achat/messages':
          expect(url.searchParams.get('$top')).toBe('5');
          return Response.json({ value: [message] });
        default: throw new Error(`Unexpected endpoint ${url.pathname}`);
      }
    });

    const config = { account };
    const [events, mails, messages] = await Promise.all([
      m365CalendarSource.collect({ ...m365CalendarSource.defaultConfig, ...config }, ctx),
      m365MailSource.collect({ ...m365MailSource.defaultConfig, ...config }, ctx),
      teamsChatsSource.collect({ ...teamsChatsSource.defaultConfig, ...config }, ctx),
    ]);
    expect(events[0]?.start).toBe('2026-03-29T10:00:00.000Z');
    expect(mails[0]?.meta?.unreadCount).toBe(22);
    expect(messages[0]?.detail).toBe('Hello & welcome Second line');
    expect(fetch).toHaveBeenCalledTimes(8);
    for (const [url, init] of fetch.mock.calls) {
      expect(init).toMatchObject({ method: 'GET', redirect: 'error' });
      expect(String(url)).not.toMatch(/markChatReadForUser|markChatUnreadForUser|\/messages\/[^/?]+/i);
    }
    expect(fetch.mock.calls.find(([url]) => String(url).includes('calendarView'))?.[1]?.headers)
      .toMatchObject({ Prefer: 'outlook.timezone="Europe/Warsaw"' });
  });

  it('reserves room for earlier inbox mail in all-messages mode', async () => {
    const earlier = { ...mail, id: 'older-read', isRead: true, receivedDateTime: '2026-03-24T11:00:00Z' };
    const { ctx } = setup((url) => {
      if (url.pathname.endsWith('/inbox')) return Response.json({ unreadItemCount: 22 });
      const filter = url.searchParams.get('$filter');
      expect(filter).not.toContain('isRead');
      return Response.json({ value: filter?.includes('ge 2026-03-22') ? [earlier] : [mail, { ...mail, id: 'another-new-mail' }] });
    });
    const items = await m365MailSource.collect({ ...m365MailSource.defaultConfig, mode: 'all', maxItems: 2, account }, ctx);
    expect(items.map(({ id, meta }) => [id, meta?.unread])).toEqual([['mail-1', true], ['older-read', false]]);
  });

  it('retries once after 401 with a fresh token and once after 429', async () => {
    const { ctx, fetch, getAccessToken } = setup(() => Response.json({ id: 'self' }));
    fetch.mockResolvedValueOnce(new Response(null, { status: 401 }));
    fetch.mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '0' } }));
    await expect(microsoftGraph(ctx, account).get(graphPath('/me', { $select: 'id' }))).resolves.toEqual({ id: 'self' });
    expect(getAccessToken.mock.calls).toEqual([[account], [account, 'fixture-access']]);
    expect(fetch.mock.calls[2]?.[1]?.headers).toMatchObject({ Authorization: 'Bearer fixture-renewed' });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('stops at a second 429 and rejects pagination off of Graph', async () => {
    const { ctx, fetch } = setup(() => new Response(null, { status: 429, headers: { 'Retry-After': '0' } }));
    const graph = microsoftGraph(ctx, account);
    await expect(graph.get('/v1.0/me')).rejects.toThrow('throttling');
    expect(fetch).toHaveBeenCalledTimes(2);
    fetch.mockResolvedValueOnce(Response.json({ value: [], '@odata.nextLink': 'https://other.example.invalid/v1.0/me' }));
    const pages = graph.pages('/v1.0/me/chats', 5);
    await pages.next();
    await expect(pages.next()).rejects.toThrow('Invalid Microsoft Graph URL');
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('reports the affected tenant on 403', async () => {
    const { ctx } = setup(() => new Response(null, { status: 403 }));
    await expect(microsoftGraph(ctx, account).get('/v1.0/me')).rejects.toThrow('tenant administrator for consent (demo-tenant)');
  });

  it('does not renew again if Graph rejects the replacement token', async () => {
    const { ctx, fetch, getAccessToken } = setup(() => new Response(null, { status: 401 }));
    await expect(microsoftGraph(ctx, account).get('/v1.0/me')).rejects.toThrow('Reconnect');
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(getAccessToken.mock.calls).toEqual([[account], [account, 'fixture-access']]);
  });
});

describe('Microsoft source mappers', () => {
  it('omits cancelled and declined events, preferring the meeting link', () => {
    const items = mapCalendarEvents([
      event,
      { ...event, isCancelled: true },
      { ...event, responseStatus: { response: 'declined' } },
    ], 'Europe/Warsaw');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ url: event.onlineMeeting.joinUrl, start: '2026-03-29T10:00:00.000Z' });
  });

  it('truncates the mail preview and keeps the inbox count and importance', () => {
    const [item] = mapMail([mail], 22);
    expect(item?.detail).toBe(`Demo Sender — ${'p'.repeat(300)}`);
    expect(item?.meta).toEqual({ importance: 'high', unreadCount: 22, unread: true });
  });

  it('skips missing read markers, own previews, old messages and deleted messages', () => {
    const missing = { ...chat, viewpoint: null };
    const own = { ...chat, lastMessagePreview: { ...chat.lastMessagePreview, from: { user: { id: 'self' } } } };
    expect(findUnreadChats([missing, own, chat], 'self')).toEqual([chat]);
    expect(mapUnreadChatMessages(chat, [
      { ...message, createdDateTime: readAt },
      { ...message, deletedDateTime: receivedAt },
      { ...message, messageType: 'systemEventMessage' },
      { ...message, from: null },
      { ...message, from: { user: { displayName: 'App only' } } },
      message,
    ], 'self')).toHaveLength(1);
  });
});
