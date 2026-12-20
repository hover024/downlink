import { STORE_BUILD } from '../core/store-build';
import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { nextRefresh, shouldCatchUp } from '../core/brief-refresh';
import { describeGeneration, type BriefGenerationFeedback } from '../lib/brief-feedback';
import { accountData } from '../core/data-permissions';
import { modelHostPermission } from '../core/host-permissions';
import { runPipeline } from '../core/pipeline';
import { nextBriefAt } from '../core/settings';
import { connectGarmin, disconnectGarmin, refreshGarmin } from '../fitness/garmin';
import { GARMIN_CARD, readFitnessCard, STRAVA_CARD } from '../fitness/storage';
import { messageListener, type MessageHandlers } from '../lib/messages';
import { requireDataPermissions, requireSiteAccess } from '../lib/data-consent';
import { dailyBackground } from '../lib/daily-background';
import {
  connectGoogle, connectMicrosoft, disconnectAccount, getAccessToken,
} from '../lib/oauth/accounts';
import { executeGithubCommand, getGithubAccessToken } from '../lib/oauth/github-account';
import { GITHUB_ACCOUNT_ID, GITHUB_SOURCE_ID } from '../lib/oauth/github-config';
import { checkGithubReviews } from '../sources/github-reviews';
import { setPaymentPaid } from '../lib/payments/storage';
import { readOnlyFetch } from '../lib/read-only-fetch';
import { getBriefRevision, getGithubRevision, loadBrief, loadBriefRefresh, loadSettings, saveBriefForRevision, savePreferences, saveStatus } from '../lib/storage';
import { providers } from '../providers';
import { sources } from '../sources';
import { modelData, sourcePermissions } from '../sources/permissions';

const ALARM = 'daily-brief';
const RETRY_ALARM = 'brief-retry';
const BRIEF_PAGE = '/brief.html';
let generation: Promise<BriefGenerationFeedback> | undefined;
let scheduleCheck: { resuming: boolean; done: Promise<void> } | undefined;

async function openBrief() {
  const url = browser.runtime.getURL(BRIEF_PAGE);
  const contexts = await browser.runtime.getContexts?.({ contextTypes: ['TAB'], documentUrls: [url], incognito: false });
  const tab = contexts?.find(({ tabId }) => tabId >= 0);
  if (tab) {
    try {
      await browser.tabs.update(tab.tabId, { active: true });
      return;
    } catch {
      // The tab can be closed after reading the contexts.
    }
  }
  await browser.tabs.create({ url });
}

async function openScheduledBrief() {
  const settings = await loadSettings();
  if (!settings.openBriefOnSchedule) return;
  if (settings.sources.some((source) => source.enabled && sources[source.sourceId])) {
    await openBrief();
  } else if (!STORE_BUILD) {
    const cards = await Promise.all([readFitnessCard(GARMIN_CARD), readFitnessCard(STRAVA_CARD)]);
    if (cards.some(Boolean)) await openBrief();
  }
}

async function schedule() {
  const settings = await loadSettings();
  const when = nextBriefAt(settings.briefTime, new Date()).getTime();
  await browser.alarms.create(ALARM, { when });
}

function generate(): Promise<BriefGenerationFeedback> {
  if (generation) return generation;
  generation = (async () => {
    for (;;) {
      const revision = getBriefRevision();
      const result = await runGeneration(revision);
      if (revision === getBriefRevision()) return result;
    }
  })().finally(() => { generation = undefined; });
  return generation;
}

async function runGeneration(revision: number): Promise<BriefGenerationFeedback> {
  const [settings, previous, previousRefresh] = await Promise.all([loadSettings(), loadBrief(), loadBriefRefresh()]);
  const githubRevision = getGithubRevision();
  const modelName = settings.provider.id === 'anthropic' ? 'Claude' : 'the model';
  if (!settings.sources.some((source) => source.enabled && sources[source.sourceId])) {
    return { message: `No request sent to ${modelName}. Enable a source to generate a brief.`, warning: true };
  }
  await saveStatus({ running: true, startedAt: new Date().toISOString() });
  try {
    const sourceIds = new Set(settings.sources.filter(({ enabled }) => enabled).map(({ sourceId }) => sourceId));
    const localStates = new Map(await Promise.all([...sourceIds].map(async (id) =>
      [id, await sources[id]?.loadLocalState?.()] as const)));
    const generationSettings = STORE_BUILD ? { ...settings, dailyBackground: false } : settings;
    const { transientFailure, modelRequest, ...brief } = await runPipeline(generationSettings, {
      sources,
      providers,
      fetch: readOnlyFetch((input, init) => fetch(input, init)),
      includeItem: (item) => localStates.get(item.sourceId)?.includeItem(item) ?? true,
      allowSource: async (sourceId, config) => {
        const { data, origins } = sourcePermissions(sources[sourceId]!, config, settings.accounts);
        await requireDataPermissions(data);
        await requireSiteAccess(origins);
      },
      getAccessToken: (id, rejectedToken) => id === GITHUB_ACCOUNT_ID
        ? getGithubAccessToken(rejectedToken)
        : requireDataPermissions(accountData).then(() => getAccessToken(id, rejectedToken)),
      allowModel: async (sourceIds) => {
        await requireDataPermissions(modelData(settings, sources));
        await requireSiteAccess([modelHostPermission(settings.provider)]);
        if (revision !== getBriefRevision()) throw new Error('Settings changed before the model request.');
        if (sourceIds.some((id) => localStates.get(id)?.isCurrent() === false)) {
          throw new Error('Local source state changed before the model request.');
        }
        if (sourceIds.includes(GITHUB_SOURCE_ID) && githubRevision !== getGithubRevision()) {
          throw new Error('GitHub changed before the model request.');
        }
      },
    });
    const refresh = nextRefresh(brief, previous, previousRefresh, settings.briefTime, new Date(), transientFailure);
    const keepLastBrief = transientFailure && !brief.groups.length && Boolean(previous?.groups.length);
    const feedback = describeGeneration(brief, { name: modelName, consent: settings.modelConsent, request: modelRequest, language: settings.language });
    if (!await saveBriefForRevision(brief, revision, { refresh, keepLastBrief, githubRevision })) {
      return { message: `${feedback.message} Settings changed before the result could be saved.`, warning: true };
    }
    await scheduleRetry();
    return feedback;
  } finally {
    await saveStatus({ running: false });
  }
}

