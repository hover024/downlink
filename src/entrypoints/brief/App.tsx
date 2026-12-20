import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import type { BriefRefresh } from '../../core/brief-refresh';
import { briefLanguage } from '../../core/brief-language';
import { PAYMENTS_DUE_SOURCE_ID, paymentItemKey, withoutPaidItems } from '../../core/payment-items';
import { normalizeSettings, type Settings } from '../../core/settings';
import type { BriefItem, BriefResult } from '../../core/types';
import { send } from '../../lib/messages';
import { GITHUB_CONNECTION_KEY, GITHUB_SOURCE_ID } from '../../lib/oauth/github-config';
import { sendGithub } from '../../lib/oauth/github-messages';
import type { GithubReviews } from '../../lib/oauth/github-reviews';
import { usePaidPayments } from '../../lib/payments/use-paid-payments';
import { loadBrief, loadBriefRefresh, loadGithubReviews, loadReconnectAccounts, loadSettings, loadStatus, onKeyChange, type RunStatus } from '../../lib/storage';
import { BriefView } from './BriefView';
import { sampleBrief } from './demo';
import { BRIEF_LAYOUT_KEY, loadBriefLayout, normalizeBriefLayout, saveBriefLayout, type BriefLayout } from './layout';

export function App() {
  const [brief, setBrief] = useState<BriefResult | null>(null);
  const [refresh, setRefresh] = useState<BriefRefresh | null>(null);
  const [demo, setDemo] = useState<BriefResult | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [status, setStatus] = useState<RunStatus>({ running: false });
  const [loaded, setLoaded] = useState(false);
  const [reconnect, setReconnect] = useState<string[]>([]);
  const [refreshError, setRefreshError] = useState<string>();
  const [githubConnected, setGithubConnected] = useState(false);
  const [reviews, setReviews] = useState<GithubReviews | null>(null);
  const [checkingReviews, setCheckingReviews] = useState(false);
  const [reviewError, setReviewError] = useState<string>();
  const { entries: paid, setPaid } = usePaidPayments();
  const [markingPaid, setMarkingPaid] = useState<string[]>([]);
  const [layout, setLayout] = useState<BriefLayout>('cards');
  const githubEnabled = settings?.sources.some((source) => source.sourceId === GITHUB_SOURCE_ID && source.enabled) ?? false;

  useEffect(() => {
    void Promise.all([loadBrief(), loadSettings(), loadStatus(), loadReconnectAccounts(), loadBriefRefresh(), loadBriefLayout()])
      .then(([b, s, st, ids, f, selectedLayout]) => {
        setBrief(b);
        setSettings(s);
        setStatus(st);
        setReconnect(ids);
        setRefresh(f);
        setLayout(selectedLayout);
        setLoaded(true);
      });
    const offs = [
      onKeyChange<BriefResult>('brief', setBrief),
      onKeyChange<BriefLayout>(BRIEF_LAYOUT_KEY, (value) => setLayout(normalizeBriefLayout(value))),
      onKeyChange<BriefRefresh | null>('briefRefresh', setRefresh),
      onKeyChange<GithubReviews | null>('githubReviews', setReviews),
      onKeyChange<RunStatus>('status', (v) => setStatus(v ?? { running: false })),
      onKeyChange<Settings>('settings', (v) => setSettings(normalizeSettings(v))),
      onKeyChange<string[]>('oauthReconnect', (ids) => setReconnect(ids ?? [])),
    ];
    return () => offs.forEach((off) => off());
  }, []);

  useEffect(() => {
    if (!githubEnabled) {
      setGithubConnected(false);
      setReviews(null);
      setReviewError(undefined);
      return;
    }
    let active = true;
    const sync = () => {
      void sendGithub({ type: 'github-status' }).then(
        ({ connected }) => { if (active) setGithubConnected(connected); },
        () => { if (active) setGithubConnected(false); },
      );
    };
    const off = onKeyChange(GITHUB_CONNECTION_KEY, sync);
    sync();
    void loadGithubReviews().then((result) => { if (active) setReviews(result); });
    return () => { active = false; off(); };
  }, [githubEnabled]);

  if (!loaded) return null;

  const configured = !!settings && settings.sources.some((s) => s.enabled);
  const visibleBrief = withoutPaidItems(brief, new Set([...paid.map(({ key }) => key), ...markingPaid]));
  const markPaid = (item: BriefItem) => {
    const key = paymentItemKey(item);
    if (!key || markingPaid.includes(key)) return;
    setRefreshError(undefined);
    setMarkingPaid((keys) => [...keys, key]);
    void setPaid(key, true).catch((error: unknown) => {
      setRefreshError(error instanceof Error ? error.message : 'Не удалось сохранить отметку оплаты.');
    }).finally(() => setMarkingPaid((keys) => keys.filter((entry) => entry !== key)));
  };

  return (
    <BriefView
      brief={demo ?? (configured ? visibleBrief : null)}
      onMarkPaid={demo ? undefined : markPaid}
      demo={!!demo}
      language={briefLanguage(settings?.language)}
      garminLookback={settings?.garminLookbackDays}
      paymentSources={new Set(settings?.sources.filter((source) => source.sourceId === PAYMENTS_DUE_SOURCE_ID)
        .map(({ instanceId }) => instanceId))}
      layout={layout}
      onChangeLayout={(next) => {
        setLayout(next);
        void saveBriefLayout(next).catch(() => loadBriefLayout().then(setLayout));
      }}
      dailyBackground={settings?.dailyBackground ?? false}
      displayLocale={settings?.language}
      configured={configured}
      running={status.running}
      reconnectAccounts={settings?.accounts.filter((account) => reconnect.includes(account.accountId)) ?? []}
      refreshError={refreshError}
      refresh={configured ? refresh : null}
      reviews={githubEnabled ? reviews : null}
      reviewError={githubEnabled ? reviewError : undefined}
      checkingReviews={checkingReviews}
      onCheckReviews={githubEnabled && githubConnected ? () => {
        setReviewError(undefined);
        setCheckingReviews(true);
        void send({ type: 'check-reviews' })
          .catch((error: unknown) => setReviewError(error instanceof Error ? error.message : 'GitHub could not check for reviews.'))
          .finally(() => setCheckingReviews(false));
      } : undefined}
      onToggleDemo={() => setDemo((current) => current ? null : sampleBrief())}
      onRefresh={() => {
        setRefreshError(undefined);
        void send({ type: 'refresh' }).catch(() => setRefreshError('Downlink could not refresh the brief. Try again.'));
      }}
      onOpenSettings={() => void browser.runtime.openOptionsPage()}
    />
  );
}
