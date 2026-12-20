import { describe, expect, it } from 'vitest';
import { buildUserPrompt } from '../src/core/prompt';
import { eventsInRange } from '../src/sources/ics';

const ics = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//test//EN
BEGIN:VTIMEZONE
TZID:Central European Standard Time
BEGIN:STANDARD
DTSTART:16010101T030000
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
END:STANDARD
BEGIN:DAYLIGHT
DTSTART:16010101T020000
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
END:DAYLIGHT
END:VTIMEZONE
BEGIN:VEVENT
UID:standup
SUMMARY:Daily standup
DTSTART;TZID=Central European Standard Time:20261201T100000
DTEND;TZID=Central European Standard Time:20261201T101500
RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR
END:VEVENT
BEGIN:VEVENT
UID:standup
RECURRENCE-ID;TZID=Central European Standard Time:20261215T100000
SUMMARY:Daily standup (moved)
DTSTART;TZID=Central European Standard Time:20261215T113000
DTEND;TZID=Central European Standard Time:20261215T114500
END:VEVENT
BEGIN:VEVENT
UID:review
SUMMARY:Sprint review
LOCATION:Teams
DTSTART:20261215T130000Z
DTEND:20261215T140000Z
END:VEVENT
BEGIN:VEVENT
UID:cancelled
SUMMARY:Cancelled sync
STATUS:CANCELLED
DTSTART:20261215T150000Z
DTEND:20261215T153000Z
END:VEVENT
BEGIN:VEVENT
UID:tomorrow
SUMMARY:Tomorrow thing
DTSTART:20261216T090000Z
DTEND:20261216T100000Z
END:VEVENT
BEGIN:VEVENT
UID:holiday
SUMMARY:Day off
DTSTART;VALUE=DATE:20261215
DTEND;VALUE=DATE:20261216
END:VEVENT
END:VCALENDAR`;

describe('eventsInRange', () => {
  const from = new Date('2026-12-15T00:00:00+01:00');
  const to = new Date('2026-12-16T00:00:00+01:00');

  it('expands recurrences, applies exceptions, drops cancelled and out-of-range events', async () => {
    const items = await eventsInRange(ics, from, to);
    expect(items.map((i) => i.title)).toEqual(['Day off', 'Daily standup (moved)', 'Sprint review']);
  });

  it('resolves VTIMEZONE so the moved standup lands at 11:30 Warsaw time', async () => {
    const moved = (await eventsInRange(ics, from, to)).find((i) => i.title.includes('moved'))!;
    expect(moved.start).toBe('2026-12-15T10:30:00.000Z');
  });

  it('keeps location and all-day flags', async () => {
    const items = await eventsInRange(ics, from, to);
    expect(items.find((i) => i.title === 'Sprint review')?.detail).toBe('Teams');
    expect(items.find((i) => i.title === 'Day off')?.allDay).toBe(true);
  });

  it('includes regular occurrences on other days', async () => {
    const items = await eventsInRange(ics, new Date('2026-12-14T00:00:00+01:00'), new Date('2026-12-15T00:00:00+01:00'));
    expect(items.map((i) => i.title)).toEqual(['Daily standup']);
    expect(items[0]?.start).toBe('2026-12-14T09:00:00.000Z');
  });

  it('uses stable hashed IDs and drops unsafe event links before prompting', async () => {
    const calendar = ics.replace('UID:holiday', 'UID:private\\n## Fixture marker\nURL:javascript:invalid');
    const events = await eventsInRange(calendar, from, to);
    const event = events.find(({ title }) => title === 'Day off')!;
    expect(event.id).toMatch(/^[a-f0-9]{64}$/);
    expect(event.url).toBeUndefined();
    expect((await eventsInRange(calendar, from, to)).find(({ title }) => title === 'Day off')?.id).toBe(event.id);
    const prompt = buildUserPrompt({
      now: from, timeZone: 'Europe/Warsaw', language: 'en', persona: '',
      groups: [{ label: 'Calendar', redacted: false, items: [event] }],
    });
    expect(prompt).not.toContain('private');
    expect(prompt).not.toContain('## Fixture marker');
    expect(prompt).toContain(`id="${event.id}"`);
  });
});
