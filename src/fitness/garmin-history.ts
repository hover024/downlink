import type { GarminSummary } from './models';

const DAY_MS = 86_400_000;

export function garminHistoryWindow(summary?: GarminSummary) {
  if (!summary) return;
  const last = new Date(`${summary.day}T00:00:00Z`);
  if (!Number.isFinite(last.getTime())) return;

  const days = summary.history?.days ?? 1;
  return {
    days,
    first: new Date(last.getTime() - (days - 1) * DAY_MS),
    last,
    nights: summary.history?.sleepSeconds.length ?? Number((summary.sleepSeconds ?? 0) > 0),
    workouts: summary.history ? summary.history.workoutCount
      : summary.unavailable.includes('Latest workout') ? undefined : Number(summary.workout?.date === summary.day),
  };
}
