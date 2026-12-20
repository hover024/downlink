import { textFor } from '../../i18n/text';
import { useState } from 'react';
import type { BriefLanguage } from '../../core/brief-language';
import { garminCopy } from '../../fitness/garmin-copy';
import { garminHistoryWindow } from '../../fitness/garmin-history';
import { send } from '../../lib/messages';
import type { GarminCard, StravaCard, Workout } from '../../fitness/models';
import { fitnessDuration, trainingSuggestion } from '../../fitness/training-suggestion';

function workoutStats(workout: Workout, language: BriefLanguage): string {
  const shortDate = new Intl.DateTimeFormat(language, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const km = new Intl.NumberFormat(language, { maximumFractionDigits: 2, style: 'unit', unit: 'kilometer' });
  const date = shortDate.format(new Date(`${workout.date}T00:00:00Z`));
  const distance = workout.distanceKm !== undefined ? km.format(workout.distanceKm) : undefined;
  const time = workout.durationSeconds !== undefined ? fitnessDuration(workout.durationSeconds, language) : undefined;
  return [date, distance, time].filter(Boolean).join(' · ');
}

export function FitnessPanel({ garmin, strava, now, zone, language, lookback, demo = false }: {
  garmin?: GarminCard; strava?: StravaCard; now: Date; zone: string; language: BriefLanguage; lookback?: number; demo?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  if (!garmin && !strava) return null;

  const refresh = async () => {
    setBusy(true);
    setError(false);
    try {
      await send({ type: 'garmin-refresh' });
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  const summary = garmin?.summary;
  const copy = garminCopy[language];
  const t = textFor(language);
  const suggestion = trainingSuggestion(summary, now, zone, language);
  const history = garminHistoryWindow(summary);
  const range = new Intl.DateTimeFormat(language, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const labels: Record<string, string> = { 'Latest workout': copy.latest, Sleep: copy.sleep, 'Sleep history': copy.sleepHistory };
  return (
    <div className="sections fitness-panels" aria-label={t("Local fitness data")}>
      {garmin && (
        <section className="card fitness-garmin">
          <div className="fitness-header">
            <h2>Garmin Connect</h2>
            {!demo && <button onClick={() => void refresh()} disabled={busy}>{busy ? copy.updating : copy.update}</button>}
          </div>
          <dl className="fitness-metrics">
            <div>
              <dt>{copy.sleep}</dt>
              <dd>{summary?.sleepSeconds !== undefined ? fitnessDuration(summary.sleepSeconds, language) : '—'}</dd>
            </div>
            <div>
              <dt>Body Battery</dt>
              <dd>{summary?.bodyBattery !== undefined ? `${summary.bodyBattery} / 100` : '—'}</dd>
            </div>
          </dl>
          <div className="training-suggestion">
            <h3>{copy.training}</h3>
            {suggestion ? (
              <>
                <strong>{suggestion.label}</strong>
                <p>{suggestion.action}</p>
                <p className="small muted">{suggestion.reasons.join(' · ')}</p>
              </>
            ) : <p className="small muted">{copy.noSuggestion}</p>}
          </div>
          <div className="fitness-workout">
            <div className="small muted">{copy.latest}</div>
            {summary?.workout ? (
              <>
                <div>{summary.workout.name}</div>
                <div className="small muted">{workoutStats(summary.workout, language)}</div>
              </>
            ) : <div className="small muted">{copy.noWorkout}</div>}
          </div>
          {summary?.unavailable.length ? (
            <p className="small muted">{copy.unavailable}: {summary.unavailable.map((entry) => labels[entry] ?? entry).join(', ')}.</p>
          ) : null}
          {garmin.error ? (
            <details className="source-preview small fitness-error">
              <summary>{copy.updateError}</summary>
              <p>{garmin.error}</p>
            </details>
          ) : error && <p className="small fitness-error" role="status">{copy.updateError}</p>}
          <footer className="small muted fitness-meta">
            {history && (
              <div className="fitness-history">
                <strong>{copy.history} · {range.formatRange(history.first, history.last)}</strong>
                <span>{copy.nights} {history.nights}/{history.days} · {copy.workouts} {history.workouts ?? '—'}</span>
                {!demo && lookback !== undefined && history.days !== lookback && <span>{copy.pending(lookback)}</span>}
              </div>
            )}
            Garmin {garmin.device}
            {summary && <> · {copy.updated} {new Date(summary.syncedAt).toLocaleString(language)}</>}
          </footer>
        </section>
      )}
      {strava && (
        <section className="card">
          <div className="fitness-header">
            <h2>{t("Strava export")}</h2>
            {strava.demo && <span className="tag">{t("example data")}</span>}
          </div>
          {strava.recent.length > 0 ? (
            <ul className="fitness-activities">
              {strava.recent.map((workout) => (
                <li key={workout.id}>
                  <div>{workout.name}</div>
                  <div className="small muted">{workoutStats(workout, language)}</div>
                </li>
              ))}
            </ul>
          ) : <p className="small muted">{t("This export has no activities.")}</p>}
          <footer className="small muted fitness-meta">
            {t('{shown} of {total} activities', { shown: strava.recent.length, total: strava.count })}
            {!strava.demo && <> · {t('Imported {date}', { date: new Date(strava.importedAt).toLocaleDateString(language) })}</>}
            {strava.skipped > 0 && <> · {t('{count} skipped', { count: strava.skipped })}</>}
          </footer>
        </section>
      )}
    </div>
  );
}
