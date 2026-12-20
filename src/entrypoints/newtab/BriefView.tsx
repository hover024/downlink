import { GARMIN_CARD, STRAVA_CARD } from '../../fitness/storage';
import { useFitnessCard } from '../../fitness/use-card';
import { FitnessPanel } from './FitnessPanel';
import { useEffect, useState } from 'react';
import type { BriefRefresh } from '../../core/brief-refresh';
import { paymentItemKey } from '../../core/payment-items';
import type { Account, BriefItem, BriefResult } from '../../core/types';
import type { GithubReviews } from '../../lib/oauth/github-reviews';

interface Props {
  brief: BriefResult | null;
  demo: boolean;
  configured: boolean;
  running: boolean;
  reconnectAccounts: Account[];
  refreshError?: string;
  refresh: BriefRefresh | null;
  reviews: GithubReviews | null;
  reviewError?: string;
  checkingReviews: boolean;
  onCheckReviews?: () => void;
  onMarkPaid?: (item: BriefItem) => void;
  onToggleDemo: () => void;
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

function PaidButton({ item, onMarkPaid }: { item: BriefItem; onMarkPaid: (item: BriefItem) => void }) {
  return <button className="mark-paid small" aria-label={`Оплачено: ${item.title}`} onClick={() => onMarkPaid(item)}>Оплачено</button>;
}

function RawItem({ item, onMarkPaid }: { item: BriefItem; onMarkPaid?: (item: BriefItem) => void }) {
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
        {onMarkPaid && paymentItemKey(item) && <PaidButton item={item} onMarkPaid={onMarkPaid} />}
      </span>
    </li>
  );
}

export function BriefView({
  brief, demo, configured, running, reconnectAccounts, refreshError, refresh,
  reviews, reviewError, checkingReviews, onCheckReviews, onMarkPaid, onToggleDemo, onRefresh, onOpenSettings,
}: Props) {
  const now = useClock();
  const garmin = useFitnessCard(GARMIN_CARD);
  const strava = useFitnessCard(STRAVA_CARD);
  const empty = !configured && !garmin && !strava;
  const doc = brief?.document ?? null;
  const refreshFailed = !demo && Boolean(refresh?.errors.length);
  const usingLastBrief = refreshFailed && Boolean(brief?.groups.length) && brief?.generatedAt !== refresh?.attemptedAt;
  const byId = new Map((brief?.items ?? []).map((i) => [i.id, i]));

  // Keep the outcome visible for successful sources that found nothing.
  const rawGroups = (brief?.groups ?? []).filter((g) => !doc || g.privacy === 'local' || g.itemIds.length === 0
    || g.itemIds.some((id) => paymentItemKey(byId.get(id))));

  return (
    <main className="page">
      <header className="top">
        <div>
          <div className="date">{now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</div>
          <div className="clock">{now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
        </div>
        <nav className="actions" aria-label="Brief actions">
          {(demo || !empty) && <button onClick={onToggleDemo}>{demo ? 'Exit demo' : 'Try demo'}</button>}
          {!demo && (
            <button onClick={onRefresh} disabled={running || !configured} title="Collect data and write a new brief">
              {running ? 'Updating…' : 'Refresh'}
            </button>
          )}
          {!demo && onCheckReviews && (
            <button onClick={onCheckReviews} disabled={checkingReviews}>
              {checkingReviews ? 'Checking reviews…' : 'Check for reviews'}
            </button>
          )}
          <button onClick={onOpenSettings}>Settings</button>
        </nav>
      </header>

      {demo && <p className="demo-label small">Demo · Sample data</p>}

      {!demo && reconnectAccounts.length > 0 && (
        <aside className="problems small" aria-label="Account connections">
          {reconnectAccounts.map((account) => <div key={account.accountId}>Reconnect {account.label}.</div>)}
          <button onClick={onOpenSettings}>Manage accounts</button>
        </aside>
      )}
      {!demo && refreshError && <p className="problems small" role="alert">{refreshError}</p>}
      {refreshFailed && (
        <aside className="problems small" role="status">
          <div>{usingLastBrief ? 'Showing the last successful brief. The latest refresh failed.' : 'The brief could not be refreshed.'}</div>
          {refresh?.retryAt && <div>Downlink will retry at {time(new Date(refresh.retryAt).toISOString())}.</div>}
          {usingLastBrief && refresh?.errors.map((error) => <div key={error.instanceId}>{error.label}: {error.message}</div>)}
        </aside>
      )}
      {!demo && (reviews || reviewError) && (
        <section className="card review-card" aria-label="GitHub review requests">
          <h2>GitHub review requests <span className="tag">local only</span></h2>
          {reviewError && <p className="problems small" role="alert">{reviewError}</p>}
          {reviews?.items.length ? (
            <ul>{reviews.items.map((item) => <RawItem key={item.id} item={item} />)}</ul>
          ) : reviews && <p className="source-empty small muted">No unread review requests.</p>}
          {reviews && <div className="small muted">Checked {time(reviews.checkedAt)}</div>}
        </section>
      )}

      {!demo && empty && (
        <section className="empty">
          <h1>Your morning brief lives here.</h1>
          <p className="muted">Open a sample brief or set up your own calendar, inbox, weather and reminders.</p>
          <div className="actions">
            <button className="primary" onClick={onToggleDemo}>Try demo</button>
            <button onClick={onOpenSettings}>Set up Downlink</button>
          </div>
        </section>
      )}

      {configured && !brief && (
        <section className="empty">
          <p className="muted">{running ? 'Writing your first brief…' : 'No brief yet.'}</p>
        </section>
      )}

      {doc && (
        <article className="brief">
          {doc.headline && <h1 className="headline">{doc.headline}</h1>}
          <div className="sections">
            {doc.sections.map((s, si) => (
              <section key={si} className="card">
                <h2>{s.title}</h2>
                <ul>
                  {s.bullets.map((b, bi) => {
                    const link = b.itemIds?.map((id) => byId.get(id)?.url).find(Boolean);
                    const payments = (b.itemIds ?? []).map((id) => byId.get(id))
                      .filter((item): item is BriefItem => Boolean(paymentItemKey(item)));
                    return (
                      <li key={bi} className={`bullet ${b.priority}`}>
                        {link ? (
                          <a href={link} target="_blank" rel="noreferrer">
                            {b.text}
                          </a>
                        ) : (
                          b.text
                        )}
                        {onMarkPaid && payments.map((item) => <PaidButton key={item.id} item={item} onMarkPaid={onMarkPaid} />)}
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
              {g.itemIds.length === 0 ? <p className="source-empty small muted">No matching items.</p> : (
                <ul>
                  {g.itemIds.map((id) => {
                    const item = byId.get(id);
                    return item ? <RawItem key={id} item={item} onMarkPaid={onMarkPaid} /> : null;
                  })}
                </ul>
              )}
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

      {!demo && <FitnessPanel garmin={garmin} strava={strava} />}

      {brief && !demo && (
        <footer className="meta small muted">
          {refreshFailed && !usingLastBrief ? 'Attempted' : 'Updated'} {time(brief.generatedAt)}
          {brief.model && <> · {brief.model}</>}
          {brief.usage && <> · {brief.usage.inputTokens + brief.usage.outputTokens} tokens</>}
        </footer>
      )}
    </main>
  );
}
