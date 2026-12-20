import type { BriefItem } from './types';

export const HOURLY_FORECAST_KEY = 'hourlyForecast';

export interface HourlyForecast {
  time: string;
  temperature: number;
  rain?: number;
  code?: number;
}

export function isDailyForecast(item: BriefItem): boolean {
  return item.kind === 'weather' && Number.isFinite(item.meta?.tempMinC) && Number.isFinite(item.meta?.tempMaxC);
}

export function readHourlyForecast(item: BriefItem): HourlyForecast[] {
  const raw = item.meta?.[HOURLY_FORECAST_KEY];
  if (typeof raw !== 'string') return [];
  try {
    const rows: unknown = JSON.parse(raw);
    if (!Array.isArray(rows)) return [];
    return rows.filter((row): row is HourlyForecast =>
      row && /^\d{2}:\d{2}$/.test(row.time) && Number.isFinite(row.temperature),
    ).slice(0, 25);
  } catch {
    return [];
  }
}

export function weatherAppearance(code?: number) {
  if (code === 0) return { scene: 'sun', label: 'Clear sky', symbol: '☀' } as const;
  if (code === 1 || code === 2) return { scene: 'partly', label: 'Partly cloudy', symbol: '⛅' } as const;
  if (code === 45 || code === 48) return { scene: 'fog', label: 'Fog', symbol: '≋' } as const;
  if ([71, 73, 75, 77, 85, 86].includes(code ?? -1)) return { scene: 'snow', label: 'Snow', symbol: '❄' } as const;
  if ([95, 96, 99].includes(code ?? -1)) return { scene: 'storm', label: 'Thunderstorms', symbol: 'ϟ' } as const;
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code ?? -1)) {
    return { scene: 'rain', label: 'Rain or drizzle', symbol: '☂' } as const;
  }
  return { scene: 'cloud', label: code === 3 ? 'Overcast' : 'Daily forecast', symbol: '☁' } as const;
}
