import { browser } from 'wxt/browser';
import { garminData } from '../core/data-permissions';
import { localDateKey } from '../core/dates';
import { requireDataPermissions } from '../lib/data-consent';
import { readOnlyFetch } from '../lib/read-only-fetch';
import { loadSettings } from '../lib/storage';
import { createGarminApi, GarminHttpError, type GarminToken } from './garmin-api';
import type { GarminMessage } from './messages';
import type { GarminCard } from './models';
import { GARMIN_CARD, readFitnessCard } from './storage';

const GARMIN_CREDENTIALS = 'garminPersonalCredentials';
const EXPIRY_MARGIN_MS = 60_000;

interface GarminConnection {
  revision: string;
  apiKey: string;
  device: string;
  token: GarminToken;
}

const api = createGarminApi(readOnlyFetch((input, init) => fetch(input, init)));
let writes: Promise<unknown> = Promise.resolve();
let activeRefresh: { revision: string; days: number; done: Promise<void> } | undefined;

export function handleGarminMessage(message: GarminMessage, _sender: unknown, sendResponse: (value: unknown) => void): boolean {
  let task: Promise<void>;
  switch (message?.type) {
    case 'garmin-connect': task = connectGarmin(message.apiKey, message.device); break;
    case 'garmin-disconnect': task = disconnectGarmin(); break;
    case 'garmin-refresh': task = refreshGarmin(); break;
    default: return false;
  }
  task.then(
    () => sendResponse(true),
    (error: unknown) => sendResponse({ error: error instanceof Error ? error.message : 'Garmin request failed.' }),
  );
  return true;
}

function write<T>(operation: () => Promise<T>): Promise<T> {
  const next = writes.then(operation);
  writes = next.catch(() => undefined);
  return next;
}

async function loadConnection(): Promise<GarminConnection | undefined> {
  const values = await browser.storage.local.get(GARMIN_CREDENTIALS);
  return values[GARMIN_CREDENTIALS] as GarminConnection | undefined;
}

async function updateIfCurrent(connection: GarminConnection, card: GarminCard): Promise<void> {
  await write(async () => {
    if ((await loadConnection())?.revision !== connection.revision) return;
    await browser.storage.local.set({ [GARMIN_CREDENTIALS]: connection, [GARMIN_CARD]: card });
  });
}

export async function connectGarmin(apiKey: string, device: string): Promise<void> {
  apiKey = apiKey.trim();
  device = device.trim().replace(/^garmin(?:\s+|$)/i, '');
  if (!/^[!-~]{1,4096}$/.test(apiKey)) throw new Error('Enter a valid Garmin Personal API key.');
  if (!device || device.length > 80) throw new Error('Enter the model printed on your Garmin device or listed in Garmin Connect.');

  await requireDataPermissions(garminData);
  const revision = crypto.randomUUID();
  await write(async () => {
    const token = await api.exchange(apiKey);
    await browser.storage.local.set({
      [GARMIN_CREDENTIALS]: { revision, apiKey, device, token } satisfies GarminConnection,
      [GARMIN_CARD]: { device } satisfies GarminCard,
    });
  });
  await refreshGarmin();
}

export async function disconnectGarmin(): Promise<void> {
  await write(() => browser.storage.local.remove([GARMIN_CREDENTIALS, GARMIN_CARD]));
}

export async function refreshGarmin(ifStale = false): Promise<void> {
  const connection = await loadConnection();
  if (!connection) return;
  const { garminLookbackDays: days } = await loadSettings();
  if (activeRefresh?.revision === connection.revision) {
    if (activeRefresh.days === days) return activeRefresh.done;
    await activeRefresh.done;
    return refreshGarmin(ifStale);
  }
  const operation = refresh(connection, ifStale, days);
  activeRefresh = { revision: connection.revision, days, done: operation };
  try {
    await operation;
  } finally {
    if (activeRefresh?.done === operation) activeRefresh = undefined;
  }
}

async function refresh(connection: GarminConnection, ifStale: boolean, days: number): Promise<void> {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const previous = await readFitnessCard(GARMIN_CARD);
  if (ifStale && previous?.summary?.day === localDateKey(new Date(), timeZone)
    && (previous.summary.history?.days ?? 1) === days) return;

  try {
    await requireDataPermissions(garminData);
    if (connection.token.expiresAt <= Date.now() + EXPIRY_MARGIN_MS) {
      connection.token = await api.exchange(connection.apiKey);
    }
    let summary;
    try {
      summary = await api.collect(connection.token, timeZone, days);
    } catch (error) {
      if (!(error instanceof GarminHttpError && error.status === 401)) throw error;
      connection.token = await api.exchange(connection.apiKey);
      summary = await api.collect(connection.token, timeZone, days);
    }
    await updateIfCurrent(connection, { device: connection.device, summary });
  } catch (error) {
    const message = error instanceof GarminHttpError ? error.message : 'Garmin could not update. Check your connection and try again.';
    await updateIfCurrent(connection, { device: connection.device, summary: previous?.summary, error: message });
  }
}
