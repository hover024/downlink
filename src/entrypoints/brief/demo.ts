import type { BriefResult } from '../../core/types';
import { localDateKey } from '../../core/dates';
import type { GarminCard } from '../../fitness/models';
import type { BackgroundPhoto } from '../../lib/wikimedia-background';

export const demoBackground: BackgroundPhoto = {
  image: '/backgrounds/yosemite-demo.jpg',
  title: 'Yosemite Valley from Tunnel View',
  author: 'David Iliff',
  fileUrl: 'https://commons.wikimedia.org/wiki/File:Tunnel_View_2,_Yosemite_Valley,_Yosemite_NP_-_Diliff.jpg',
  license: 'CC BY-SA 3.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0/',
};

export function sampleGarmin(now: Date, zone: string): GarminCard {
  return {
    device: 'sample watch',
    summary: {
      day: localDateKey(now, zone), syncedAt: now.toISOString(), sleepSeconds: 5 * 3600 + 45 * 60, bodyBattery: 24,
      workout: { id: 'demo-ride', name: 'Evening ride', date: localDateKey(new Date(now.getTime() - 86_400_000), zone),
        durationSeconds: 82 * 60, distanceKm: 31.4 },
      unavailable: [],
    },
  };
}

export function sampleBrief(): BriefResult {
  return {
    generatedAt: new Date().toISOString(),
    items: [],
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
