import { backgroundTheme } from '../../core/background-theme';
import { GARMIN_CARD, STRAVA_CARD } from '../../fitness/storage';
import { useFitnessCard } from '../../fitness/use-card';
import { FitnessPanel } from './FitnessPanel';
import { useEffect, useState } from 'react';
import type { BriefRefresh } from '../../core/brief-refresh';
import { localDateKey } from '../../core/dates';
import { paymentItemKey } from '../../core/payment-items';
import type { Account, BriefItem, BriefResult } from '../../core/types';
import { isDailyForecast } from '../../core/weather-forecast';
import type { BackgroundResult } from '../../lib/daily-background';
import { send } from '../../lib/messages';
import type { GithubReviews } from '../../lib/oauth/github-reviews';
import { demoBackground, sampleGarmin } from './demo';
import { BRIEF_LAYOUTS, normalizeBriefLayout, type BriefLayout } from './layout';
import { WeatherPanel } from './WeatherPanel';

interface Props {
  brief: BriefResult | null;
  demo: boolean;
  layout: BriefLayout;
  onChangeLayout: (layout: BriefLayout) => void;
  dailyBackground: boolean;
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
const receivedDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

function PaidButton({ item, onMarkPaid }: { item: BriefItem; onMarkPaid: (item: BriefItem) => void }) {
  return <button className="mark-paid small" aria-label={`Оплачено: ${item.title}`} onClick={() => onMarkPaid(item)}>Оплачено</button>;
}

function RawItem({ item, onMarkPaid }: { item: BriefItem; onMarkPaid?: (item: BriefItem) => void }) {
  const when = item.start && !item.allDay && item.kind === 'event' ? time(item.start) : null;
  const isPayment = Boolean(paymentItemKey(item));
  const isMail = item.sourceId === 'gmail' || item.sourceId === 'm365-mail' || isPayment;
  const received = isMail && item.start && Number.isFinite(Date.parse(item.start)) ? receivedDate.format(new Date(item.start)) : null;
  const left = typeof item.meta?.daysLeft === 'number' ? `${item.meta.daysLeft} d` : null;
  const { amount, currency, dueDate, overdue, confidence } = item.meta ?? {};
  const pdfAvailable = typeof item.meta?.attachmentNames === 'string' && /\.pdf(?:,|$)/i.test(item.meta.attachmentNames);
  const paymentDetails = [
    typeof amount === 'number' ? `${amount.toLocaleString()} ${currency ?? ''}`.trim() : '',
    typeof dueDate === 'string' ? `${overdue ? 'Просрочено с' : 'Оплатить до'} ${dueDate}` : '',
    confidence === 'low' ? `Сумма и срок не найдены в тексте${pdfAvailable ? ' · Есть PDF' : ''}` : '',
  ].filter(Boolean).join(' · ');
  return (
    <li className="raw-item">
      <span className="raw-when">{when ?? received ?? left ?? '·'}</span>
      <span>
        {item.url ? (
          <a href={item.url} target="_blank" rel="noreferrer">
            {item.title}
          </a>
        ) : (
          item.title
        )}
        {isMail && item.meta?.unread === true && <span className="unread-label small">Unread</span>}
        {isPayment && paymentDetails && <strong className="payment-details small">{paymentDetails}</strong>}
        {item.detail && <span className="muted"> — {item.detail}</span>}
        {onMarkPaid && isPayment && <PaidButton item={item} onMarkPaid={onMarkPaid} />}
      </span>
    </li>
  );
}

export function BriefView({
  brief, demo, layout, onChangeLayout, dailyBackground, configured, running, reconnectAccounts, refreshError, refresh,
  reviews, reviewError, checkingReviews, onCheckReviews, onMarkPaid, onToggleDemo, onRefresh, onOpenSettings,
}: Props) {
  const now = useClock();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const day = localDateKey(now, zone);
  const photoTheme = backgroundTheme(brief, day, zone);
  const garmin = useFitnessCard(GARMIN_CARD);
  const strava = useFitnessCard(STRAVA_CARD);
  const [background, setBackground] = useState<BackgroundResult>({});
  const [changingPhoto, setChangingPhoto] = useState(false);
  const photo = demo ? demoBackground : dailyBackground ? background.photo : undefined;

  useEffect(() => {
    if (!dailyBackground || demo) return;
    let active = true;
    void send({ type: 'daily-background', change: false }).then(
      (result) => { if (active) setBackground(result); },
      () => { if (active) setBackground({ error: 'Downlink could not load a background photo.' }); },
    );
    return () => { active = false; };
  }, [day, dailyBackground, demo, photoTheme]);

  const changePhoto = async () => {
    setChangingPhoto(true);
    try {
      setBackground(await send({ type: 'daily-background', change: true }));
    } catch {
      setBackground((current) => ({ ...current, error: 'Downlink could not load a background photo.' }));
    } finally {
      setChangingPhoto(false);
    }
  };
  const empty = !configured && !garmin && !strava;
  const doc = brief?.document ?? null;
  const refreshFailed = !demo && Boolean(refresh?.errors.length);
  const usingLastBrief = refreshFailed && Boolean(brief?.groups.length) && brief?.generatedAt !== refresh?.attemptedAt;
  const byId = new Map((brief?.items ?? []).map((i) => [i.id, i]));

  // Keep the outcome visible for successful sources that found nothing.
  const forecasts = brief && Number.isFinite(Date.parse(brief.generatedAt)) && localDateKey(new Date(brief.generatedAt), zone) === day
    ? brief.items.filter(isDailyForecast) : [];
  const forecastIds = new Set(forecasts.map(({ id }) => id));
  const rawGroups = (brief?.groups ?? []).filter((group) => !doc || group.privacy === 'local' || group.itemIds.length === 0
    || group.itemIds.some((id) => paymentItemKey(byId.get(id))))
    .flatMap((group) => {
      const itemIds = group.itemIds.filter((id) => !forecastIds.has(id));
      return itemIds.length || !group.itemIds.length ? [{ ...group, itemIds }] : [];
    });
  const weatherPanel = forecasts.length > 0 ? (
    <div className="weather-stack">{forecasts.map((forecast) => <WeatherPanel key={forecast.id} forecast={forecast} />)}</div>
  ) : null;
  const reviewPanel = !demo && (reviews || reviewError) ? (
    <section className="card review-card" aria-label="GitHub review requests">
      <h2>GitHub review requests <span className="tag">local only</span></h2>
      {reviewError && <p className="problems small" role="alert">{reviewError}</p>}
      {reviews?.items.length ? (
        <ul>{reviews.items.map((item) => <RawItem key={item.id} item={item} />)}</ul>
      ) : reviews && <p className="source-empty small muted">No unread review requests.</p>}
      {reviews && <div className="small muted">Checked {time(reviews.checkedAt)}</div>}
    </section>
  ) : null;
  const fitnessPanel = demo || garmin || strava
    ? <FitnessPanel garmin={demo ? sampleGarmin(now, zone) : garmin} strava={demo ? undefined : strava} now={now} demo={demo} />
    : null;
  const showSidebar = layout === 'dashboard' && Boolean(weatherPanel || reviewPanel || fitnessPanel) && Boolean(doc || rawGroups.length);

  return (
    <main className={photo ? 'page with-photo' : 'page'} data-layout={layout}>
      {photo && (
        <div className="brief-backdrop" aria-hidden="true">
          <img src={photo.image} alt="" />
        </div>
      )}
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
          {!demo && dailyBackground && (
            <button disabled={changingPhoto} onClick={() => void changePhoto()}>
              {changingPhoto ? 'Finding photo…' : 'Change photo'}
            </button>
          )}
          <label className="layout-control">
            <span>Layout</span>
            <select value={layout} onChange={(event) => onChangeLayout(normalizeBriefLayout(event.target.value))}>
              {Object.entries(BRIEF_LAYOUTS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <button onClick={onOpenSettings}>Settings</button>
        </nav>
      </header>

      {demo && <p className="demo-label small">Demo · Sample data</p>}
      {!demo && dailyBackground && background.error && <p role="status" className="background-status small">{background.error}</p>}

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
      {!showSidebar && reviewPanel}
      {!showSidebar && weatherPanel}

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

      <div className={showSidebar ? 'brief-workspace has-sidebar' : 'brief-workspace'}>
        <div className="brief-stream">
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
                        const payments = [...new Set(b.itemIds)].map((id) => byId.get(id))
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
        </div>
        {showSidebar && (
          <aside className="brief-sidebar" aria-label="Weather, reviews and fitness">
            {weatherPanel}
            {reviewPanel}
            {fitnessPanel}
          </aside>
        )}
      </div>
      {!showSidebar && fitnessPanel}

      {brief && !demo && (
        <footer className="meta small muted">
          {refreshFailed && !usingLastBrief ? 'Attempted' : 'Updated'} {time(brief.generatedAt)}
          {brief.model && <> · {brief.model}</>}
          {brief.usage && <> · {brief.usage.inputTokens + brief.usage.outputTokens} tokens</>}
          {brief.llmRetried && <> · Retried after the output limit was reached</>}
        </footer>
      )}
      {photo && (
        <div className="photo-credit small muted">
          {photo.place} {' · '}
          <a href={photo.fileUrl} target="_blank" rel="noreferrer">{photo.title}</a>
          {photo.author && <> · {photo.author}</>}
          {' · '}{photo.licenseUrl ? <a href={photo.licenseUrl} target="_blank" rel="noreferrer">{photo.license}</a> : photo.license}
        </div>
      )}
    </main>
  );
}
