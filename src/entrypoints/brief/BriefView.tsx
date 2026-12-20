import { UiLanguage } from '../../i18n/language';
import { textFor } from '../../i18n/text';
import { backgroundTheme } from '../../core/background-theme';
import { GARMIN_CARD, STRAVA_CARD } from '../../fitness/storage';
import { useFitnessCard } from '../../fitness/use-card';
import { FitnessPanel } from './FitnessPanel';
import { useEffect, useMemo, useState } from 'react';
import type { BriefLanguage } from '../../core/brief-language';
import type { BriefRefresh } from '../../core/brief-refresh';
import { localDateKey } from '../../core/dates';
import type { Account, BriefItem } from '../../core/types';
import { isDailyForecast } from '../../core/weather-forecast';
import { modelErrorMessage } from '../../i18n/model-error';
import type { BackgroundResult } from '../../lib/daily-background';
import { send } from '../../lib/messages';
import type { GithubReviews } from '../../sources/github-reviews';
import type { BriefPanels } from './source-panels';
import { briefClockFormat } from './clock-format';
import { demoBackground, sampleGarmin } from './demo';
import { BRIEF_LAYOUTS, normalizeBriefLayout, type BriefLayout } from './layout';
import { MailList, SummaryBullet } from './SourceLists';
import { WeatherPanel } from './WeatherPanel';

