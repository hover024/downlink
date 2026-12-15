import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import type { Settings } from '../../core/settings';
import type { BriefResult } from '../../core/types';
import { send } from '../../lib/messages';
import { loadBrief, loadSettings, loadStatus, onKeyChange, type RunStatus } from '../../lib/storage';
import { BriefView } from './BriefView';

export function App() {
  const [brief, setBrief] = useState<BriefResult | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [status, setStatus] = useState<RunStatus>({ running: false });
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    void Promise.all([loadBrief(), loadSettings(), loadStatus()]).then(([b, s, st]) => {
      setBrief(b);
      setSettings(s);
      setStatus(st);
      setLoaded(true);
    });
    const offs = [
      onKeyChange<BriefResult>('brief', setBrief),
      onKeyChange<RunStatus>('status', (v) => setStatus(v ?? { running: false })),
    ];
    return () => offs.forEach((off) => off());
  }, []);

  if (!loaded) return null;

  const configured = !!settings && settings.sources.some((s) => s.enabled);

  return (
    <BriefView
      brief={brief}
      configured={configured}
      running={status.running}
      onRefresh={() => void send({ type: 'refresh' })}
      onOpenSettings={() => void browser.runtime.openOptionsPage()}
    />
  );
}
