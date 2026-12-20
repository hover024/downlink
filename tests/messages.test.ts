import { describe, expect, it, vi } from 'vitest';
import { messageListener } from '../src/lib/messages';
import { readBriefCache } from '../src/lib/storage';

describe('extension messages', () => {
  it('uses the same envelope for success and failure and ignores unknown commands', async () => {
    const listener = messageListener({
      'daily-background': async () => ({}),
      'garmin-refresh': async () => { throw new Error('Try again'); },
    });
    const reply = (message: unknown) => new Promise((resolve) => {
      expect(listener(message, undefined, resolve)).toBe(true);
    });
    await expect(reply({ type: 'daily-background', change: false })).resolves.toEqual({ ok: true, data: {} });
    await expect(reply({ type: 'garmin-refresh' })).resolves.toEqual({ ok: false, error: 'Try again' });
    const ignored = vi.fn();
    expect(listener({ type: 'constructor' }, undefined, ignored)).toBe(false);
    expect(ignored).not.toHaveBeenCalled();
  });
});

it('reads valid existing brief snapshots and ignores unknown versions or malformed data', () => {
  const snapshot = { generatedAt: '2026-12-15T07:30:00Z', document: null, items: [], groups: [], errors: [] };
  expect(readBriefCache(snapshot)).toEqual(snapshot);
  expect(readBriefCache({ ...snapshot, cacheVersion: 4 })).toBe(null);
  expect(readBriefCache({ ...snapshot, groups: null })).toBe(null);
});
