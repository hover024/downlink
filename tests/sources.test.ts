import { describe, expect, it } from 'vitest';
import { evaluateRules, parseRules } from '../src/sources/reminders';
import { summarizeWeather } from '../src/sources/weather';
import { isDailyForecast, readHourlyForecast, weatherAppearance } from '../src/core/weather-forecast';
import { isBriefStale, nextBriefAt } from '../src/core/settings';

describe('reminders', () => {
  const rules = `
# comments are ignored
2027-03-01 Car lease buyout
2026-12-01 Already past
monthly 20-30 Salary window
monthly 15 Send incubator emails
`;

  it('parses dates and monthly rules, reports junk lines', () => {
    const { rules: parsed, invalid } = parseRules(`${rules}\nnot a rule`);
    expect(parsed).toHaveLength(4);
    expect(invalid).toEqual(['not a rule']);
  });

  it('shows countdowns within the horizon and monthly rules on matching days', () => {
    const { rules: parsed } = parseRules(rules);
    const items = evaluateRules(parsed, new Date('2026-12-15T08:00:00+01:00'), 'Europe/Warsaw', 120);
    expect(items.map((i) => [i.title, i.meta?.daysLeft])).toEqual([
      ['Car lease buyout', 76],
      ['Send incubator emails', undefined],
    ]);
  });

  it('respects the horizon', () => {
    const { rules: parsed } = parseRules('2027-03-01 Far away');
    expect(evaluateRules(parsed, new Date('2026-12-15T08:00:00+01:00'), 'Europe/Warsaw', 30)).toEqual([]);
  });
});

describe('weather', () => {
  const hours = Array.from({ length: 48 }, (_, i) => {
    const day = i < 24 ? '2026-12-15' : '2026-12-16';
    return `${day}T${String(i % 24).padStart(2, '0')}:00`;
  });
  const data = {
    hourly: {
      time: hours,
      temperature_2m: hours.map(() => 4),
      precipitation_probability: hours.map((_, i) => (i === 14 ? 70 : 10)),
      wind_speed_10m: hours.map((_, i) => (i === 12 ? 32 : 12)),
      wind_gusts_10m: hours.map(() => 40),
      cloud_cover: hours.map((_, i) => (i >= 21 && i < 27 ? 10 : 90)),
      weather_code: hours.map((_, index) => index === 14 ? 61 : 2),
    },
    daily: {
      time: ['2026-12-15', '2026-12-16'],
      temperature_2m_max: [5.4, 3],
      temperature_2m_min: [0.6, -1],
      precipitation_sum: [1.23, 0],
      sunrise: ['2026-12-15T08:11', '2026-12-16T08:12'],
      sunset: ['2026-12-15T15:31', '2026-12-16T15:31'],
      weather_code: [61, 2],
    },
  };

  it('summarizes daytime conditions', () => {
    const [day] = summarizeWeather(data, { place: 'Gdańsk', latitude: 0, longitude: 0, preset: 'general' }, '2026-12-15', '2026-12-16');
    expect(day?.meta).toMatchObject({ tempMinC: 1, tempMaxC: 5, rainChanceMaxPct: 70, windMaxKmh: 32, sunset: '15:31' });
  });

  it('adds night cloud cover for the astronomy preset', () => {
    const items = summarizeWeather(data, { place: 'Przywidz', latitude: 0, longitude: 0, preset: 'astronomy' }, '2026-12-15', '2026-12-16');
    expect(items[1]?.meta).toMatchObject({ cloudCoverAvgPct: 10, cloudCoverMaxPct: 10 });
  });

  it('provides local hours, conditions and temperatures for today’s illustrated forecast', () => {
    const [day, cycling] = summarizeWeather(data, { place: 'Test city', latitude: 0, longitude: 0, preset: 'cycling' }, '2026-12-15', '2026-12-16');
    expect(isDailyForecast(day!)).toBe(true);
    expect(isDailyForecast(cycling!)).toBe(false);
    expect(weatherAppearance(Number(day?.meta?.weatherCode)).scene).toBe('rain');
    const hourly = readHourlyForecast(day!);
    expect(hourly).toHaveLength(24);
    expect(hourly[14]).toEqual({ time: '14:00', temperature: 4, rain: 70, code: 61 });
    expect(hourly.at(-1)?.time).toBe('23:00');
  });
});

describe('schedule', () => {
  it('computes the next run and detects a missed one', () => {
    const now = new Date(2026, 11, 15, 9, 0);
    expect(nextBriefAt('07:30', now)).toEqual(new Date(2026, 11, 16, 7, 30));
    expect(isBriefStale(new Date(2026, 11, 14, 7, 30).toISOString(), '07:30', now)).toBe(true);
    expect(isBriefStale(new Date(2026, 11, 15, 7, 31).toISOString(), '07:30', now)).toBe(false);
  });
});
