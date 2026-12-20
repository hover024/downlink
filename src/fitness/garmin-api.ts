import { localDateKey } from '../core/dates';
import { normalizeGarminLookback } from '../core/garmin-lookback';
import type { GarminSummary, Workout } from './models';

const GARMIN_ORIGIN = 'https://personal.connectapi.garmin.com';
const TOKEN_PATH = '/personalapitoken-service/personal-api/personal-api-key/token';
export const GARMIN_PERMISSION = `${GARMIN_ORIGIN}/*`;
export const GARMIN_TIMEOUT_MS = 8_000;

export interface GarminToken {
  accessToken: string;
  expiresAt: number;
}

interface Activity {
  activityId: number;
  activityName?: string;
  startTimeLocal: string;
  distance?: number;
  duration?: number;
}

interface Sleep {
  sleepTimeSeconds?: number;
}

interface BatteryReport {
  date: string;
  bodyBatteryValuesArray?: unknown[][];
  bodyBatteryValueDescriptorDTOList?: {
    bodyBatteryValueDescriptorIndex: number;
    bodyBatteryValueDescriptorKey: string;
  }[];
}

export class GarminHttpError extends Error {
  constructor(readonly status: number, exchanging: boolean) {
    const message = {
      401: exchanging ? 'Garmin rejected the Personal API key. Replace it in Settings.' : 'Garmin rejected the access token.',
      403: exchanging ? 'Garmin rejected the Personal API key. Check that it is active.' : 'Garmin denied access to these metrics.',
      429: 'Garmin is limiting requests. Try again later.',
    }[status] ?? `Garmin returned HTTP ${status}.`;
    super(message);
  }
}

function positiveNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function dateOnly(value: string): string | undefined {
  const date = value?.slice(0, 10);
  return date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined;
}

export function garminWorkout(activity: Activity | undefined): Workout | undefined {
  if (!activity) return;
  const date = dateOnly(activity.startTimeLocal);
  if (!date) return;
  const meters = positiveNumber(activity.distance);
  return {
    id: String(activity.activityId),
    name: activity.activityName?.trim().slice(0, 120) || 'Workout',
    date,
    distanceKm: meters === undefined ? undefined : meters / 1000,
    durationSeconds: positiveNumber(activity.duration),
  };
}

export function latestBodyBattery(reports: BatteryReport[], day: string): number | undefined {
  let latest: { at: number; level: number } | undefined;
  for (const report of reports) {
    if (report.date !== day) continue;
    const columns = report.bodyBatteryValueDescriptorDTOList ?? [];
    const index = (name: string) => columns.find((col) => col.bodyBatteryValueDescriptorKey === name)?.bodyBatteryValueDescriptorIndex;
    const timestamp = index('timestamp');
    const battery = index('bodyBatteryLevel');
    if (timestamp === undefined || battery === undefined) continue;
    for (const row of report.bodyBatteryValuesArray ?? []) {
      const value = row[timestamp];
      const at = typeof value === 'string' ? Date.parse(value) : positiveNumber(value);
      const level = positiveNumber(row[battery]);
      if (at !== undefined && Number.isFinite(at) && level !== undefined && level <= 100 && (!latest || at >= latest.at)) {
        latest = { at, level };
      }
    }
  }
  return latest?.level;
}

function tokenExpiry(token: string): number {
  const parts = token.split('.');
  const payload = parts[1];
  if (parts.length === 3 && payload) {
    try {
      // This response was received directly over HTTPS. exp controls cache reuse only.
      const claims = JSON.parse(atob(payload.replaceAll('-', '+').replaceAll('_', '/'))) as { exp?: unknown };
      if (typeof claims.exp === 'number' && Number.isFinite(claims.exp)) return claims.exp * 1000;
    } catch {
      // Parsing errors must not include any part of the credential.
    }
  }
  throw new Error('Garmin returned an invalid token.');
}

