import { localDateKey } from '../core/dates';
import type { BriefItem } from '../core/types';
import { HOURLY_FORECAST_KEY, type HourlyForecast } from '../core/weather-forecast';
import type { SourceIntegration } from './integration';

type Preset = 'general' | 'cycling' | 'astronomy';

export interface WeatherConfig {
  [key: string]: string | number | undefined;
  place: string;
  latitude: number;
  longitude: number;
  preset: Preset;
}

interface OpenMeteoResponse {
  hourly: {
    time: string[];
    temperature_2m: number[];
    precipitation_probability: number[];
    wind_speed_10m: number[];
    wind_gusts_10m: number[];
    cloud_cover: number[];
    weather_code?: (number | null)[];
  };
  daily: {
    time: string[];
    temperature_2m_max: number[];
    temperature_2m_min: number[];
    precipitation_sum: number[];
    sunrise: string[];
    sunset: string[];
    weather_code?: (number | null)[];
  };
}

const round = (n: number) => Math.round(n);
const max = (xs: number[]) => (xs.length ? Math.max(...xs) : 0);
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** Hourly values whose local time `YYYY-MM-DDTHH:00` falls in [from, to). */
function slice(data: OpenMeteoResponse['hourly'], key: keyof Omit<OpenMeteoResponse['hourly'], 'time'>, from: string, to: string) {
  const out: number[] = [];
  data.time.forEach((t, i) => {
    if (t >= from && t < to) {
      const v = data[key]?.[i];
      if (typeof v === 'number') out.push(v);
    }
  });
  return out;
}

export function summarizeWeather(data: OpenMeteoResponse, config: WeatherConfig, today: string, tomorrow: string): BriefItem[] {
  const di = data.daily.time.indexOf(today);
  if (di < 0) throw new Error('Forecast does not cover today');
  const h = data.hourly;
  const dayFrom = `${today}T08:00`;
  const dayTo = `${today}T20:00`;

  const code = data.daily.weather_code?.[di];
  const hourly = h.time.flatMap((time, index): HourlyForecast[] => {
    const temperature = h.temperature_2m[index];
    if (!time.startsWith(`${today}T`) || typeof temperature !== 'number' || !Number.isFinite(temperature)) return [];
    const rain = h.precipitation_probability[index];
    const weatherCode = h.weather_code?.[index];
    return [{
      time: time.slice(11, 16), temperature: round(temperature),
      ...(Number.isFinite(rain) ? { rain } : {}),
      ...(typeof weatherCode === 'number' && Number.isFinite(weatherCode) ? { code: weatherCode } : {}),
    }];
  });
  const meta = {
    tempMinC: round(data.daily.temperature_2m_min[di]!),
    tempMaxC: round(data.daily.temperature_2m_max[di]!),
    precipitationMm: Number(data.daily.precipitation_sum[di]!.toFixed(1)),
    rainChanceMaxPct: round(max(slice(h, 'precipitation_probability', dayFrom, dayTo))),
    windMaxKmh: round(max(slice(h, 'wind_speed_10m', dayFrom, dayTo))),
    gustMaxKmh: round(max(slice(h, 'wind_gusts_10m', dayFrom, dayTo))),
    sunrise: data.daily.sunrise[di]!.slice(11),
    sunset: data.daily.sunset[di]!.slice(11),
    ...(typeof code === 'number' && Number.isFinite(code) ? { weatherCode: code } : {}),
    ...(hourly.length ? { [HOURLY_FORECAST_KEY]: JSON.stringify(hourly) } : {}),
  } satisfies Record<string, number | string>;

  const items: BriefItem[] = [
    {
      id: `day:${today}`,
      sourceId: 'weather',
      kind: 'weather',
      title: `Weather today in ${config.place}`,
      detail: `${meta.tempMinC}…${meta.tempMaxC}°C, rain chance up to ${meta.rainChanceMaxPct}%, wind up to ${meta.windMaxKmh} km/h (gusts ${meta.gustMaxKmh}).`,
      meta,
    },
  ];

  if (config.preset === 'cycling') {
    items.push({
      id: `cycling:${today}`,
      sourceId: 'weather',
      kind: 'weather',
      title: 'Riding conditions 08:00–20:00',
      detail:
        'Judge whether today is good for a bike ride: cold below ~3°C, wind above ~30 km/h or rain chance above ~50% make it a poor day.',
      meta: { tempMaxC: meta.tempMaxC, windMaxKmh: meta.windMaxKmh, gustMaxKmh: meta.gustMaxKmh, rainChanceMaxPct: meta.rainChanceMaxPct },
    });
  }

  if (config.preset === 'astronomy') {
    const night = slice(h, 'cloud_cover', `${today}T21:00`, `${tomorrow}T03:00`);
    items.push({
      id: `night:${today}`,
      sourceId: 'weather',
      kind: 'weather',
      title: `Night sky tonight over ${config.place}`,
      detail: 'Cloud cover from 21:00 to 03:00. Under ~25% average is a good observing night.',
      meta: { cloudCoverAvgPct: round(avg(night)), cloudCoverMaxPct: round(max(night)), sunset: meta.sunset },
    });
  }

  return items;
}

export const weatherSource: SourceIntegration<WeatherConfig> = {
  dataPermissions: { collect: ['locationInfo'], modelWhenFull: [] },
  id: 'weather',
  name: 'Weather (Open-Meteo)',
  description: 'Today’s forecast for one place, with optional cycling or astronomy focus. Free, no key needed.',
  defaultPrivacy: 'full',
  defaultConfig: { place: 'Gdańsk', latitude: 54.352, longitude: 18.6466, preset: 'general' },
  requiredOrigins: () => ['https://api.open-meteo.com/*'],
  settings: [
    { key: 'place', label: 'Place name', type: 'text', required: true },
    { key: 'latitude', label: 'Latitude', type: 'number', step: 0.0001, min: -90, max: 90 },
    { key: 'longitude', label: 'Longitude', type: 'number', step: 0.0001, min: -180, max: 180 },
    {
      key: 'preset',
      label: 'Focus',
      type: 'select',
      options: [
        { value: 'general', label: 'General' },
        { value: 'cycling', label: 'Cycling: wind and rain during the day' },
        { value: 'astronomy', label: 'Astronomy: cloud cover tonight' },
      ],
    },
  ],

  async collect(config, ctx) {
    const url = new URL('https://api.open-meteo.com/v1/forecast');
    url.searchParams.set('latitude', String(config.latitude));
    url.searchParams.set('longitude', String(config.longitude));
    url.searchParams.set('timezone', ctx.timeZone);
    url.searchParams.set('forecast_days', '2');
    url.searchParams.set('hourly', 'temperature_2m,precipitation_probability,wind_speed_10m,wind_gusts_10m,cloud_cover,weather_code');
    url.searchParams.set('daily', 'temperature_2m_max,temperature_2m_min,precipitation_sum,sunrise,sunset,weather_code');

    const res = await ctx.fetch(url, { signal: ctx.signal });
    if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
    const data = (await res.json()) as OpenMeteoResponse;

    const today = localDateKey(ctx.now, ctx.timeZone);
    const tomorrow = localDateKey(new Date(ctx.now.getTime() + 86_400_000), ctx.timeZone);
    return summarizeWeather(data, config, today, tomorrow);
  },
};
