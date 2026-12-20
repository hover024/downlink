import type { BriefResult } from '../../core/types';
import { localDateKey } from '../../core/dates';
import { HOURLY_FORECAST_KEY } from '../../core/weather-forecast';
import type { GarminCard } from '../../fitness/models';
import type { BackgroundPhoto } from '../../lib/wikimedia-background';

export const demoBackground: BackgroundPhoto = {
  image: '/backgrounds/pukaki-demo.jpg',
  place: 'New Zealand',
  title: 'Lake Pukaki and Aoraki / Mount Cook',
  author: 'Bernard Spragg. NZ',
  fileUrl: 'https://commons.wikimedia.org/wiki/File:Lake_Pukaki_and_Mt_Cook.NZ_(15577767068).jpg',
  license: 'CC0 1.0',
  licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
};

export function sampleGarmin(now: Date, zone: string): GarminCard {
  return {
    device: 'sample watch',
    summary: {
      day: localDateKey(now, zone), syncedAt: now.toISOString(), sleepSeconds: 5 * 3600 + 45 * 60, bodyBattery: 24,
      workout: { id: 'demo-ride', name: 'Evening ride', date: localDateKey(new Date(now.getTime() - 86_400_000), zone),
        durationSeconds: 82 * 60, distanceKm: 31.4 },
      history: { days: 3, sleepSeconds: [5 * 3600 + 45 * 60, 6 * 3600, 7 * 3600], workoutCount: 2, workoutSeconds: 7_200 },
      unavailable: [],
    },
  };
}

export function sampleBrief(): BriefResult {
  return {
    generatedAt: new Date().toISOString(),
    items: [{
      id: 'demo-forecast',
      sourceId: 'weather',
      kind: 'weather',
      title: 'Weather today in Gdańsk',
      meta: {
        tempMaxC: 16, tempMinC: 9, weatherCode: 2, rainChanceMaxPct: 60, windMaxKmh: 18,
        [HOURLY_FORECAST_KEY]: JSON.stringify(Array.from({ length: 24 }, (_, hour) => ({
          time: `${String(hour).padStart(2, '0')}:00`, temperature: Math.round(12.5 + 3.5 * Math.cos((hour - 15) / 4)),
          rain: hour >= 17 ? 60 : 10, code: hour >= 17 ? 61 : 2,
        }))),
      },
    }],
    groups: [],
    errors: [],
    document: {
      headline: 'Review the revised proposal before your 10:30 call.',
      sections: [
        {
          title: 'Calendar',
          bullets: [
            { text: '10:30 · Proposal review with the design team.', priority: 'high' },
            { text: '14:00 · Sprint planning. Bring estimates for the onboarding work.', priority: 'normal' },
          ],
        },
        {
          title: 'Inbox & Teams',
          bullets: [
            { text: 'Maya sent a revised budget. Check the support line before the call.', priority: 'high' },
            { text: 'In Teams, Sam confirmed Tuesday for the handoff.', priority: 'normal' },
          ],
        },
        {
          title: 'Weather',
          bullets: [
            { text: '16°C and dry until 17:00. Take a rain jacket for the ride home.', priority: 'normal' },
          ],
        },
        {
          title: 'Reminders',
          bullets: [
            { text: 'Send the workshop agenda by 16:00.', priority: 'high' },
            { text: 'Library books are due in three days.', priority: 'low' },
          ],
        },
      ],
    },
  };
}
