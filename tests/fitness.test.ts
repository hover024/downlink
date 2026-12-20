import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGarminApi, GarminHttpError, latestBodyBattery } from '../src/fitness/garmin-api';
import { connectGarmin, disconnectGarmin, refreshGarmin } from '../src/fitness/garmin';
import { GARMIN_CARD, STRAVA_CARD, saveStravaCard } from '../src/fitness/storage';
import { createStravaDemo, readStravaFile, summarizeStravaExport } from '../src/fitness/strava';

const fake = vi.hoisted(() => ({ store: {} as Record<string, unknown> }));
vi.mock('wxt/browser', () => ({
  browser: {
    storage: {
      local: {
        get: async (key: string) => ({ [key]: structuredClone(fake.store[key]) }),
        set: async (values: Record<string, unknown>) => Object.assign(fake.store, structuredClone(values)),
        remove: async (keys: string[]) => { for (const key of keys) delete fake.store[key]; },
      },
    },
  },
}));

const workout = {
  activityId: 123,
  activityName: 'Demo ride',
  startTimeLocal: '2026-03-29 12:00:00',
  duration: 1830.5,
  distance: 11250,
  description: 'Private free text omitted from the card.',
};
const day = '2026-03-29';
const report = {
  date: day,
  bodyBatteryValueDescriptorDTOList: [
    { bodyBatteryValueDescriptorIndex: 1, bodyBatteryValueDescriptorKey: 'timestamp' },
    { bodyBatteryValueDescriptorIndex: 0, bodyBatteryValueDescriptorKey: 'bodyBatteryLevel' },
  ],
  bodyBatteryValuesArray: [[82, 200], [78, 100], [null, 300], [999, 300]],
};
const token = (expires: number) => `fixture.${Buffer.from(JSON.stringify({ exp: expires })).toString('base64url')}.fixture`;

function garminResponse(url: URL, issued = () => token(Date.now() / 1000 + 3600)) {
  const params = url.searchParams;
  switch (url.pathname) {
    case '/personalapitoken-service/personal-api/personal-api-key/token':
      return new Response(issued());
    case '/activitylist-service/activities/search/activities':
      return Response.json([workout]);
    case '/sleep-service/sleep/dailySleep':
      return Response.json({ sleepTimeSeconds: 25200, sleepScoreFeedback: 'Do not store other fields' });
    case '/wellness-service/wellness/bodyBattery/reports/daily':
      expect(params.get('startDate')).toEqual(params.get('endDate'));
      return Response.json([report]);
    default: throw new Error('Unexpected Garmin API endpoint.');
  }
}

describe('Garmin Connect Personal API', () => {
  it('uses the key only on the token endpoint and fetches exactly three read-only summaries', async () => {
    const now = new Date('2026-03-28T23:15:00Z');
    const expiry = now.getTime() / 1000 + 3600;
    const fetch = vi.fn<typeof globalThis.fetch>(async (input) => garminResponse(new URL(String(input)), () => token(expiry)));
    const api = createGarminApi(fetch, () => now);
    const bearer = await api.exchange('fixture-key');
    expect(bearer.expiresAt).toBe(expiry * 1000);
    const card = await api.collect(bearer, 'Europe/Warsaw');
    expect(card).toMatchObject({
      day, sleepSeconds: 25200, bodyBattery: 82,
      workout: { id: '123', name: 'Demo ride', date: day, distanceKm: 11.25, durationSeconds: 1830.5 },
      unavailable: [],
    });
    expect(JSON.stringify(card)).not.toMatch(/private free text|do not store/i);
    expect(fetch).toHaveBeenCalledTimes(4);
    for (const [i, [url, init]] of fetch.mock.calls.entries()) {
      expect(new URL(String(url)).origin).toBe('https://personal.connectapi.garmin.com');
      expect(init).toMatchObject({
        method: i === 0 ? 'POST' : 'GET', redirect: 'error', cache: 'no-store', credentials: 'omit',
        headers: { Authorization: i === 0 ? 'ApiKey fixture-key' : `Bearer ${bearer.accessToken}` },
      });
    }
    expect(String(fetch.mock.calls[2]![0])).toContain(`date=${day}`);
    expect(new URL(String(fetch.mock.calls[1]![0])).searchParams.get('limit')).toBe('1');
  });

  it('uses the bounded local-day window for sleep and aggregates workouts within it', async () => {
    const now = new Date('2026-03-29T22:30:00Z');
    const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
      expect(init?.method).toBe('GET');
      const url = new URL(String(input));
      if (url.pathname.includes('activities/search')) {
        expect(url.searchParams.get('limit')).toBe('42');
        return Response.json([
          { ...workout, startTimeLocal: '2026-03-30 00:01:00' },
          { ...workout, activityId: 456, startTimeLocal: '2026-03-24 07:30:00', duration: 3600 },
          { ...workout, activityId: 789, startTimeLocal: '2026-03-23 23:59:59', duration: 100 },
        ]);
      }
      if (url.searchParams.get('date') === '2026-03-26') return new Response(null, { status: 503 });
      return garminResponse(url);
    });
    const summary = await createGarminApi(fetch, () => now).collect({ accessToken: 'fixture', expiresAt: 0 }, 'Europe/Warsaw', 9);
    const sleepDates = fetch.mock.calls.map(([url]) => new URL(String(url)).searchParams.get('date')).filter(Boolean);
    expect(sleepDates).toEqual(['2026-03-30', '2026-03-29', '2026-03-28', '2026-03-27', '2026-03-26', '2026-03-25', '2026-03-24']);
    expect(summary.history).toEqual({ days: 7, sleepSeconds: Array(6).fill(25200), workoutCount: 2, workoutSeconds: 5430.5 });
    expect(summary.unavailable).toContain('Sleep history');
  });

  it('drops measurements with unknown descriptor indexes or from another day', () => {
    expect(latestBodyBattery([{ ...report, bodyBatteryValueDescriptorDTOList: [] }], day)).toBeUndefined();
    expect(latestBodyBattery([report], '2026-03-28')).toBeUndefined();
  });

  it('shows available sections when a Garmin metric is temporarily unavailable', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
      const url = new URL(String(input));
      return url.pathname.includes('dailySleep') ? new Response(null, { status: 503 }) : garminResponse(url);
    });
    const api = createGarminApi(fetch);
    const bearer = await api.exchange('fixture-key');
    const summary = await api.collect(bearer, 'UTC');
    expect(summary.workout?.name).toBe('Demo ride');
    expect(summary.unavailable).toEqual(['Sleep']);
  });

  it('exposes an expired-key message without surfacing credential endpoint response data', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response('private response', { status: 401 }));
    const result = createGarminApi(fetch).exchange('fixture-key');
    await expect(result).rejects.toBeInstanceOf(GarminHttpError);
    await expect(result).rejects.toThrow('Replace it in Settings');
  });
});

