import { describe, expect, it } from 'vitest';
import type { GarminSummary } from '../src/fitness/models';
import { trainingSuggestion } from '../src/fitness/training-suggestion';

const now = new Date('2026-12-20T08:30:00Z');
const fresh: GarminSummary = {
  day: '2026-12-20', syncedAt: now.toISOString(), sleepSeconds: 8 * 3600, bodyBattery: 75, unavailable: [],
};
const suggest = (summary: GarminSummary) => trainingSuggestion(summary, now, 'Europe/Warsaw');

describe('local Garmin training suggestions', () => {
  it('uses a fresh sleep and Body Battery reading', () => {
    expect(suggest(fresh)).toMatchObject({ focus: 'Regular routine', reasons: ['Sleep 8 h 0 min', 'Body Battery 75/100'] });
    expect(suggest({ ...fresh, bodyBattery: 22 })?.focus).toBe('Recovery');
  });

  it('uses long recent workouts without treating an older workout as recent', () => {
    const workout = { id: 'fixture', name: 'Evening ride', date: '2026-12-19', durationSeconds: 82 * 60 };
    expect(suggest({ ...fresh, workout })?.focus).toBe('Recovery');
    expect(suggest({ ...fresh, workout: { ...workout, date: '2026-12-17' } })?.focus).toBe('Regular routine');
  });

  it('stays conservative with incomplete data and suppresses suggestions when data is stale', () => {
    expect(suggest({ ...fresh, sleepSeconds: undefined })?.focus).toBe('Easy movement');
    expect(suggest({ ...fresh, day: '2026-12-19' })).toBeUndefined();
    expect(suggest({ ...fresh, sleepSeconds: 0, bodyBattery: undefined })).toBeUndefined();
  });

  it('uses several short nights to suggest easier movement despite good readings today', () => {
    const history = { days: 3, sleepSeconds: [8 * 3600, 5 * 3600, 5 * 3600], workoutCount: 2, workoutSeconds: 5400 };
    expect(suggest({ ...fresh, history })).toMatchObject({
      focus: 'Easy movement',
      reasons: ['Sleep 8 h 0 min', 'Body Battery 75/100', 'Average sleep 6 h 0 min over 3 nights', 'Training 1 h 30 min over 3 days'],
    });
  });

  it('uses accumulated training even if no single workout forces recovery', () => {
    const history = { days: 3, sleepSeconds: [8 * 3600, 8 * 3600, 8 * 3600], workoutCount: 3, workoutSeconds: 3 * 45 * 60 };
    expect(suggest({ ...fresh, history })?.focus).toBe('Easy movement');
    expect(suggest({ ...fresh, history: { ...history, workoutCount: 1 } })?.focus).toBe('Regular routine');
  });
});