export function createGarminApi(fetchImpl: typeof fetch, now = () => new Date()) {
  function request(url: URL, authorization: string, method: 'GET' | 'POST') {
    return fetchImpl(url, {
      method,
      headers: { Authorization: authorization, Accept: '*/*' },
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(GARMIN_TIMEOUT_MS),
    });
  }

  async function exchange(apiKey: string): Promise<GarminToken> {
    const response = await request(new URL(TOKEN_PATH, GARMIN_ORIGIN), `ApiKey ${apiKey}`, 'POST');
    if (!response.ok) throw new GarminHttpError(response.status, true);
    const accessToken = (await response.text()).trim();
    const expiresAt = tokenExpiry(accessToken);
    if (expiresAt <= now().getTime()) throw new Error('Garmin returned an expired token. Check your Personal API key.');
    return { accessToken, expiresAt };
  }

  async function get<T>(path: string, params: Record<string, string>, token: GarminToken): Promise<T | undefined> {
    const url = new URL(path, GARMIN_ORIGIN);
    url.search = new URLSearchParams(params).toString();
    const response = await request(url, `Bearer ${token.accessToken}`, 'GET');
    if (!response.ok) throw new GarminHttpError(response.status, false);
    if (response.status === 204) return;
    return await response.json() as T;
  }

  async function collect(token: GarminToken, timeZone: string, lookback = 1): Promise<GarminSummary> {
    const date = now();
    const day = localDateKey(date, timeZone);
    const days = normalizeGarminLookback(lookback);
    const midnight = Date.parse(`${day}T00:00:00Z`);
    const earlierDays = Array.from({ length: days - 1 }, (_, index) =>
      new Date(midnight - (index + 1) * 86_400_000).toISOString().slice(0, 10));
    const [activity, sleep, battery, ...earlierSleep] = await Promise.allSettled([
      get<Activity[]>('/activitylist-service/activities/search/activities', { start: '0', limit: days === 1 ? '1' : String(days * 6) }, token),
      get<Sleep>('/sleep-service/sleep/dailySleep', { date: day }, token),
      get<BatteryReport[]>('/wellness-service/wellness/bodyBattery/reports/daily', { startDate: day, endDate: day }, token),
      ...earlierDays.map((date) => get<Sleep>('/sleep-service/sleep/dailySleep', { date }, token)),
    ] as const);

    const unavailable: string[] = [];
    const sections = [[activity, 'Latest workout'], [sleep, 'Sleep'], [battery, 'Body Battery']] as const;
    for (const [result, label] of sections) {
      if (result.status !== 'rejected') continue;
      if (result.reason instanceof GarminHttpError && result.reason.status === 401) throw result.reason;
      unavailable.push(label);
    }
    if (unavailable.length === sections.length && activity.status === 'rejected') throw activity.reason;
    for (const result of earlierSleep) {
      if (result.status === 'rejected' && result.reason instanceof GarminHttpError && result.reason.status === 401) throw result.reason;
    }
    if (earlierSleep.some(({ status }) => status === 'rejected')) unavailable.push('Sleep history');
    const workout = activity.status === 'fulfilled' ? garminWorkout(activity.value?.[0]) : undefined;
    const sleepSeconds = sleep.status === 'fulfilled' ? positiveNumber(sleep.value?.sleepTimeSeconds) : undefined;
    const windowStart = earlierDays.at(-1);
    const workouts = windowStart && activity.status === 'fulfilled'
      ? (activity.value ?? []).map(garminWorkout)
        .filter((entry): entry is Workout => !!entry && entry.date >= windowStart && entry.date <= day)
      : undefined;

    return {
      day,
      syncedAt: date.toISOString(),
      workout,
      sleepSeconds,
      bodyBattery: battery.status === 'fulfilled' ? latestBodyBattery(battery.value ?? [], day) : undefined,
      unavailable,
      ...(days > 1 ? {
        history: {
          days,
          sleepSeconds: [sleep, ...earlierSleep].flatMap((result) => {
            const seconds = result.status === 'fulfilled' ? positiveNumber(result.value?.sleepTimeSeconds) : undefined;
            return seconds && seconds <= 86_400 ? [seconds] : [];
          }),
          workoutCount: workouts?.length,
          workoutSeconds: workouts?.reduce((total, entry) => total + (entry.durationSeconds ?? 0), 0),
        },
      } : {}),
    };
  }

  return { exchange, collect };
}
