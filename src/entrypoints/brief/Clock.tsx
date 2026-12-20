import { useEffect, useState } from 'react';
import { localDayRange } from '../../core/dates';
import type { BriefClockFormat } from './clock-format';

export function useBriefDate(zone: string): Date {
  const [day, setDay] = useState(() => new Date());
  useEffect(() => {
    const next = localDayRange(day, zone).end;
    const update = () => { if (Date.now() >= next) setDay(new Date()); };
    const timer = setTimeout(update, Math.max(0, next - Date.now()) + 50);
    window.addEventListener('focus', update);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', update);
    };
  }, [day, zone]);
  return day;
}

export function Clock({ format }: { format: BriefClockFormat }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div lang={format.locale}>
      <div className="date">{format.date(now)}</div>
      <div className="clock">{format.time(now)}</div>
    </div>
  );
}
