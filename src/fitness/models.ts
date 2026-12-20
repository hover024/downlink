export interface Workout {
  id: string;
  name: string;
  date: string;
  distanceKm?: number;
  durationSeconds?: number;
}

export interface GarminSummary {
  day: string;
  syncedAt: string;
  workout?: Workout;
  sleepSeconds?: number;
  bodyBattery?: number;
  unavailable: string[];
  history?: {
    days: number;
    sleepSeconds: number[];
    workoutCount?: number;
    workoutSeconds?: number;
  };
}

export interface GarminCard {
  device: string;
  summary?: GarminSummary;
  error?: string;
}

export interface StravaCard {
  importedAt: string;
  count: number;
  skipped: number;
  recent: Workout[];
  demo?: boolean;
}
