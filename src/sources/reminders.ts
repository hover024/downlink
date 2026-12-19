import { daysUntil, localDayOfMonth } from '../core/dates';
import type { BriefItem } from '../core/types';
import type { SourceIntegration } from './integration';

export interface RemindersConfig {
  [key: string]: string | number | undefined;
  rules: string;
  /** Countdowns further away than this are hidden. */
  horizonDays: number;
}

export type Rule =
  | { type: 'date'; date: string; text: string }
  | { type: 'monthly'; from: number; to: number; text: string };

const DATE_RULE = /^(\d{4}-\d{2}-\d{2})\s+(.+)$/;
const MONTHLY_RULE = /^monthly\s+(\d{1,2})(?:\s*-\s*(\d{1,2}))?\s+(.+)$/i;

/**
 * One rule per line, `#` starts a comment:
 *   2027-03-01 Car lease buyout          → countdown to a date
 *   monthly 25 Send salary emails        → shows on the 25th
 *   monthly 20-30 Salary window          → shows from the 20th to the 30th
 */
export function parseRules(text: string): { rules: Rule[]; invalid: string[] } {
  const rules: Rule[] = [];
  const invalid: string[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const d = DATE_RULE.exec(line);
    if (d && !Number.isNaN(Date.parse(d[1]!))) {
      rules.push({ type: 'date', date: d[1]!, text: d[2]!.trim() });
      continue;
    }
    const m = MONTHLY_RULE.exec(line);
    if (m) {
      const from = Number(m[1]);
      const to = m[2] ? Number(m[2]) : from;
      if (from >= 1 && to <= 31 && from <= to) {
        rules.push({ type: 'monthly', from, to, text: m[3]!.trim() });
        continue;
      }
    }
    invalid.push(raw.trim());
  }
  return { rules, invalid };
}

export function evaluateRules(rules: Rule[], now: Date, timeZone: string, horizonDays: number): BriefItem[] {
  const items: BriefItem[] = [];
  const dom = localDayOfMonth(now, timeZone);
  rules.forEach((r, i) => {
    if (r.type === 'date') {
      const left = daysUntil(r.date, now, timeZone);
      if (left < 0 || left > horizonDays) return;
      items.push({
        id: `date:${i}`,
        sourceId: 'reminders',
        kind: 'reminder',
        title: r.text,
        start: r.date,
        allDay: true,
        meta: { daysLeft: left },
      });
    } else if (dom >= r.from && dom <= r.to) {
      items.push({
        id: `monthly:${i}`,
        sourceId: 'reminders',
        kind: 'reminder',
        title: r.text,
        meta: { window: r.from === r.to ? `day ${r.from}` : `days ${r.from}-${r.to}`, today: dom },
      });
    }
  });
  return items;
}

export const remindersSource: SourceIntegration<RemindersConfig> = {
  dataPermissions: { collect: [], modelWhenFull: [] },
  id: 'reminders',
  name: 'Reminders & countdowns',
  description: 'Your own dated countdowns and monthly reminders. Stays entirely local unless you include it.',
  defaultPrivacy: 'full',
  defaultConfig: { rules: '', horizonDays: 120 },
  settings: [
    {
      key: 'rules',
      label: 'Rules (one per line)',
      type: 'textarea',
      placeholder: '2027-03-01 Car lease buyout\nmonthly 25 Send salary emails\nmonthly 20-30 Salary window',
      help: 'YYYY-MM-DD text → countdown. "monthly D text" or "monthly D-D text" → shows on those days.',
    },
    { key: 'horizonDays', label: 'Show countdowns within (days)', type: 'number', min: 1, max: 3650 },
  ],

  async collect(config, ctx) {
    const { rules, invalid } = parseRules(String(config.rules ?? ''));
    if (invalid.length) throw new Error(`Can't parse: ${invalid.slice(0, 3).join('; ')}`);
    return evaluateRules(rules, ctx.now, ctx.timeZone, Number(config.horizonDays) || 120);
  },
};
