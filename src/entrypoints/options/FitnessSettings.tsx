import { useState } from 'react';
import { garminData } from '../../core/data-permissions';
import { MAX_GARMIN_LOOKBACK } from '../../core/garmin-lookback';
import { GARMIN_PERMISSION } from '../../fitness/garmin-api';
import { sendGarmin } from '../../fitness/messages';
import { clearStravaCard, GARMIN_CARD, saveStravaCard, STRAVA_CARD } from '../../fitness/storage';
import { createStravaDemo, readStravaFile } from '../../fitness/strava';
import { useFitnessCard } from '../../fitness/use-card';
import { requestDataPermissions } from '../../lib/data-consent';

export function FitnessSettings({ dataPermissions, lookbackDays, onChangeLookback }: {
  dataPermissions: boolean;
  lookbackDays: number;
  onChangeLookback: (days: number) => void;
}) {
  const garmin = useFitnessCard(GARMIN_CARD);
  const strava = useFitnessCard(STRAVA_CARD);
  const [apiKey, setApiKey] = useState('');
  const [device, setDevice] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ error: boolean; message: string }>();

  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    setFeedback(undefined);
    try {
      setFeedback({ error: false, message: await action() });
    } catch (error) {
      setFeedback({ error: true, message: error instanceof Error ? error.message : 'Fitness settings could not be updated.' });
    } finally {
      setBusy(false);
    }
  };

  const connect = () => run(async () => {
    const granted = await requestDataPermissions({ origins: [GARMIN_PERMISSION] }, garminData, dataPermissions);
    if (!granted) throw new Error('Allow access to Garmin Connect to read your fitness data.');
    await sendGarmin({ type: 'garmin-connect', apiKey, device });
    setApiKey('');
    setEditing(false);
    return 'Garmin Connect is connected.';
  });

  return (
    <section>
      <h2>Fitness</h2>
      <p className="muted small">Fitness cards stay in this browser and are excluded from the AI brief.</p>
      <div className="source">
        <h3 className="fitness-source-title">Garmin Connect</h3>
        {garmin && !editing ? (
          <>
            <p className="muted small">Connected · Garmin {garmin.device}</p>
            {garmin.error && <p className="small error" role="status">{garmin.error}</p>}
            <div className="fitness-actions">
              <button onClick={() => { setDevice(garmin.device); setEditing(true); }} disabled={busy}>Replace key</button>
              <button onClick={() => void run(async () => {
                await sendGarmin({ type: 'garmin-disconnect' });
                setApiKey('');
                return 'Garmin disconnected and local data cleared.';
              })} disabled={busy}>Disconnect and clear</button>
            </div>
          </>
        ) : (
          <form onSubmit={(event) => { event.preventDefault(); void connect(); }}>
            <div className="grid">
              <label className="field">
                <span className="label">Personal API key</span>
                <input type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} disabled={busy} required />
              </label>
              <label className="field">
                <span className="label">Device model</span>
                <input placeholder="e.g. Forerunner 265" value={device} onChange={(e) => setDevice(e.target.value)} maxLength={80}
                  disabled={busy} required />
              </label>
            </div>
            <div className="fitness-actions">
              <button type="submit" disabled={busy || !apiKey.trim() || !device.trim()}>Connect Garmin</button>
              {editing && <button type="button" disabled={busy} onClick={() => { setEditing(false); setApiKey(''); }}>Cancel</button>}
              <a className="small" href="https://developer.garmin.com/gc-developer-program/personal/personal-api/"
                target="_blank" rel="noreferrer">Get a Personal API key</a>
            </div>
          </form>
        )}
        <label className="field">
          <span className="label">Training history</span>
          <select value={lookbackDays} onChange={(event) => onChangeLookback(Number(event.target.value))}>
            {Array.from({ length: MAX_GARMIN_LOOKBACK }, (_, index) => {
              const days = index + 1;
              return <option key={days} value={days}>{days} {days === 1 ? 'day' : 'days'}</option>;
            })}
          </select>
          <span className="help">Save the setting, then choose Update Garmin in the brief to apply it now.</span>
        </label>
      </div>
      <div className="source">
        <h3 className="fitness-source-title">Strava export</h3>
        <p className="muted small">Choose activities.csv from your Strava account archive.</p>
        {strava && (
          <p className="muted small">
            {strava.demo ? 'Example data' : `${strava.count} activities imported`}
            {strava.skipped > 0 ? ` · ${strava.skipped} rows skipped` : ''}
          </p>
        )}
        <label className="field">
          <span className="label">Strava activity file</span>
          <input type="file" accept=".csv,text/csv" disabled={busy} onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            void run(async () => {
              const next = await readStravaFile(file);
              await saveStravaCard(next);
              return `Imported ${next.count} Strava activities.`;
            });
          }} />
        </label>
        <div className="fitness-actions">
          {!strava && <button onClick={() => void run(async () => {
            await saveStravaCard(createStravaDemo());
            return 'Example activities are ready in the Downlink brief.';
          })} disabled={busy}>Try example data</button>}
          {strava && <button onClick={() => void run(async () => {
            await clearStravaCard();
            return 'Local Strava activity data cleared.';
          })} disabled={busy}>Clear Strava data</button>}
          <a className="small" href="https://support.strava.com/en-us/articles/15401919-how-do-i-export-my-strava-data"
            target="_blank" rel="noreferrer">Export data from Strava</a>
        </div>
      </div>
      {feedback && (
        <p className={feedback.error ? 'small error' : 'small muted'} role={feedback.error ? 'alert' : 'status'}>
          {feedback.message}
        </p>
      )}
    </section>
  );
}
