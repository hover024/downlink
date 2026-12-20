import { STORAGE_KEYS } from '../../lib/storage-keys';
import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import type { BriefRefresh } from '../../core/brief-refresh';
import { briefLanguage } from '../../core/brief-language';
import { normalizeSettings, type Settings } from '../../core/settings';
import type { BriefResult } from '../../core/types';
import { send } from '../../lib/messages';
import { GITHUB_CONNECTION_KEY, GITHUB_SOURCE_ID } from '../../lib/oauth/github-config';
import type { GithubReviews } from '../../sources/github-reviews';
import { loadBrief, loadBriefRefresh, loadGithubReviews, loadReconnectAccounts, loadSettings, loadStatus, onKeyChange, type RunStatus } from '../../lib/storage';
import { BriefView } from './BriefView';
import { useSourceBriefPanels } from './source-panels';
import { sampleBrief } from './demo';
import { BRIEF_LAYOUT_KEY, loadBriefLayout, normalizeBriefLayout, saveBriefLayout, type BriefLayout } from './layout';

export function App() {
  const [brief, setBrief] = useState<BriefResult | null>(null);
  const [refresh, setRefresh] = useState<BriefRefresh | null>(null);
  const [demo] = useState<BriefResult | null>(() =>
    new URLSearchParams(location.search).get('demo') === '1' ? sampleBrief() : null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [status, setStatus] = useState<RunStatus>({ running: false });
  const [loaded, setLoaded] = useState(false);
  const [reconnect, setReconnect] = useState<string[]>([]);
  const [refreshError, setRefreshError] = useState<string>();
  const [githubConnected, setGithubConnected] = useState(false);
  const [reviews, setReviews] = useState<GithubReviews | null>(null);
  const [checkingReviews, setCheckingReviews] = useState(false);
  const [reviewError, setReviewError] = useState<string>();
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
      onKeyChange<BriefResult>(STORAGE_KEYS.brief, setBrief),
      onKeyChange<BriefLayout>(BRIEF_LAYOUT_KEY, (value) => setLayout(normalizeBriefLayout(value))),
      onKeyChange<BriefRefresh | null>(STORAGE_KEYS.briefRefresh, setRefresh),
      onKeyChange<GithubReviews | null>(STORAGE_KEYS.githubReviews, setReviews),
      onKeyChange<RunStatus>(STORAGE_KEYS.status, (v) => setStatus(v ?? { running: false })),
      onKeyChange<Settings>(STORAGE_KEYS.settings, (v) => setSettings(normalizeSettings(v))),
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
      void send({ type: 'github-status' }).then(
        ({ connected }) => { if (active) setGithubConnected(connected); },
        () => { if (active) setGithubConnected(false); },
      );
    };
    const off = onKeyChange(GITHUB_CONNECTION_KEY, sync);
    sync();
    void loadGithubReviews().then((result) => { if (active) setReviews(result); });
    return () => { active = false; off(); };
  }, [githubEnabled]);

  const configured = !!settings && settings.sources.some((source) => source.enabled);
  useEffect(() => {
    if (!loaded || !configured || demo) return;
    const catchUp = () => {
      if (document.visibilityState === 'visible') void send({ type: 'catch-up' }).catch(() => undefined);
    };
    catchUp();
    document.addEventListener('visibilitychange', catchUp);
    window.addEventListener('focus', catchUp);
    window.addEventListener('online', catchUp);
    return () => {
      document.removeEventListener('visibilitychange', catchUp);
      window.removeEventListener('focus', catchUp);
      window.removeEventListener('online', catchUp);
    };
  }, [loaded, configured, demo]);
  const language = briefLanguage(settings?.language);
  const panels = useSourceBriefPanels(demo ?? (configured ? brief : null), settings?.sources ?? [], language, !!demo, setRefreshError);
  if (!loaded) return null;

  return (
    <BriefView
      panels={panels}
      demo={!!demo}
      language={language}
      garminLookback={settings?.garminLookbackDays}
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
      onExitDemo={() => location.replace('./brief.html')}
      onRefresh={() => {
        setRefreshError(undefined);
        void send({ type: 'refresh' }).catch(() => setRefreshError('Downlink could not refresh the brief. Try again.'));
      }}
      onOpenSettings={() => void browser.runtime.openOptionsPage()}
    />
  );
}
