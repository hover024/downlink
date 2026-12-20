import { describe, expect, it } from 'vitest';
import { briefLanguage } from '../src/core/brief-language';
import { garminHistoryWindow } from '../src/fitness/garmin-history';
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

  it('localizes a cached recommendation without changing the training decision', () => {
    const history = { days: 7, sleepSeconds: [8 * 3600, 5 * 3600, 5 * 3600], workoutCount: 0, workoutSeconds: 0 };
    expect(trainingSuggestion({ ...fresh, history }, now, 'Europe/Warsaw', briefLanguage('ru-RU'))).toMatchObject({
      focus: 'Easy movement',
      label: 'Лёгкая активность',
      reasons: ['Сон 8 ч 0 мин', 'Body Battery 75/100', 'Средний сон 6 ч 0 мин за 3 ноч.'],
    });
  });

  it('reports the actual inclusive range and distinguishes missing from zero workouts', () => {
    const history = { days: 7, sleepSeconds: [5 * 3600, 6 * 3600], workoutCount: 0 };
    const summary = { ...fresh, day: '2026-11-03', history };
    expect(garminHistoryWindow(summary)).toEqual({
      days: 7, first: new Date('2026-10-28'), last: new Date('2026-11-03'), nights: 2, workouts: 0,
    });
    expect(garminHistoryWindow({ ...summary, history: { ...history, workoutCount: undefined } })?.workouts).toBeUndefined();
    expect(garminHistoryWindow(fresh)).toMatchObject({ days: 1, nights: 1 });
  });
});