describe('Garmin credential lifecycle', () => {
  beforeEach(() => { fake.store = {}; });
  afterEach(() => vi.unstubAllGlobals());

  it('shares a refresh, exchanges a rejected bearer once, and clears stored data on disconnect', async () => {
    let rejectBearer = false;
    let exchanges = 0;
    const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
      const url = new URL(String(input));
      if (init?.method === 'POST') {
        exchanges++;
        if (exchanges > 1) rejectBearer = false;
      } else if (rejectBearer) {
        return new Response(null, { status: 401 });
      }
      return garminResponse(url, () => token(Date.now() / 1000 + 3600 + exchanges));
    });
    vi.stubGlobal('fetch', fetch);
    await connectGarmin('fixture-key', 'Garmin Forerunner 265');
    expect(exchanges).toBe(1);
    expect(fake.store[GARMIN_CARD]).toMatchObject({ device: 'Forerunner 265' });
    expect(JSON.stringify(fake.store[GARMIN_CARD])).not.toContain('fixture');
    rejectBearer = true;
    await Promise.all([refreshGarmin(), refreshGarmin()]);
    expect(exchanges).toBe(2);
    expect(fetch).toHaveBeenCalledTimes(17);
    await disconnectGarmin();
    expect(fake.store).toEqual({});
  });

  it('never restores a Garmin card or key after an in-flight refresh finishes following disconnect', async () => {
    let allow: (() => void) | undefined;
    let hold: Promise<void> | undefined;
    const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
      if (hold) await hold;
      return garminResponse(new URL(String(input)));
    });
    vi.stubGlobal('fetch', fetch);
    await connectGarmin('fixture-key', 'Venu 3');
    hold = new Promise((resolve) => { allow = resolve; });
    const pending = refreshGarmin();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(11));
    await disconnectGarmin();
    allow?.();
    await pending;
    expect(fake.store).toEqual({});
  });
});

describe('Strava export', () => {
  it('parses quoted fields and duplicate distance columns without keeping private notes or raw rows', async () => {
    const data = [
      '\ufeffActivity ID,Activity Date,Activity Name,Activity Type,Activity Private Note,Elapsed Time,Distance,Moving Time,Distance',
      '11,"Mar 29, 2026, 8:00:00 AM","Ride, ""easy""",Ride,"line 1\nprivate note",1800,12.31,1600,12312',
      '10,"Mar 28, 2026, 9:14:00 PM",Yoga,Yoga,,2450,,,',
      '11,"Mar 29, 2026, 8:00:00 AM","Ride, ""easy""",Ride,,1800,12.31,1600,12312',
      '12,no date,Unparseable,Run,,,,,',
    ].join('\r\n');
    const card = await readStravaFile(new File([data], 'activities.csv'));
    expect(card).toMatchObject({ count: 2, skipped: 1 });
    expect(card.recent).toMatchObject([
      { id: '11', name: 'Ride, "easy"', date: '2026-03-29', distanceKm: 12.312, durationSeconds: 1600 },
      { id: '10', name: 'Yoga', date: '2026-03-28', durationSeconds: 2450 },
    ]);
    expect(JSON.stringify(card)).not.toContain('private note');
    fake.store = {};
    await saveStravaCard(card);
    expect(Object.keys(fake.store)).toEqual([STRAVA_CARD]);
  });

  it('labels synthetic data and refuses files other than a Strava activity CSV', async () => {
    expect(createStravaDemo()).toMatchObject({ count: 3, demo: true });
    expect(() => summarizeStravaExport('name,email\nDemo,test@example.invalid')).toThrow('Strava activity headers');
    await expect(readStravaFile(new File([], 'export.zip'))).rejects.toThrow('Unzip');
  });
});
