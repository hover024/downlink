import type { BriefResult } from '../../core/types';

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