/** The alarm, startup and foreground events can arrive together. */
function catchUp(resuming = false): Promise<void> {
  if (scheduleCheck) {
    const { done, resuming: alreadyResuming } = scheduleCheck;
    return resuming && !alreadyResuming ? done.then(() => catchUp(true)) : done;
  }
  if (generation) return generation.then(() => undefined);

  const done = checkSchedule(resuming).finally(() => { scheduleCheck = undefined; });
  scheduleCheck = { resuming, done };
  return done;
}

async function checkSchedule(resuming: boolean) {
  const [settings, brief, refresh] = await Promise.all([loadSettings(), loadBrief(), loadBriefRefresh()]);
  if (!settings.sources.some((source) => source.enabled && sources[source.sourceId])) {
    await browser.alarms.clear(RETRY_ALARM);
  } else if (shouldCatchUp(brief, refresh, settings.briefTime, new Date(), resuming)) {
    await generate();
  } else {
    await scheduleRetry();
  }
}

async function scheduleRetry() {
  const refresh = await loadBriefRefresh();
  if (refresh?.retryAt) {
    await browser.alarms.create(RETRY_ALARM, { when: Math.max(refresh.retryAt, Date.now() + 1000) });
  } else {
    await browser.alarms.clear(RETRY_ALARM);
  }
}

export default defineBackground(() => {
  const toolbar = import.meta.env.MANIFEST_VERSION === 3 ? browser.action : browser.browserAction;
  toolbar.onClicked.addListener(() => { void openBrief().catch(console.error); });

  browser.runtime.onInstalled.addListener(async ({ reason }) => {
    await schedule();
    if (reason === 'install') await browser.tabs.create({ url: browser.runtime.getURL(BRIEF_PAGE) });
  });

  browser.runtime.onStartup.addListener(async () => {
    await Promise.all([schedule(), catchUp(true), STORE_BUILD ? undefined : refreshGarmin(true)]);
  });

  browser.windows?.onFocusChanged?.addListener((windowId) => {
    if (windowId !== browser.windows.WINDOW_ID_NONE) return catchUp(true).catch(console.error);
  });

  browser.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm.name === ALARM) await Promise.all([schedule(), catchUp(), STORE_BUILD ? undefined : refreshGarmin(), openScheduledBrief()]);
    else if (alarm.name === RETRY_ALARM) await catchUp();
  });
  const handlers: Partial<MessageHandlers> = {
    refresh: generate,
    'catch-up': () => catchUp(true),
    'check-reviews': checkGithubReviews,
    'set-payment-paid': ({ key, paid }) => setPaymentPaid(key, paid),
    'save-settings': async ({ settings }) => {
      const revision = await savePreferences(settings);
      await schedule();
      return revision;
    },
    'connect-microsoft': ({ clientId, accountId }) => requireDataPermissions(accountData).then(() => connectMicrosoft(clientId, accountId)),
    'disconnect-account': ({ accountId }) => disconnectAccount(accountId),
    'github-status': executeGithubCommand,
    'github-start': executeGithubCommand,
    'github-poll': executeGithubCommand,
    'github-cancel': executeGithubCommand,
    'github-disconnect': executeGithubCommand,
  };
  if (!STORE_BUILD) {
    handlers['daily-background'] = ({ change }) => (generation?.catch(() => undefined) ?? Promise.resolve())
      .then(() => dailyBackground(change));
    handlers['connect-google'] = ({ accountId }) => requireDataPermissions(accountData).then(() => connectGoogle(accountId));
    handlers['garmin-connect'] = ({ apiKey, device }) => connectGarmin(apiKey, device);
    handlers['garmin-disconnect'] = disconnectGarmin;
    handlers['garmin-refresh'] = () => refreshGarmin();
  }
  browser.runtime.onMessage.addListener(messageListener(handlers));

  // The worker can be unloaded while a run is in progress.
  void Promise.all([
    browser.alarms.get(ALARM).then((alarm) => alarm ? undefined : schedule()),
    saveStatus({ running: false }).then(() => catchUp()),
  ]).catch(console.error);
});
