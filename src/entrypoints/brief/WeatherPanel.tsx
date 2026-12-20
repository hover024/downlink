import type { BriefItem } from '../../core/types';
import { readHourlyForecast, weatherAppearance } from '../../core/weather-forecast';
import type { BriefClockFormat } from './clock-format';
import { weatherCopy } from './weather-copy';
import './weather.css';

interface WeatherProps {
  forecast: BriefItem;
  clock: BriefClockFormat;
  now: Date;
  timeZone: string;
}

export function WeatherPanel({ forecast, clock, now, timeZone }: WeatherProps) {
  const [observed, setObserved] = useState(now);
  useEffect(() => {
    const timer = setInterval(() => setObserved(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const { tempMinC, tempMaxC, weatherCode, rainChanceMaxPct, windMaxKmh } = forecast.meta ?? {};
  const visual = weatherAppearance(typeof weatherCode === 'number' ? weatherCode : undefined);
  const copy = weatherCopy(clock.locale);
  const place = forecast.title.match(/^Weather today in (.+)$/u)?.[1];
  const currentHour = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone }).format(observed);
  const hourly = readHourlyForecast(forecast).filter(({ time }) => time.slice(0, 2) >= currentHour);
  const number = new Intl.NumberFormat(clock.locale);
  const celsius = new Intl.NumberFormat(clock.locale, { style: 'unit', unit: 'celsius', unitDisplay: 'long' });
  const percent = new Intl.NumberFormat(clock.locale, { style: 'percent' });
  const wind = new Intl.NumberFormat(clock.locale, { style: 'unit', unit: 'kilometer-per-hour' });

  return (
    <section className="card weather-card" lang={clock.locale}>
      <div className="weather-overview" data-scene={visual.scene}>
        <div className="weather-sky" aria-hidden="true"><span>{visual.symbol}</span></div>
        <h2>{place ? `${copy.today} · ${place}` : forecast.title}</h2>
        <p className="weather-temperatures">
          {typeof tempMaxC === 'number' && <strong aria-label={`${copy.high}, ${celsius.format(tempMaxC)}`}>{number.format(tempMaxC)}°</strong>}
          {typeof tempMinC === 'number' && <span aria-label={`${copy.low}, ${celsius.format(tempMinC)}`}>{number.format(tempMinC)}°</span>}
        </p>
        <p className="weather-condition">{copy.conditions[visual.label]}</p>
        <dl className="weather-metrics">
          {typeof rainChanceMaxPct === 'number' && <div><dt>{copy.rain}</dt><dd>{percent.format(rainChanceMaxPct / 100)}</dd></div>}
          {typeof windMaxKmh === 'number' && <div><dt>{copy.wind}</dt><dd>{wind.format(windMaxKmh)}</dd></div>}
        </dl>
      </div>
      {hourly.length > 0 && (
        <div className="weather-hours">
          <h3>{copy.hourly}</h3>
          <ol aria-label={copy.hourly} tabIndex={0}>
            {hourly.map((hour, index) => {
              const appearance = weatherAppearance(hour.code);
              return (
                <li key={`${hour.time}:${index}`}>
                  <time dateTime={hour.time}>{hour.time.startsWith(`${currentHour}:`) ? copy.now : clock.wallTime(hour.time)}</time>
                  {hour.code !== undefined && (
                    <span className="weather-hour-symbol" aria-label={copy.conditions[appearance.label]} role="img">{appearance.symbol}</span>
                  )}
                  <strong>{number.format(hour.temperature)}°</strong>
                  {typeof hour.rain === 'number' && (
                    <span className="weather-hour-rain" aria-label={`${copy.rain}, ${percent.format(hour.rain / 100)}`}>{percent.format(hour.rain / 100)}</span>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </section>
  );
}
import { useEffect, useState } from 'react';
