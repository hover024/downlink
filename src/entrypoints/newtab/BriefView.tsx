import { GARMIN_CARD, STRAVA_CARD } from '../../fitness/storage';
import { useFitnessCard } from '../../fitness/use-card';
import { FitnessPanel } from './FitnessPanel';
import { useEffect, useState } from 'react';
import type { Account, BriefItem, BriefResult } from '../../core/types';

interface Props {
  brief: BriefResult | null;
  configured: boolean;
  running: boolean;
  reconnectAccounts: Account[];
  refreshError?: string;
  onRefresh: () => void;
  onOpenSettings: () => void;
}

function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function RawItem({ item }: { item: BriefItem }) {
  const when = item.start && !item.allDay && item.kind === 'event' ? time(item.start) : null;
  const left = typeof item.meta?.daysLeft === 'number' ? `${item.meta.daysLeft} d` : null;
  return (
    <li className="raw-item">
      <span className="raw-when">{when ?? left ?? '·'}</span>
      <span>
        {item.url ? (
          <a href={item.url} target="_blank" rel="noreferrer">
            {item.title}
          </a>
        ) : (
          item.title
        )}
        {item.detail && <span className="muted"> — {item.detail}</span>}
      </span>
    </li>
  );
}

export function BriefView({ brief, configured, running, reconnectAccounts, refreshError, onRefresh, onOpenSettings }: Props) {
  const now = useClock();
  const garmin = useFitnessCard(GARMIN_CARD);
  const strava = useFitnessCard(STRAVA_CARD);
  const doc = brief?.document ?? null;
  const byId = new Map((brief?.items ?? []).map((i) => [i.id, i]));

  // Groups shown raw: local-only sources always, everything when there's no AI summary.
  const rawGroups = (brief?.groups ?? []).filter((g) => g.itemIds.length > 0 && (!doc || g.privacy === 'local'));

  return (
    <main className="page">
      <header className="top">
        <div>
          <div className="date">{now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</div>
          <div className="clock">{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
        </div>
        <nav className="actions">
          <button onClick={onRefresh} disabled={running || !configured} title="Collect data and write a new brief">
            {running ? 'Updating…' : 'Refresh'}
          </button>
          <button onClick={onOpenSettings}>Settings</button>
        </nav>
      </header>

      {reconnectAccounts.length > 0 && (
        <aside className="problems small" aria-label="Microsoft accounts">
          {reconnectAccounts.map((account) => <div key={account.accountId}>Reconnect {account.label}.</div>)}
          <button onClick={onOpenSettings}>Manage accounts</button>
        </aside>
      )}
      {refreshError && <p className="problems small" role="alert">{refreshError}</p>}

      {!configured && (
        <section className="empty" hidden={!!(garmin || strava)}>
          <h1>Your morning brief lives here.</h1>
          <p className="muted">Add a calendar, weather or reminders and an API key, and Downlink writes a short summary every morning.</p>
          <button className="primary" onClick={onOpenSettings}>
            Set up Downlink
          </button>
        </section>
      )}

      {configured && !brief && (
        <section className="empty">
          <p className="muted">{running ? 'Writing your first brief…' : 'No brief yet.'}</p>
        </section>
      )}

      {doc && (
        <article className="brief">
          <h1 className="headline">{doc.headline}</h1>
          <div className="sections">
            {doc.sections.map((s, si) => (
              <section key={si} className="card">
                <h2>{s.title}</h2>
                <ul>
                  {s.bullets.map((b, bi) => {
                    const link = b.itemIds?.map((id) => byId.get(id)?.url).find(Boolean);
                    return (
                      <li key={bi} className={`bullet ${b.priority}`}>
                        {link ? (
                          <a href={link} target="_blank" rel="noreferrer">
                            {b.text}
                          </a>
                        ) : (
                          b.text
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        </article>
      )}

      {rawGroups.length > 0 && (
        <div className="sections raw">
          {rawGroups.map((g) => (
            <section key={g.instanceId} className="card">
              <h2>
                {g.label}
                {g.privacy === 'local' && <span className="tag">local only</span>}
              </h2>
              <ul>
                {g.itemIds.map((id) => {
                  const item = byId.get(id);
                  return item ? <RawItem key={id} item={item} /> : null;
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      {brief && (brief.errors.length > 0 || brief.llmError) && (
        <aside className="problems small">
          {brief.llmError && <div>Summary: {brief.llmError}</div>}
          {brief.errors.map((e) => (
            <div key={e.instanceId}>
              {e.label}: {e.message}
            </div>
          ))}
        </aside>
      )}

      <FitnessPanel garmin={garmin} strava={strava} />

      {brief && (
        <footer className="meta small muted">
          Updated {time(brief.generatedAt)}
          {brief.model && <> · {brief.model}</>}
          {brief.usage && <> · {brief.usage.inputTokens + brief.usage.outputTokens} tokens</>}
        </footer>
      )}
    </main>
  );
}
