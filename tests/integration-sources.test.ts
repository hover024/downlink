import { describe, expect, it } from 'vitest';
import { addMicrosoftSources, getMicrosoftSources } from '../src/entrypoints/options/integration-sources';

const first = 'microsoft:tenant-a:account-a';
const second = 'microsoft:tenant-b:account-b';

describe('Microsoft 365 integration picker', () => {
  it('creates only the chosen services with the account field used by Graph collectors', () => {
    const instances = addMicrosoftSources([], first, ['teams-chats', 'm365-calendar']);
    expect(instances.map(({ sourceId, config, enabled, privacy }) => ({ sourceId, config, enabled, privacy }))).toEqual([
      { sourceId: 'teams-chats', config: { account: first, maxChats: 5 }, enabled: true, privacy: 'redacted' },
      { sourceId: 'm365-calendar', config: { account: first, days: 1 }, enabled: true, privacy: 'redacted' },
    ]);
    expect(new Set(instances.map(({ instanceId }) => instanceId)).size).toBe(2);
  });

  it('keeps existing source preferences and permits the same service for a second account', () => {
    const [existing] = addMicrosoftSources([], first, ['m365-mail']);
    const configured = { ...existing!, enabled: false, config: { ...existing!.config, maxItems: 7 } };
    const both = addMicrosoftSources([configured], second, ['m365-mail']);
    expect(both).toHaveLength(2);
    expect(both[0]).toBe(configured);
    expect(both[1]?.config).toMatchObject({ account: second, maxItems: 15 });
    expect(addMicrosoftSources(both, first, ['m365-mail'])).toEqual(both);
    expect(getMicrosoftSources(both, second).filter(({ added }) => added).map(({ id }) => id)).toEqual(['m365-mail']);
  });
});
