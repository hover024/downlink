export const DEFAULT_GARMIN_LOOKBACK = 3;
export const MAX_GARMIN_LOOKBACK = 7;

export function normalizeGarminLookback(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(1, Math.min(MAX_GARMIN_LOOKBACK, Math.trunc(value)))
    : DEFAULT_GARMIN_LOOKBACK;
}
