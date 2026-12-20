import type { BriefLanguage } from '../core/brief-language';
import { daysUntil, localDateKey } from '../core/dates';
import { garminCopy } from './garmin-copy';
import type { GarminSummary } from './models';

const HOUR = 60 * 60;

export function fitnessDuration(seconds: number, language: BriefLanguage = 'en'): string {
  const { hour, minute } = garminCopy[language];
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} ${hour} ${minutes % 60} ${minute}` : `${minutes} ${minute}`;
}

interface TrainingSuggestion {
  focus: 'Recovery' | 'Easy movement' | 'Regular routine';
  label: string;
  action: string;
  reasons: string[];
}

/** A conservative suggestion from recent Garmin data, kept on the device. */
export function trainingSuggestion(
  summary: GarminSummary | undefined,
  now: Date,
  zone: string,
  language: BriefLanguage = 'en',
): TrainingSuggestion | undefined {
  if (!summary || summary.day !== localDateKey(now, zone)) return;
  const sleep = summary.sleepSeconds && Number.isFinite(summary.sleepSeconds) && summary.sleepSeconds > 0
    ? summary.sleepSeconds : undefined;
  const battery = summary.bodyBattery;
  const hasBattery = battery !== undefined && Number.isFinite(battery) && battery >= 0 && battery <= 100;
  if (!sleep && !hasBattery) return;

  const copy = garminCopy[language];
  const duration = (seconds: number) => fitnessDuration(seconds, language);
  const reasons = [
    ...(sleep ? [`${copy.sleep} ${duration(sleep)}`] : []),
    ...(hasBattery ? [`Body Battery ${battery}/100`] : []),
  ];
  const history = summary.history;
  const nights = history?.sleepSeconds ?? [];
  const averageSleep = nights.length >= 2 ? nights.reduce((sum, seconds) => sum + seconds, 0) / nights.length : undefined;
  if (averageSleep !== undefined) {
    reasons.push(`${copy.averageSleep} ${duration(averageSleep)} ${copy.over} ${nights.length} ${copy.nightUnit}`);
  }
  if (history?.workoutCount && history.workoutSeconds) {
    reasons.push(`${copy.trainingTime} ${duration(history.workoutSeconds)} ${copy.over} ${history.days} ${copy.dayUnit}`);
  }
  const sustainedTraining = history && history.days >= 3
    && (history.workoutCount ?? 0) >= history.days
    && (history.workoutSeconds ?? 0) >= history.days * 45 * 60;
  const workout = summary.workout;
  const workoutDay = workout ? daysUntil(workout.date, now, zone) : undefined;
  const longRecentWorkout = workoutDay !== undefined && workoutDay >= -1 && workoutDay <= 0
    && (workout?.durationSeconds ?? 0) >= 75 * 60;
  if (longRecentWorkout && workout?.durationSeconds) {
    reasons.push(`${copy.latest} ${duration(workout.durationSeconds)}`);
  }
  if ((sleep !== undefined && sleep < 6 * HOUR) || (hasBattery && battery <= 25) || longRecentWorkout) {
    return { focus: 'Recovery', ...copy.recovery, reasons };
  }
  const shortAverageSleep = averageSleep !== undefined && averageSleep < 6.5 * HOUR;
  if (!sleep || !hasBattery || sleep < 7 * HOUR || battery <= 50 || shortAverageSleep || sustainedTraining) {
    return { focus: 'Easy movement', ...copy.easy, reasons };
  }
  return { focus: 'Regular routine', ...copy.routine, reasons };
}
