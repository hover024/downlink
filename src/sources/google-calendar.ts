import { asInstant, localDayRange } from '../core/dates';
import type { BriefItem } from '../core/types';
import type { SourceIntegration } from './integration';
import { GOOGLE_CALENDAR_ORIGIN } from '../lib/oauth/google-config';
import { googleGet } from './google-api';

interface CalendarConfig {
  [key: string]: string | number | undefined;
  account: string;
}

interface GoogleDate {
  date?: string;
  dateTime?: string;
  timeZone?: string;
}

interface GoogleEvent {
  id: string;
  summary?: string;
  start?: GoogleDate;
  end?: GoogleDate;
  location?: string;
  htmlLink?: string;
  hangoutLink?: string;
  status?: string;
  attendees?: { self?: boolean; responseStatus?: string }[];
}

function dateValue(value: GoogleDate | undefined, timeZone: string): number {
  if (value?.date) return asInstant(`${value.date}T00:00:00`, timeZone);
  return value?.dateTime ? asInstant(value.dateTime, value.timeZone ?? timeZone) : NaN;
}

function eventItem(event: GoogleEvent, timeZone: string): BriefItem[] {
  if (event.status === 'cancelled' || event.attendees?.some((person) => person.self && person.responseStatus === 'declined')) return [];
  const start = dateValue(event.start, timeZone);
  const end = dateValue(event.end, timeZone);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return [];
  return [{
    id: event.id,
    sourceId: 'google-calendar',
    kind: 'event',
    title: event.summary?.slice(0, 180) || '(no title)',
    start: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
    allDay: !!event.start?.date,
    detail: event.location?.slice(0, 180),
    url: [event.hangoutLink, event.htmlLink].find((url) => url?.startsWith('https://')),
  }];
}

export const googleCalendarSource: SourceIntegration<CalendarConfig> = {
  dataPermissions: { collect: [], modelWhenFull: ['personalCommunications'] },
  id: 'google-calendar',
  name: 'Google Calendar',
  description: "Today's events from your primary Google Calendar.",
  defaultPrivacy: 'redacted',
  defaultConfig: { account: '' },
  settings: [{ key: 'account', label: 'Account', type: 'account', provider: 'google' }],
  requiredOrigins: () => [`${GOOGLE_CALENDAR_ORIGIN}/*`],
  async collect(config, ctx) {
    const get = await googleGet(ctx, config.account);
    const { start, end } = localDayRange(ctx.now, ctx.timeZone);
    const url = new URL(`${GOOGLE_CALENDAR_ORIGIN}/calendar/v3/calendars/primary/events`);
    url.search = new URLSearchParams({
      timeMin: new Date(start).toISOString(), timeMax: new Date(end).toISOString(), timeZone: ctx.timeZone,
      singleEvents: 'true', orderBy: 'startTime', showDeleted: 'false', maxResults: '100',
      fields: 'nextPageToken,items(id,summary,start,end,status,location,htmlLink,hangoutLink,attendees(self,responseStatus))',
    }).toString();
    const items: BriefItem[] = [];
    for (let page = 0; page < 10; page++) {
      const response = await get(url);
      if (!response.ok) throw new Error(`Could not read Google Calendar (HTTP ${response.status}).`);
      const result = await response.json() as { items?: GoogleEvent[]; nextPageToken?: string };
      items.push(...(result.items ?? []).flatMap((event) => eventItem(event, ctx.timeZone)));
      if (!result.nextPageToken || result.nextPageToken === url.searchParams.get('pageToken')) break;
      url.searchParams.set('pageToken', result.nextPageToken);
    }
    return items;
  },
};
