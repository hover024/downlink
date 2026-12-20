import { browser } from 'wxt/browser';
import { requireDataPermissions, requireSiteAccess } from '../data-consent';
import { clearAccountBrief, dropExpiredGithubBriefData, writeStorage } from '../storage';
import { STORAGE_KEYS } from '../storage-keys';
import { GITHUB_CONNECTION_KEY as CONNECTION, GITHUB_DATA, GITHUB_ORIGINS } from './github-config';
import { beginDeviceCode, GithubDeviceError, pollDeviceCode, renewGithubToken, type DeviceCode, type GithubToken } from './github-device';
import type { GithubConnectionStatus, GithubMessage } from '../messages';

const ATTEMPT = STORAGE_KEYS.githubDeviceAttempt;
const RECONNECT = 'Reconnect GitHub in Downlink Settings.';

interface Connection { clientId: string; token?: GithubToken }
interface Attempt extends DeviceCode { clientId: string; id: string; nextPollAt: number }

// Each device poll is a short message from the settings page. Session storage keeps
// the attempt across background-worker restarts and serial writes cover multiple tabs.
let actions: Promise<unknown> = Promise.resolve();
function run<T>(action: () => Promise<T>): Promise<T> {
  const next = actions.then(action);
  actions = next.catch(() => undefined);
  return next;
}

async function connection(): Promise<Connection | undefined> {
  const values = await browser.storage.local.get(CONNECTION);
  return values[CONNECTION] as Connection | undefined;
}

async function pendingAttempt(): Promise<Attempt | undefined> {
  const values = await browser.storage.session.get(ATTEMPT);
  const attempt = values[ATTEMPT] as Attempt | undefined;
  if (attempt && attempt.expiresAt <= Date.now()) {
    await browser.storage.session.remove(ATTEMPT);
    return undefined;
  }
  return attempt;
}

async function status(): Promise<GithubConnectionStatus> {
  const [stored, pending] = await Promise.all([connection(), pendingAttempt()]);
  const attempt = pending && {
    id: pending.id, userCode: pending.userCode, nextPollAt: pending.nextPollAt, expiresAt: pending.expiresAt,
  };
  return {
    clientId: pending?.clientId ?? stored?.clientId,
    connected: Boolean(stored?.token),
    accessGranted: stored?.token ? await requireGithubPermissions().then(() => true, () => false) : false,
    needsReconnect: Boolean(stored && !stored.token),
    attempt,
  };
}

async function requireGithubPermissions() {
  await requireDataPermissions(GITHUB_DATA);
  await requireSiteAccess(GITHUB_ORIGINS);
}

async function start(clientId: string) {
  await requireGithubPermissions();
  const active = await pendingAttempt();
  if (active?.clientId === clientId) return status();
  const code = await beginDeviceCode(clientId, fetch);
  const attempt = { ...code, clientId, id: crypto.randomUUID(), nextPollAt: Date.now() + code.intervalMs };
  await browser.storage.session.set({ [ATTEMPT]: attempt });
  return status();
}

async function poll(attemptId: string) {
  const attempt = await pendingAttempt();
  if (!attempt || attempt.id !== attemptId || attempt.nextPollAt > Date.now()) return status();
  await requireGithubPermissions();
  // Persist the next deadline before contacting GitHub, even if the request times out.
  attempt.nextPollAt = Date.now() + attempt.intervalMs;
  await browser.storage.session.set({ [ATTEMPT]: attempt });
  try {
    const result = await pollDeviceCode(attempt.clientId, attempt, fetch);
    if (result.status === 'pending') {
      attempt.intervalMs = result.intervalMs;
      attempt.nextPollAt = Date.now() + result.intervalMs;
      await browser.storage.session.set({ [ATTEMPT]: attempt });
    } else {
      await writeStorage(() => browser.storage.local.set({ [CONNECTION]: { clientId: attempt.clientId, token: result.token } satisfies Connection }));
      await browser.storage.session.remove(ATTEMPT);
      await clearAccountBrief();
    }
  } catch (error) {
    if (error instanceof GithubDeviceError && error.reconnect) await browser.storage.session.remove(ATTEMPT);
    throw error;
  }
  return status();
}

export function getGithubAccessToken(rejectedToken?: string): Promise<string> {
  return run(async () => {
    await requireGithubPermissions();
    const stored = await connection();
    const token = stored?.token;
    if (!stored || !token) throw new Error(RECONNECT);
    if (token.accessToken !== rejectedToken && (token.expiresAt === undefined || token.expiresAt > Date.now() + 60_000)) {
      return token.accessToken;
    }
    try {
      if (!token.refreshToken) throw new GithubDeviceError(RECONNECT, true);
      const updated = await renewGithubToken(stored.clientId, token.refreshToken, fetch);
      await writeStorage(() => browser.storage.local.set({ [CONNECTION]: { clientId: stored.clientId, token: updated } satisfies Connection }));
      return updated.accessToken;
    } catch (error) {
      if (error instanceof GithubDeviceError && error.reconnect) {
        await writeStorage(() => browser.storage.local.set({ [CONNECTION]: { clientId: stored.clientId } satisfies Connection }));
        await dropExpiredGithubBriefData();
      }
      throw error;
    }
  });
}

export function executeGithubCommand(message: GithubMessage): Promise<GithubConnectionStatus> {
  let action: () => Promise<GithubConnectionStatus>;
  switch (message?.type) {
    case 'github-status': action = status; break;
    case 'github-start': action = () => start(message.clientId); break;
    case 'github-poll': action = () => poll(message.attemptId); break;
    case 'github-cancel':
      action = async () => {
        if ((await pendingAttempt())?.id === message.attemptId) await browser.storage.session.remove(ATTEMPT);
        return status();
      };
      break;
    case 'github-disconnect':
      action = async () => {
        await browser.storage.session.remove(ATTEMPT);
        await writeStorage(() => browser.storage.local.remove(CONNECTION));
        await clearAccountBrief();
        return status();
      };
      break;
  }
  return run(action).catch((error: unknown) => {
    if (error instanceof GithubDeviceError) throw error;
    throw new Error('GitHub could not complete the request. Try again.');
  });
}
