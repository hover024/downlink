import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { accountData } from '../core/data-permissions';
import { modelHostPermission } from '../core/host-permissions';
import { runPipeline } from '../core/pipeline';
import { isBriefStale, nextBriefAt } from '../core/settings';
import { handleGarminMessage, refreshGarmin } from '../fitness/garmin';
import type { Message } from '../lib/messages';
import { requireDataPermissions, requireSiteAccess } from '../lib/data-consent';
import {
  connectGoogle, connectMicrosoft, disconnectAccount, getAccessToken, getBriefRevision, saveBriefForRevision, savePreferences,
} from '../lib/oauth/accounts';
import { getGithubAccessToken, handleGithubMessage } from '../lib/oauth/github-account';
import { GITHUB_ACCOUNT_ID } from '../lib/oauth/github-config';
import { readOnlyFetch } from '../lib/read-only-fetch';
import { loadBrief, loadSettings, saveStatus } from '../lib/storage';
import { providers } from '../providers';
import { sources } from '../sources';
import { modelData, sourcePermissions } from '../sources/permissions';

const ALARM = 'daily-brief';
let generation: { revision: number; result: Promise<void> } | undefined;

async function schedule() {
  const settings = await loadSettings();
  const when = nextBriefAt(settings.briefTime, new Date()).getTime();
  await browser.alarms.create(ALARM, { when });
}

function generate(): Promise<void> {
  const revision = getBriefRevision();
  if (generation) {
    const { result, revision: runningRevision } = generation;
    return runningRevision === revision ? result : result.then(generate, generate);
  }
  const result = runGeneration(revision).finally(() => { generation = undefined; });
  generation = { revision, result };
  return result;
}

async function runGeneration(revision: number) {
  const settings = await loadSettings();
  if (!settings.sources.some((source) => source.enabled)) return;
  await saveStatus({ running: true, startedAt: new Date().toISOString() });
  try {
    const brief = await runPipeline(settings, {
      sources,
      providers,
      fetch: readOnlyFetch((input, init) => fetch(input, init)),
      allowSource: async (sourceId, config) => {
        const { data, origins } = sourcePermissions(sources[sourceId]!, config);
        await requireDataPermissions(data);
        await requireSiteAccess(origins);
      },
      getAccessToken: (id, rejectedToken) => id === GITHUB_ACCOUNT_ID
        ? getGithubAccessToken(rejectedToken)
        : requireDataPermissions(accountData).then(() => getAccessToken(id, rejectedToken)),
      allowModel: async () => {
        if (!settings.modelConsent) throw new Error('Enable model sharing in Settings to generate an AI brief.');
        await requireDataPermissions(modelData(settings, sources));
        await requireSiteAccess([modelHostPermission(settings.provider)]);
        if (revision !== getBriefRevision()) throw new Error('Settings changed before the model request.');
      },
    });
    await saveBriefForRevision(brief, revision);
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
  const toolbar = import.meta.env.MANIFEST_VERSION === 3 ? browser.action : browser.browserAction;
  toolbar.onClicked.addListener(() => browser.tabs.create({ url: browser.runtime.getURL('/newtab.html') }));

  browser.runtime.onInstalled.addListener(async ({ reason }) => {
    await schedule();
    if (reason === 'install') await browser.runtime.openOptionsPage();
  });

  browser.runtime.onStartup.addListener(async () => {
    await schedule();
    await Promise.all([catchUp(), refreshGarmin(true)]);
  });

  browser.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm.name === ALARM) await Promise.all([schedule(), catchUp(), refreshGarmin()]);
  });
  browser.runtime.onMessage.addListener(handleGarminMessage);
  browser.runtime.onMessage.addListener(handleGithubMessage);

  // sendResponse + `return true` works the same in Chrome and Firefox.
  browser.runtime.onMessage.addListener((message: Message, _sender, sendResponse) => {
    let job: Promise<void | string>;
    switch (message?.type) {
      case 'refresh': job = generate(); break;
      case 'save-settings': job = savePreferences(message.settings).then(schedule); break;
      case 'connect-microsoft':
        job = requireDataPermissions(accountData).then(() => connectMicrosoft(message.clientId, message.accountId));
        break;
      case 'connect-google':
        job = requireDataPermissions(accountData).then(() => connectGoogle(message.accountId));
        break;
      case 'disconnect-account': job = disconnectAccount(message.accountId); break;
      default: return false;
    }
    job.then(
      (result) => sendResponse(result ?? true),
      (e: unknown) => sendResponse({ error: e instanceof Error ? e.message : String(e) }),
    );
    return true;
  });

  // The worker can be unloaded while a run is in progress.
  void Promise.all([
    browser.alarms.get(ALARM).then((alarm) => alarm ? undefined : schedule()),
    saveStatus({ running: false }).then(catchUp),
  ]).catch(console.error);
});
