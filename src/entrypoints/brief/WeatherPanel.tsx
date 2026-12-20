import type { BriefItem } from '../../core/types';
import { readHourlyForecast, weatherAppearance } from '../../core/weather-forecast';
import './weather.css';

export function WeatherPanel({ forecast }: { forecast: BriefItem }) {
  const { tempMinC, tempMaxC, weatherCode, rainChanceMaxPct, windMaxKmh } = forecast.meta ?? {};
  const visual = weatherAppearance(typeof weatherCode === 'number' ? weatherCode : undefined);
  const hourly = readHourlyForecast(forecast);

  return (
    <section className="card weather-card">
      <div className="weather-overview" data-scene={visual.scene}>
        <div className="weather-sky" aria-hidden="true"><span>{visual.symbol}</span></div>
        <h2>{forecast.title}</h2>
        <p className="weather-temperatures">
          <strong aria-label={`High ${tempMaxC} degrees Celsius`}>{tempMaxC}°</strong>
          <span aria-label={`Low ${tempMinC} degrees Celsius`}>{tempMinC}°</span>
        </p>
        <p className="weather-condition">{visual.label}</p>
        <dl className="weather-metrics">
          {typeof rainChanceMaxPct === 'number' && <div><dt>Rain</dt><dd>{rainChanceMaxPct}%</dd></div>}
          {typeof windMaxKmh === 'number' && <div><dt>Wind</dt><dd>{windMaxKmh} km/h</dd></div>}
        </dl>
      </div>
      {hourly.length > 0 && (
        <div className="weather-hours">
          <h3>By hour</h3>
          <ol aria-label="Hourly forecast" tabIndex={0}>
            {hourly.map((hour, index) => {
              const appearance = weatherAppearance(hour.code);
              return (
                <li key={`${hour.time}:${index}`}>
                  <time>{hour.time}</time>
                  {hour.code !== undefined && <span className="weather-hour-symbol" aria-label={appearance.label} role="img">{appearance.symbol}</span>}
                  <strong>{hour.temperature}°</strong>
                  {typeof hour.rain === 'number' && <span className="weather-hour-rain" aria-label={`Rain chance ${hour.rain} percent`}>{hour.rain}%</span>}
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </section>
  );
}
