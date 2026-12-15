import { localDateKey } from '../core/dates';
import type { BriefItem, Source } from '../core/types';
import { boundedInt, graphPath, httpsLink, microsoftGraph } from './microsoft-graph';

interface CalendarConfig {
  [key: string]: string | number | undefined;
  account: string;
  days: number;
}

interface GraphTime {
  dateTime: string;
  timeZone?: string;
}

interface CalendarEvent {
  id: string;
  subject?: string;
  start: GraphTime;
  end: GraphTime;
  isAllDay?: boolean;
  location?: { displayName?: string };
  onlineMeeting?: { joinUrl?: string } | null;
  webLink?: string;
  isCancelled?: boolean;
  showAs?: string;
  responseStatus?: { response?: string };
}

const DAY_MS = 86_400_000;

function asInstant(localTime: string, zone: string): number {
  if (/(?:Z|[+-]\d{2}:\d{2})$/i.test(localTime)) return Date.parse(localTime);
  const wallTime = Date.parse(`${localTime}Z`);
  if (!Number.isFinite(wallTime)) return NaN;
  const format = new Intl.DateTimeFormat('en', { timeZone: zone, timeZoneName: 'longOffset' });
  const offset = (at: number) => {
    const name = format.formatToParts(at).find((part) => part.type === 'timeZoneName')?.value;
    const match = /GMT([+-])(\d{2}):(\d{2})/.exec(name ?? '');
    return match ? (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3])) * 60_000 : 0;
  };
  const before = wallTime - offset(wallTime - DAY_MS);
  const after = wallTime - offset(wallTime + DAY_MS);
  // Choose the first occurrence in a repeated hour; move forward through a gap.
  const exact = [before, after].filter((at) => at + offset(at) === wallTime);
  return exact.length ? Math.min(...exact) : Math.max(before, after);
}

function eventTime(value: GraphTime, requestedZone: string): number {
  try {
    return asInstant(value.dateTime, value.timeZone ?? requestedZone);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    // Outlook can use Windows zone names for the time zone the client requested.
    return asInstant(value.dateTime, requestedZone);
  }
}

export function mapCalendarEvents(events: CalendarEvent[], timeZone: string): BriefItem[] {
  return events.flatMap((event) => {
    if (event.isCancelled || event.responseStatus?.response === 'declined') return [];
    const start = eventTime(event.start, timeZone);
    const end = eventTime(event.end, timeZone);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return [];
    return [{
      id: event.id,
      sourceId: 'm365-calendar',
      kind: 'event',
      title: event.subject || '(no title)',
      start: new Date(start).toISOString(),
      end: new Date(end).toISOString(),
      allDay: event.isAllDay,
      detail: event.location?.displayName,
      url: httpsLink(event.onlineMeeting?.joinUrl) ?? httpsLink(event.webLink),
      meta: event.showAs ? { showAs: event.showAs } : undefined,
    }];
  });
}

export const m365CalendarSource: Source<CalendarConfig> = {
  id: 'm365-calendar',
  name: 'Microsoft 365 Calendar',
  description: 'Meetings and events from a connected Microsoft 365 account.',
  defaultPrivacy: 'redacted',
  defaultConfig: { account: '', days: 1 },
  settings: [
    { key: 'account', label: 'Account', type: 'account', provider: 'microsoft' },
    { key: 'days', label: 'Days to include', type: 'number', min: 1, max: 7, step: 1 },
  ],
  async collect(config, ctx) {
    const graph = microsoftGraph(ctx, config.account);
    const days = boundedInt(config.days, 1, 7);
    const today = localDateKey(ctx.now, ctx.timeZone);
    const end = new Date(Date.parse(`${today}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
    const midnight = (day: string) => new Date(asInstant(`${day}T00:00:00`, ctx.timeZone)).toISOString();
    const path = graphPath('/me/calendarView', {
      startDateTime: midnight(today),
      endDateTime: midnight(end),
      $select: 'id,subject,start,end,isAllDay,location,onlineMeeting,webLink,isCancelled,showAs,responseStatus',
      $top: '100',
    });
    const items: BriefItem[] = [];
    for await (const events of graph.pages<CalendarEvent>(path, 10, { Prefer: `outlook.timezone="${ctx.timeZone}"` })) {
      items.push(...mapCalendarEvents(events, ctx.timeZone));
    }
    return items.sort((a, b) => (a.start ?? '').localeCompare(b.start ?? ''));
  },
};