interface Props {
  panels: BriefPanels;
  demo: boolean;
  language: BriefLanguage;
  garminLookback?: number;
  layout: BriefLayout;
  onChangeLayout: (layout: BriefLayout) => void;
  dailyBackground: boolean;
  displayLocale?: string;
  configured: boolean;
  running: boolean;
  reconnectAccounts: Account[];
  refreshError?: string;
  refresh: BriefRefresh | null;
  reviews: GithubReviews | null;
  reviewError?: string;
  checkingReviews: boolean;
  onCheckReviews?: () => void;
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


function RawItem({ item, time, language }: { item: BriefItem; time: (value: string) => string; language: BriefLanguage }) {
  const t = textFor(language);
  const when = item.start && !item.allDay && item.kind === 'event' ? time(item.start) : null;
  const left = typeof item.meta?.daysLeft === 'number' ? t('{days} d', { days: item.meta.daysLeft }) : null;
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

export function BriefView({
  panels, demo, language, garminLookback, layout, onChangeLayout, dailyBackground, displayLocale,
  configured, running, reconnectAccounts, refreshError, refresh,
  reviews, reviewError, checkingReviews, onCheckReviews, onToggleDemo, onRefresh, onOpenSettings,
}: Props) {
  const { brief } = panels;
  const t = textFor(language);
  const now = useClock();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const clock = useMemo(() => briefClockFormat(displayLocale, zone), [displayLocale, zone]);
  const time = (value: string | number) => {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? clock.time(date) : '—';
  };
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
      () => { if (active) setBackground({ error: t('Downlink could not load a background photo.') }); },
    );
    return () => { active = false; };
  }, [day, dailyBackground, demo, photoTheme]);

  const changePhoto = async () => {
    setChangingPhoto(true);
    try {
      setBackground(await send({ type: 'daily-background', change: true }));
    } catch {
      setBackground((current) => ({ ...current, error: t('Downlink could not load a background photo.') }));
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
  const rawGroups = (brief?.groups ?? []).filter((group) => !panels.hiddenGroups.has(group.instanceId)
    && (!doc || group.privacy === 'local' || group.itemIds.length === 0))
    .flatMap((group) => {
      const itemIds = group.itemIds.filter((id) => !forecastIds.has(id));
      return itemIds.length || !group.itemIds.length ? [{ ...group, itemIds }] : [];
    });
  const weatherPanel = forecasts.length > 0 ? (
    <div className="weather-stack">
      {forecasts.map((forecast) => <WeatherPanel key={forecast.id} forecast={forecast} clock={clock} now={now} timeZone={zone} />)}
    </div>
  ) : null;
  const reviewPanel = !demo && (reviews || reviewError) ? (
    <section className="card review-card" aria-label={t("GitHub review requests")}>
      <h2>{t('GitHub review requests')} <span className="tag">{t("local only")}</span></h2>
      {reviewError && <p className="problems small" role="alert">{reviewError}</p>}
      {reviews?.items.length ? (
        <ul>{reviews.items.map((item) => <RawItem key={item.id} item={item} time={time} language={language} />)}</ul>
      ) : reviews && <p className="source-empty small muted">{t("No unread review requests.")}</p>}
      {reviews && <div className="small muted">{t('Checked at {time}', { time: time(reviews.checkedAt) })}</div>}
    </section>
  ) : null;
  const fitnessPanel = demo || garmin || strava
    ? <FitnessPanel garmin={demo ? sampleGarmin(now, zone) : garmin} strava={demo ? undefined : strava}
        now={now} zone={zone} language={language} lookback={garminLookback} demo={demo} />
    : null;
  const showSidebar = layout === 'dashboard' && Boolean(weatherPanel || reviewPanel || fitnessPanel)
    && Boolean(doc || rawGroups.length || panels.panels);

  return (
    <UiLanguage language={language}>
    <main className={photo ? 'page with-photo' : 'page'} data-layout={layout}>
      {photo && (
        <div className="brief-backdrop" aria-hidden="true">
          <img src={photo.image} alt="" />
        </div>
      )}
      <header className="top">
        <div lang={clock.locale}>
          <div className="date">{clock.date(now)}</div>
          <div className="clock">{clock.time(now)}</div>
        </div>
        <nav className="actions" aria-label={t("Brief actions")}>
          {(demo || !empty) && <button onClick={onToggleDemo}>{demo ? t('Exit demo') : t('Try demo')}</button>}
          {!demo && (
            <button onClick={onRefresh} disabled={running || !configured} title={t("Collect data and write a new brief")}>
              {running ? t('Updating…') : t('Refresh')}
            </button>
          )}
          {!demo && onCheckReviews && (
            <button onClick={onCheckReviews} disabled={checkingReviews}>
              {checkingReviews ? t('Checking reviews…') : t('Check for reviews')}
            </button>
          )}
          {!demo && dailyBackground && (
            <button disabled={changingPhoto} onClick={() => void changePhoto()}>
              {changingPhoto ? t('Finding photo…') : t('Change photo')}
            </button>
          )}
          <label className="layout-control">
            <span>{t("Layout")}</span>
            <select value={layout} onChange={(event) => onChangeLayout(normalizeBriefLayout(event.target.value))}>
              {Object.entries(BRIEF_LAYOUTS).map(([id, name]) => <option key={id} value={id}>{t(name)}</option>)}
            </select>
          </label>
          <button onClick={onOpenSettings}>{t("Settings")}</button>
        </nav>
      </header>

      {demo && <p className="demo-label small">{t("Demo · Sample data")}</p>}
      {!demo && dailyBackground && background.error && <p role="status" className="background-status small">{t(background.error)}</p>}

      {!demo && reconnectAccounts.length > 0 && (
        <aside className="problems small" aria-label={t("Account connections")}>
          {reconnectAccounts.map((account) => <div key={account.accountId}>{t('Reconnect {name}.', { name: account.label })}</div>)}
          <button onClick={onOpenSettings}>{t("Manage accounts")}</button>
        </aside>
      )}
      {!demo && refreshError && <p className="problems small" role="alert">{t(refreshError)}</p>}
      {refreshFailed && (
        <aside className="problems small" role="status">
          <div>{usingLastBrief ? t('Showing the last successful brief. The latest refresh failed.') : t('The brief could not be refreshed.')}</div>
          {refresh?.retryAt && <div>{t('Downlink will retry at {time}.', { time: time(refresh.retryAt) })}</div>}
          {usingLastBrief && refresh?.errors.map((error) => <div key={error.instanceId}>{error.label}: {error.message}</div>)}
        </aside>
      )}
      {!showSidebar && reviewPanel}
      {!showSidebar && weatherPanel}

      {!demo && empty && (
        <section className="empty">
          <h1>{t("Your morning brief lives here.")}</h1>
          <p className="muted">{t("Open a sample brief or set up your own calendar, inbox, weather and reminders.")}</p>
          <div className="actions">
            <button className="primary" onClick={onToggleDemo}>{t("Try demo")}</button>
            <button onClick={onOpenSettings}>{t("Set up Downlink")}</button>
          </div>
        </section>
      )}

      {configured && !brief && (
        <section className="empty">
          <p className="muted">{running ? t('Writing your first brief…') : t('No brief yet.')}</p>
        </section>
      )}

      <div className={showSidebar ? 'brief-workspace has-sidebar' : 'brief-workspace'}>
        <div className="brief-stream">
          {doc && (
            <article className="brief">
              {doc.headline && <h1 className="headline">{doc.headline}</h1>}
              <div className="sections">
                {panels.sections.map((s, si) => (
                  <section key={si} className="card">
                    <h2>{s.title}</h2>
                    <ul>
                      {s.bullets.map((bullet, index) => <SummaryBullet key={index} bullet={bullet} items={byId} />)}
                    </ul>
                  </section>
                ))}
              </div>
            </article>
          )}

          {(panels.panels || rawGroups.length > 0) && (
            <div className="sections raw">
              {panels.panels}
              {rawGroups.map((g) => {
                const items = g.itemIds.flatMap((id) => byId.get(id) ?? []);
                const mail = items.length > 0 && items.every(({ sourceId }) => sourceId === 'gmail' || sourceId === 'm365-mail');
                return (
                  <section key={g.instanceId} className={mail ? 'card mail-card' : 'card'}>
                    <h2>
                      {t(g.label)}
                      {g.privacy === 'local' && <span className="tag">{t("local only")}</span>}
                    </h2>
                    {items.length === 0 ? <p className="source-empty small muted">{t("No matching items.")}</p>
                      : mail ? <MailList items={items} language={language} />
                      : <ul>{items.map((item) => <RawItem key={item.id} item={item} time={time} language={language} />)}</ul>}
                  </section>
                );
              })}
            </div>
          )}

          {brief && (brief.errors.length > 0 || brief.llmError) && (
            <aside className="problems small">
              {brief.llmError && <div>{t('Summary')}: {modelErrorMessage(brief.llmError, language)}</div>}
              {brief.errors.map((e) => (
                <div key={e.instanceId}>
                  {e.label}: {e.message}
                </div>
              ))}
            </aside>
          )}
        </div>
        {showSidebar && (
          <aside className="brief-sidebar" aria-label={t("Weather, reviews and fitness")}>
            {weatherPanel}
            {reviewPanel}
            {fitnessPanel}
          </aside>
        )}
      </div>
      {!showSidebar && fitnessPanel}

      {brief && !demo && (
        <footer className="meta small muted">
          {t(refreshFailed && !usingLastBrief ? 'Attempted' : 'Updated')} {time(brief.generatedAt)}
          {brief.model && <> · {brief.model}</>}
          {brief.usage && <> · {t('{count} tokens', { count: brief.usage.inputTokens + brief.usage.outputTokens })}</>}
          {brief.llmRetried && <> · {t('Retried after the output limit was reached')}</>}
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
    </UiLanguage>
  );
}
