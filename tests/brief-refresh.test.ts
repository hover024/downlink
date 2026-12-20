import { describe, expect, it } from 'vitest';
import { nextRefresh, shouldCatchUp } from '../src/core/brief-refresh';
import type { BriefResult } from '../src/core/types';

const start = new Date(2026, 11, 20, 7, 30, 2);
const failure: BriefResult = {
  generatedAt: start.toISOString(), document: null, items: [], groups: [],
  errors: [{ instanceId: 'rss', label: 'RSS', message: 'Network unavailable' }],
};
const success: BriefResult = {
  ...failure, generatedAt: new Date(2026, 11, 19, 7, 31).toISOString(),
  groups: [{ instanceId: 'rss', label: 'RSS', privacy: 'local', itemIds: [] }], errors: [],
};

describe('brief refresh', () => {
  it('keeps the previous success time and retries only after the cooldown', () => {
    const first = nextRefresh(failure, success, null, '07:30', start, true);
    expect(first.successfulAt).toBe(success.generatedAt);
    expect(first.retryAt).toBe(start.getTime() + 60_000);
    expect(shouldCatchUp(success, first, '07:30', start)).toBe(false);
    expect(shouldCatchUp(success, first, '07:30', new Date(first.retryAt!))).toBe(true);
    const recovered = { ...success, generatedAt: new Date(first.retryAt!).toISOString() };
    const second = nextRefresh(recovered, success, first, '07:30', new Date(first.retryAt!), false);
    expect(second.failures).toBe(0);
    expect(second.successfulAt).toBe(recovered.generatedAt);
    expect(shouldCatchUp(recovered, second, '07:30', new Date(first.retryAt! + 60_000))).toBe(false);
  });

  it('stops after three retries and starts a fresh window the next morning', () => {
    const first = nextRefresh(failure, null, null, '07:30', start, true);
    const second = nextRefresh(failure, null, first, '07:30', new Date(first.retryAt!), true);
    const third = nextRefresh(failure, null, second, '07:30', new Date(second.retryAt!), true);
    const fourth = nextRefresh(failure, null, third, '07:30', new Date(third.retryAt!), true);
    expect(fourth.retryAt).toBeUndefined();
    expect(shouldCatchUp(failure, fourth, '07:30', new Date(third.retryAt! + 60_000))).toBe(false);
    expect(shouldCatchUp(failure, fourth, '07:30', new Date(2026, 11, 21, 7, 30))).toBe(true);
  });
});
