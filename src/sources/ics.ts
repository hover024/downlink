import ICAL from 'ical.js';
import { webHostPermission } from '../core/host-permissions';
import { accountData } from '../core/data-permissions';
import { httpsLink } from '../core/https-link';
import type { BriefItem } from '../core/types';
import type { SourceIntegration } from './integration';

export interface IcsConfig {
  [key: string]: string | number | undefined;
  url: string;
  /** 1 = today only, 2 = today and tomorrow, … */
  days: number;
}

/** Guard against runaway RRULEs (e.g. "every minute forever"). */
const MAX_OCCURRENCES_PER_EVENT = 500;

function toItem(id: string, summary: string, start: ICAL.Time, end: ICAL.Time | null, location: string, url?: string): BriefItem {
  const item: BriefItem = {
    id,
    sourceId: 'ics',
    kind: 'event',
    title: summary || '(no title)',
    start: start.toJSDate().toISOString(),
  };
  if (end) item.end = end.toJSDate().toISOString();
  if (start.isDate) item.allDay = true;
  if (location) item.detail = location;
  const link = httpsLink(url);
  if (link) item.url = link;
  return item;
}

/**
 * Expand events, recurrences and their exceptions inside [from, to).
 * Exported for tests; `collect` only adds fetching on top.
 */
export async function eventsInRange(icsText: string, from: Date, to: Date): Promise<BriefItem[]> {
  const root = new ICAL.Component(ICAL.parse(icsText));

  // Outlook and Google ship VTIMEZONE blocks; register them so TZIDs resolve.
  for (const tz of root.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(tz);

  const vevents = root.getAllSubcomponents('vevent');
  const masters = new Map<string, ICAL.Event>();
  const exceptions: ICAL.Event[] = [];
  for (const ve of vevents) {
    const ev = new ICAL.Event(ve);
    if (ev.isRecurrenceException()) exceptions.push(ev);
    else masters.set(ev.uid, ev);
  }
  for (const ex of exceptions) masters.get(ex.uid)?.relateException(ex);

  const fromMs = from.getTime();
  const toMs = to.getTime();
  const overlaps = (s: ICAL.Time, e: ICAL.Time | null) => {
    const sMs = s.toJSDate().getTime();
    const eMs = e ? e.toJSDate().getTime() : sMs;
    return sMs < toMs && (eMs > fromMs || (sMs >= fromMs && sMs < toMs));
  };

  const items: BriefItem[] = [];
  for (const ev of masters.values()) {
    const status = ev.component.getFirstPropertyValue('status');
    if (typeof status === 'string' && status.toUpperCase() === 'CANCELLED') continue;
    const url = ev.component.getFirstPropertyValue('url');
    const urlStr = typeof url === 'string' ? url : undefined;

    if (!ev.isRecurring()) {
      if (overlaps(ev.startDate, ev.endDate)) {
        items.push(toItem(ev.uid, ev.summary, ev.startDate, ev.endDate, ev.location, urlStr));
      }
      continue;
    }

    const it = ev.iterator();
    let next: ICAL.Time | null;
    let n = 0;
    while ((next = it.next()) && n++ < MAX_OCCURRENCES_PER_EVENT) {
      if (next.toJSDate().getTime() >= toMs) break;
      const occ = ev.getOccurrenceDetails(next);
      const st = occ.item.component.getFirstPropertyValue('status');
      if (typeof st === 'string' && st.toUpperCase() === 'CANCELLED') continue;
      if (!overlaps(occ.startDate, occ.endDate)) continue;
      items.push(
        toItem(ev.uid, occ.item.summary, occ.startDate, occ.endDate, occ.item.location, urlStr),
      );
    }
  }

  const sorted = items.sort((a, b) => (a.start ?? '').localeCompare(b.start ?? ''));
  return Promise.all(sorted.map(async (item) => {
    const encoded = new TextEncoder().encode(JSON.stringify([item.id, item.start]));
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoded));
    const id = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
    return { ...item, id };
  }));
}

export const icsSource: SourceIntegration<IcsConfig> = {
  dataPermissions: { collect: accountData, modelWhenFull: ['personalCommunications'] },
  id: 'ics',
  name: 'Calendar (ICS link)',
  description:
    'Any calendar that can publish an .ics link: Outlook/Teams, Google, iCloud, Proton. Works even when OAuth apps are blocked.',
  defaultPrivacy: 'full',
  defaultConfig: { url: '', days: 1 },
  settings: [
    {
      key: 'url',
      label: 'ICS URL',
      type: 'url',
      required: true,
      placeholder: 'https://outlook.office365.com/owa/calendar/…/calendar.ics',
      help: 'Outlook: Settings → Calendar → Shared calendars → Publish a calendar → ICS.',
    },
    { key: 'days', label: 'Days to include', type: 'number', min: 1, max: 7, step: 1 },
  ],
  requiredOrigins: (c) => c.url ? [webHostPermission(c.url.replace(/^webcal:/, 'https:'))] : [],

  async collect(config, ctx) {
    if (!config.url) throw new Error('ICS URL is not set');
    const url = config.url.replace(/^webcal:/, 'https:');
    webHostPermission(url);
    const res = await ctx.fetch(url, { signal: ctx.signal });
    if (!res.ok) throw new Error(`Calendar feed ${res.status}`);
    const text = await res.text();

    // The extension runs in the user's own browser, so local midnight is right.
    const from = new Date(ctx.now);
    from.setHours(0, 0, 0, 0);
    const to = new Date(from);
    to.setDate(to.getDate() + Math.max(1, Number(config.days) || 1));
    return eventsInRange(text, from, to);
  },
};
