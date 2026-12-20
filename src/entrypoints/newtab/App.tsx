import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import type { BriefRefresh } from '../../core/brief-refresh';
import { normalizeSettings, type Settings } from '../../core/settings';
import type { BriefResult } from '../../core/types';
import { send } from '../../lib/messages';
import { loadBrief, loadBriefRefresh, loadReconnectAccounts, loadSettings, loadStatus, onKeyChange, type RunStatus } from '../../lib/storage';
import { BriefView } from './BriefView';
import { sampleBrief } from './demo';

export function App() {
  const [brief, setBrief] = useState<BriefResult | null>(null);
  const [refresh, setRefresh] = useState<BriefRefresh | null>(null);
  const [demo, setDemo] = useState<BriefResult | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [status, setStatus] = useState<RunStatus>({ running: false });
  const [loaded, setLoaded] = useState(false);
  const [reconnect, setReconnect] = useState<string[]>([]);
  const [refreshError, setRefreshError] = useState<string>();

  useEffect(() => {
    void Promise.all([loadBrief(), loadSettings(), loadStatus(), loadReconnectAccounts(), loadBriefRefresh()]).then(([b, s, st, ids, f]) => {
      setBrief(b);
      setSettings(s);
      setStatus(st);
      setReconnect(ids);
      setRefresh(f);
      setLoaded(true);
    });
    const offs = [
      onKeyChange<BriefResult>('brief', setBrief),
      onKeyChange<BriefRefresh | null>('briefRefresh', setRefresh),
      onKeyChange<RunStatus>('status', (v) => setStatus(v ?? { running: false })),
      onKeyChange<Settings>('settings', (v) => setSettings(normalizeSettings(v))),
      onKeyChange<string[]>('oauthReconnect', (ids) => setReconnect(ids ?? [])),
    ];
    return () => offs.forEach((off) => off());
  }, []);

  if (!loaded) return null;

  const configured = !!settings && settings.sources.some((s) => s.enabled);

  return (
    <BriefView
      brief={demo ?? (configured ? brief : null)}
      demo={!!demo}
      configured={configured}
      running={status.running}
      reconnectAccounts={settings?.accounts.filter((account) => reconnect.includes(account.accountId)) ?? []}
      refreshError={refreshError}
      refresh={configured ? refresh : null}
      onToggleDemo={() => setDemo((current) => current ? null : sampleBrief())}
      onRefresh={() => {
        setRefreshError(undefined);
        void send({ type: 'refresh' }).catch(() => setRefreshError('Downlink could not refresh the brief. Try again.'));
      }}
      onOpenSettings={() => void browser.runtime.openOptionsPage()}
    />
  );
}
