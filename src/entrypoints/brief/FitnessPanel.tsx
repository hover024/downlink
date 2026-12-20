import { useState } from 'react';
import { sendGarmin } from '../../fitness/messages';
import type { GarminCard, StravaCard, Workout } from '../../fitness/models';

const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const km = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2, style: 'unit', unit: 'kilometer' });

function duration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}

function workoutStats(workout: Workout): string {
  const date = shortDate.format(new Date(`${workout.date}T00:00:00Z`));
  const distance = workout.distanceKm !== undefined ? km.format(workout.distanceKm) : undefined;
  const time = workout.durationSeconds !== undefined ? duration(workout.durationSeconds) : undefined;
  return [date, distance, time].filter(Boolean).join(' · ');
}

export function FitnessPanel({ garmin, strava }: { garmin?: GarminCard; strava?: StravaCard }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!garmin && !strava) return null;

  const refresh = async () => {
    setBusy(true);
    setError('');
    try {
      await sendGarmin({ type: 'garmin-refresh' });
    } catch {
      setError('Garmin could not update. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const summary = garmin?.summary;
  return (
    <div className="sections fitness-panels" aria-label="Local fitness data">
      {garmin && (
        <section className="card">
          <div className="fitness-header">
            <h2>Garmin Connect</h2>
            <button onClick={() => void refresh()} disabled={busy}>{busy ? 'Updating…' : 'Update Garmin'}</button>
          </div>
          <dl className="fitness-metrics">
            <div>
              <dt>Sleep</dt>
              <dd>{summary?.sleepSeconds !== undefined ? duration(summary.sleepSeconds) : '—'}</dd>
            </div>
            <div>
              <dt>Body Battery</dt>
              <dd>{summary?.bodyBattery !== undefined ? `${summary.bodyBattery} / 100` : '—'}</dd>
            </div>
          </dl>
          <div className="fitness-workout">
            <div className="small muted">Latest workout</div>
            {summary?.workout ? (
              <>
                <div>{summary.workout.name}</div>
                <div className="small muted">{workoutStats(summary.workout)}</div>
              </>
            ) : <div className="small muted">No workout available.</div>}
          </div>
          {summary?.unavailable.length ? <p className="small muted">Unavailable: {summary.unavailable.join(', ')}.</p> : null}
          {(error || garmin.error) && <p className="small fitness-error" role="status">{error || garmin.error}</p>}
          <footer className="small muted fitness-meta">
            Garmin {garmin.device}
            {summary && <> · Updated {new Date(summary.syncedAt).toLocaleString()}</>}
          </footer>
        </section>
      )}
      {strava && (
        <section className="card">
          <div className="fitness-header">
            <h2>Strava export</h2>
            {strava.demo && <span className="tag">example data</span>}
          </div>
          {strava.recent.length > 0 ? (
            <ul className="fitness-activities">
              {strava.recent.map((workout) => (
                <li key={workout.id}>
                  <div>{workout.name}</div>
                  <div className="small muted">{workoutStats(workout)}</div>
                </li>
              ))}
            </ul>
          ) : <p className="small muted">This export has no activities.</p>}
          <footer className="small muted fitness-meta">
            {strava.recent.length} of {strava.count} activities
            {!strava.demo && <> · Imported {new Date(strava.importedAt).toLocaleDateString()}</>}
            {strava.skipped > 0 && <> · {strava.skipped} skipped</>}
          </footer>
        </section>
      )}
    </div>
  );
}
