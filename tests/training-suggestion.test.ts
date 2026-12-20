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
});
