import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { runPipeline } from '../core/pipeline';
import { isBriefStale, nextBriefAt } from '../core/settings';
import { handleGarminMessage, refreshGarmin } from '../fitness/garmin';
import type { Message } from '../lib/messages';
import { connectGoogle, connectMicrosoft, disconnectAccount, getAccessToken, savePreferences } from '../lib/oauth/accounts';
import { readOnlyFetch } from '../lib/read-only-fetch';
import { loadBrief, loadSettings, loadStatus, saveBrief, saveStatus } from '../lib/storage';
import { providers } from '../providers';
import { sources } from '../sources';

const ALARM = 'daily-brief';
/** A run that "started" longer ago than this is considered dead (e.g. worker killed). */
const STUCK_AFTER_MS = 3 * 60_000;

async function schedule() {
  const settings = await loadSettings();
  const when = nextBriefAt(settings.briefTime, new Date()).getTime();
  await browser.alarms.clear(ALARM);
  await browser.alarms.create(ALARM, { when, periodInMinutes: 24 * 60 });
}

async function generate() {
  const status = await loadStatus();
  if (status.running && status.startedAt && Date.now() - Date.parse(status.startedAt) < STUCK_AFTER_MS) return;

  await saveStatus({ running: true, startedAt: new Date().toISOString() });
  try {
    const settings = await loadSettings();
    const brief = await runPipeline(settings, {
      sources,
      providers,
      fetch: readOnlyFetch((input, init) => fetch(input, init)),
      getAccessToken,
    });
    await saveBrief(brief);
  } finally {
    await saveStatus({ running: false });
  }
}

/** Catch up if the machine was asleep or the browser closed at brief time. */
async function catchUp() {
  const [settings, brief] = await Promise.all([loadSettings(), loadBrief()]);
  if (settings.sources.some((s) => s.enabled) && isBriefStale(brief?.generatedAt, settings.briefTime, new Date())) {
    await generate();
  }
}

export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(async ({ reason }) => {
    await schedule();
    if (reason === 'install') await browser.runtime.openOptionsPage();
  });

  browser.runtime.onStartup.addListener(async () => {
    await schedule();
    await Promise.all([catchUp(), refreshGarmin(true)]);
  });

  browser.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm.name === ALARM) await Promise.all([generate(), refreshGarmin()]);
  });
  browser.runtime.onMessage.addListener(handleGarminMessage);

  // sendResponse + `return true` works the same in Chrome and Firefox.
  browser.runtime.onMessage.addListener((message: Message, _sender, sendResponse) => {
    let job: Promise<void | string>;
    switch (message?.type) {
      case 'refresh': job = generate(); break;
      case 'save-settings': job = savePreferences(message.settings).then(schedule); break;
      case 'connect-microsoft': job = connectMicrosoft(message.clientId, message.accountId); break;
      case 'connect-google': job = connectGoogle(message.accountId); break;
      case 'disconnect-account': job = disconnectAccount(message.accountId); break;
      default: return false;
    }
    job.then(
      (result) => sendResponse(result ?? true),
      (e: unknown) => sendResponse({ error: e instanceof Error ? e.message : String(e) }),
    );
    return true;
  });

  void catchUp();
});
