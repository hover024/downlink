import { daysUntil, localDateKey } from '../core/dates';
import type { GarminSummary } from './models';

const HOUR = 60 * 60;

export function fitnessDuration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}

interface TrainingSuggestion {
  focus: 'Recovery' | 'Easy movement' | 'Regular routine';
  action: string;
  reasons: string[];
}

/** A conservative suggestion from recent Garmin data, kept on the device. */
export function trainingSuggestion(
  summary: GarminSummary | undefined,
  now: Date,
  zone: string,
): TrainingSuggestion | undefined {
  if (!summary || summary.day !== localDateKey(now, zone)) return;
  const sleep = summary.sleepSeconds && Number.isFinite(summary.sleepSeconds) && summary.sleepSeconds > 0
    ? summary.sleepSeconds : undefined;
  const battery = summary.bodyBattery;
  const hasBattery = battery !== undefined && Number.isFinite(battery) && battery >= 0 && battery <= 100;
  if (!sleep && !hasBattery) return;

  const reasons = [
    ...(sleep ? [`Sleep ${fitnessDuration(sleep)}`] : []),
    ...(hasBattery ? [`Body Battery ${battery}/100`] : []),
  ];
  const history = summary.history;
  const nights = history?.sleepSeconds ?? [];
  const averageSleep = nights.length >= 2 ? nights.reduce((sum, seconds) => sum + seconds, 0) / nights.length : undefined;
  if (averageSleep !== undefined) reasons.push(`Average sleep ${fitnessDuration(averageSleep)} over ${nights.length} nights`);
  if (history?.workoutCount && history.workoutSeconds) {
    reasons.push(`Training ${fitnessDuration(history.workoutSeconds)} over ${history.days} days`);
  }
  const sustainedTraining = history && history.days >= 3
    && (history.workoutCount ?? 0) >= history.days
    && (history.workoutSeconds ?? 0) >= history.days * 45 * 60;
  const workout = summary.workout;
  const workoutDay = workout ? daysUntil(workout.date, now, zone) : undefined;
  const longRecentWorkout = workoutDay !== undefined && workoutDay >= -1 && workoutDay <= 0
    && (workout?.durationSeconds ?? 0) >= 75 * 60;
  if (longRecentWorkout && workout?.durationSeconds) {
    reasons.push(`Recent workout ${fitnessDuration(workout.durationSeconds)}`);
  }
  if ((sleep !== undefined && sleep < 6 * HOUR) || (hasBattery && battery <= 25) || longRecentWorkout) {
    return { focus: 'Recovery', action: 'Consider a relaxed walk, gentle mobility or a rest day.', reasons };
  }
  const shortAverageSleep = averageSleep !== undefined && averageSleep < 6.5 * HOUR;
  if (!sleep || !hasBattery || sleep < 7 * HOUR || battery <= 50 || shortAverageSleep || sustainedTraining) {
    return { focus: 'Easy movement', action: 'Choose a comfortable walk or an easy spin if you feel up for it.', reasons };
  }
  return { focus: 'Regular routine', action: 'If you feel rested, stick with a familiar session at a comfortable effort.', reasons };
}
