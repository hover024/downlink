import { parse } from 'csv-parse/browser/esm/sync';
import type { StravaCard, Workout } from './models';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MAX_FILE_BYTES = 12 * 1024 * 1024;
const MAX_RECENT = 5;

const EXAMPLE_CSV = `Activity ID,Activity Date,Activity Name,Activity Type,Elapsed Time,Distance,Moving Time,Distance
10003,"Jun 7, 2026, 8:00:00 AM","River loop, easy",Ride,4440,28.21,4110,28210
10002,"Jun 5, 2026, 6:20:00 PM",Park 5K,Run,1820,5.06,1800,5060
10001,"Jun 3, 2026, 7:30:00 AM",Morning swim,Swim,1640,1.10,1430,1100
`;

function parseDate(value: string) {
  const iso = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2})?)(Z|[+-]\d{2}:?\d{2})?)?$/.exec(value);
  if (iso) return Date.parse(`${iso[1]}T${iso[2] ?? '00:00:00'}${iso[3] ?? 'Z'}`);
  const local = /^([A-Z][a-z]{2}) (\d{1,2}), (\d{4}), (\d{1,2}):(\d{2})(?::(\d{2}))? (AM|PM)$/.exec(value);
  if (!local) return NaN;
  const [, month, day, year, hour, minute, second, period] = local;
  const monthIndex = MONTHS.indexOf(month!);
  const h = Number(hour);
  const min = Number(minute);
  const sec = Number(second ?? 0);
  if (monthIndex < 0 || h < 1 || h > 12 || min > 59 || sec > 59) return NaN;
  const timestamp = Date.UTC(Number(year), monthIndex, Number(day), h % 12 + (period === 'PM' ? 12 : 0), min, sec);
  return new Date(timestamp).getUTCDate() === Number(day) ? timestamp : NaN;
}

function measure(value: string | undefined) {
  if (!value?.trim()) return undefined;
  const n = Number(value.trim().replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

export function summarizeStravaExport(input: string, importedAt = new Date()): StravaCard {
  let csv: string[][];
  try {
    csv = parse(input, { bom: true, skip_empty_lines: true, relax_column_count: true, max_record_size: 256 * 1024 }) as string[][];
  } catch {
    // CSV parse error objects can include a private note or part of the row.
    throw new Error('The CSV could not be read. Use the original activities.csv from the Strava archive.');
  }
  const [header, ...rows] = csv;
  const columns = header?.map((cell) => cell.trim().toLowerCase()) ?? [];
  const idIndex = columns.indexOf('activity id');
  const dateIndex = columns.indexOf('activity date');
  const nameIndex = columns.indexOf('activity name');
  const typeIndex = columns.indexOf('activity type');
  if (Math.min(idIndex, dateIndex, nameIndex, typeIndex) < 0) {
    throw new Error('This file is missing the English Strava activity headers. Select activities.csv from your export.');
  }
  const elapsedIndex = columns.indexOf('elapsed time');
  const movingIndex = columns.indexOf('moving time');
  const summaryDistance = columns.indexOf('distance');
  const detailedDistance = columns.lastIndexOf('distance');

  const activities = new Map<string, { workout: Workout; rank: number }>();
  let skipped = 0;
  for (const row of rows) {
    if (row.every((value) => !value.trim())) continue;
    const id = row[idIndex]?.trim();
    const rank = parseDate(row[dateIndex]?.trim() ?? '');
    if (!id || !/^\d+$/.test(id) || !Number.isFinite(rank)) {
      skipped++;
      continue;
    }

    // The full export can repeat Distance. The first is a km summary and the
    // per-activity detail is in metres. Only keep the selected summary fields.
    const metres = detailedDistance > summaryDistance ? measure(row[detailedDistance]) : undefined;
    activities.set(id, {
      rank,
      workout: {
        id,
        name: (row[nameIndex]?.trim() || row[typeIndex]?.trim() || 'Workout').slice(0, 120),
        date: new Date(rank).toISOString().slice(0, 10),
        distanceKm: metres === undefined ? measure(row[summaryDistance]) : metres / 1000,
        durationSeconds: measure(row[movingIndex]) ?? measure(row[elapsedIndex]),
      },
    });
  }
  if (activities.size === 0 && skipped > 0) throw new Error('No activity dates could be read from this Strava export.');

  return {
    importedAt: importedAt.toISOString(),
    count: activities.size,
    skipped,
    recent: [...activities.values()].sort((a, b) => b.rank - a.rank).slice(0, MAX_RECENT).map((activity) => activity.workout),
  };
}

export async function readStravaFile(file: File): Promise<StravaCard> {
  if (!file.name.toLowerCase().endsWith('.csv')) throw new Error('Unzip the export and select activities.csv.');
  if (file.size > MAX_FILE_BYTES) throw new Error('The Strava CSV is larger than 12 MB.');
  return summarizeStravaExport(await file.text());
}

export function createStravaDemo(): StravaCard {
  return { ...summarizeStravaExport(EXAMPLE_CSV), demo: true };
}
