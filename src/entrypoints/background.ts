import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { nextRefresh, shouldCatchUp } from '../core/brief-refresh';
import { describeGeneration, type BriefGenerationFeedback } from '../lib/brief-feedback';
import { accountData } from '../core/data-permissions';
import { modelHostPermission } from '../core/host-permissions';
import { paymentItemKey, PAYMENTS_DUE_SOURCE_ID } from '../core/payment-items';
import { runPipeline } from '../core/pipeline';
import { nextBriefAt } from '../core/settings';
import { handleGarminMessage, refreshGarmin } from '../fitness/garmin';
import { GARMIN_CARD, readFitnessCard, STRAVA_CARD } from '../fitness/storage';
import type { Message } from '../lib/messages';
import { requireDataPermissions, requireSiteAccess } from '../lib/data-consent';
import { dailyBackground, type BackgroundResult } from '../lib/daily-background';
import {
  connectGoogle, connectMicrosoft, disconnectAccount, getAccessToken, getBriefRevision, getGithubRevision,
  saveBriefForRevision, savePreferences,
} from '../lib/oauth/accounts';
import { getGithubAccessToken, handleGithubMessage } from '../lib/oauth/github-account';
import { GITHUB_ACCOUNT_ID, GITHUB_SOURCE_ID } from '../lib/oauth/github-config';
import { checkGithubReviews } from '../lib/oauth/github-reviews';
import { paidPaymentsRevision, paidPaymentsSnapshot, setPaymentPaid } from '../lib/payments/storage';
import { readOnlyFetch } from '../lib/read-only-fetch';
import { loadBrief, loadBriefRefresh, loadSettings, saveStatus } from '../lib/storage';
import { providers } from '../providers';
import { sources } from '../sources';
import { modelData, sourcePermissions } from '../sources/permissions';

const ALARM = 'daily-brief';
const RETRY_ALARM = 'brief-retry';
const BRIEF_PAGE = '/brief.html';
let generation: { revision: number; result: Promise<BriefGenerationFeedback> } | undefined;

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
  const [garmin, strava] = await Promise.all([readFitnessCard(GARMIN_CARD), readFitnessCard(STRAVA_CARD)]);
  if (settings.sources.some((source) => source.enabled) || garmin || strava) await openBrief();
}

async function schedule() {
  const settings = await loadSettings();
  const when = nextBriefAt(settings.briefTime, new Date()).getTime();
  await browser.alarms.create(ALARM, { when });
}

function generate(): Promise<BriefGenerationFeedback> {
  const revision = getBriefRevision();
  if (generation) {
    const { result, revision: runningRevision } = generation;
    return runningRevision === revision ? result : result.then(generate, generate);
  }
  const result = runGeneration(revision).finally(() => { generation = undefined; });
  generation = { revision, result };
  return result;
}

async function runGeneration(revision: number): Promise<BriefGenerationFeedback> {
  const [settings, previous, previousRefresh] = await Promise.all([loadSettings(), loadBrief(), loadBriefRefresh()]);
  const githubRevision = getGithubRevision();
  const modelName = settings.provider.id === 'anthropic' ? 'Claude' : 'the model';
  if (!settings.sources.some((source) => source.enabled)) {
    return { message: `No request sent to ${modelName}. Enable a source to generate a brief.`, warning: true };
  }
  await saveStatus({ running: true, startedAt: new Date().toISOString() });
  try {
    const paid = settings.sources.some((source) => source.enabled && source.sourceId === PAYMENTS_DUE_SOURCE_ID)
      ? await paidPaymentsSnapshot() : undefined;
    const { transientFailure, modelRequest, ...brief } = await runPipeline(settings, {
      sources,
      providers,
      fetch: readOnlyFetch((input, init) => fetch(input, init)),
      includeItem: (item) => !paid?.keys.has(paymentItemKey(item) ?? ''),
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
        if (paid && sourceIds.includes(PAYMENTS_DUE_SOURCE_ID) && paid.revision !== paidPaymentsRevision()) {
          throw new Error('Отметки оплаты изменились. Обновите сводку перед отправкой в модель.');
        }
        if (sourceIds.includes(GITHUB_SOURCE_ID) && githubRevision !== getGithubRevision()) {
          throw new Error('GitHub changed before the model request.');
        }
      },
    });
    const refresh = nextRefresh(brief, previous, previousRefresh, settings.briefTime, new Date(), transientFailure);
    const keepLastBrief = transientFailure && Boolean(previous?.groups.length);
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

/** Catch up if the machine was asleep or the browser closed at brief time. */
async function catchUp() {
  const [settings, brief, refresh] = await Promise.all([loadSettings(), loadBrief(), loadBriefRefresh()]);
  if (!settings.sources.some((s) => s.enabled)) {
    await browser.alarms.clear(RETRY_ALARM);
  } else if (shouldCatchUp(brief, refresh, settings.briefTime, new Date())) {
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
    if (reason === 'install') await browser.runtime.openOptionsPage();
  });

  browser.runtime.onStartup.addListener(async () => {
    await schedule();
    await Promise.all([catchUp(), refreshGarmin(true)]);
  });

  browser.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm.name === ALARM) await Promise.all([schedule(), catchUp(), refreshGarmin(), openScheduledBrief()]);
    else if (alarm.name === RETRY_ALARM) await catchUp();
  });
  browser.runtime.onMessage.addListener(handleGarminMessage);
  browser.runtime.onMessage.addListener(handleGithubMessage);

  // sendResponse + `return true` works the same in Chrome and Firefox.
  browser.runtime.onMessage.addListener((message: Message, _sender, sendResponse) => {
    let job: Promise<void | string | number | BriefGenerationFeedback | { background: BackgroundResult }>;
    switch (message?.type) {
      case 'refresh': job = generate(); break;
      case 'daily-background':
        job = (generation?.result.catch(() => undefined) ?? Promise.resolve())
          .then(() => dailyBackground(message.change)).then((background) => ({ background }));
        break;
      case 'check-reviews': job = checkGithubReviews(); break;
      case 'set-payment-paid': job = setPaymentPaid(message.key, message.paid); break;
      case 'save-settings': job = savePreferences(message.settings).then(async (revision) => { await schedule(); return revision; }); break;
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
