import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { BriefItem } from '../src/core/types';
import { HOURLY_FORECAST_KEY } from '../src/core/weather-forecast';
import { briefClockFormat } from '../src/entrypoints/brief/clock-format';
import { WeatherPanel } from '../src/entrypoints/brief/WeatherPanel';

const timeZone = 'Europe/Warsaw';
const now = new Date('2026-12-20T21:10:00Z');

const forecast: BriefItem = {
  id: 'weather:day', title: 'Weather today in Gdańsk', sourceId: 'weather', kind: 'weather',
  meta: {
    tempMaxC: 6, tempMinC: 3, weatherCode: 45, rainChanceMaxPct: 20, windMaxKmh: 12,
    [HOURLY_FORECAST_KEY]: JSON.stringify([
      { time: '21:00', temperature: 4, code: 3 },
      { time: '22:00', temperature: 3, code: 45, rain: 20 },
      { time: '23:00', temperature: 3, code: 45 },
    ]),
  },
};

describe('brief clock', () => {
  it('uses the selected language and hour convention for the local time', () => {
    const russian = briefClockFormat('ru', timeZone);
    expect(russian.date(now)).toBe('воскресенье, 20 декабря');
    expect(russian.time(now)).toBe('22:10');
    expect(briefClockFormat('en-US', timeZone).time(now)).toMatch(/^10:10\s*PM$/);
    expect(briefClockFormat('en-GB', timeZone).time(now)).toBe('22:10');
  });

  it('falls back for malformed legacy settings and formats forecast hours without converting time zones', () => {
    expect(briefClockFormat('ru_RU', timeZone).locale).toBe('en');
    expect(briefClockFormat('ru-RU', timeZone).wallTime('23:00')).toBe('23:00');
    expect(briefClockFormat('en-US', timeZone).wallTime('23:00')).toMatch(/^11:00\s*PM$/);
  });
});

describe('hourly weather in the brief', () => {
  it('localizes dates, labels and weather conditions and skips hours earlier than the current one', () => {
    const markup = renderToStaticMarkup(createElement(WeatherPanel, { forecast, now, timeZone, clock: briefClockFormat('ru', timeZone) }));
    expect(markup).toContain('Погода сегодня · Gdańsk');
    expect(markup).toContain('Туман');
    expect(markup).toContain('Ветер');
    expect(markup).toContain('Погода по часам');
    expect(markup).not.toContain('21:00');
    expect(markup).toContain('<time dateTime="22:00">Сейчас</time>');
    expect(markup).toContain('<time dateTime="23:00">23:00</time>');
  });

  it('omits the hourly strip when the forecast has no current or future hours', () => {
    const earlier = { ...forecast, meta: { ...forecast.meta, [HOURLY_FORECAST_KEY]: '[{"time":"09:00","temperature":3}]' } };
    const markup = renderToStaticMarkup(createElement(WeatherPanel,
      { forecast: earlier, now, timeZone, clock: briefClockFormat('en-GB', timeZone) }));
    expect(markup).toContain('Today’s weather');
    expect(markup).not.toContain('Hourly forecast');
  });
});
