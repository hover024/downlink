import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PAYMENTS_DUE_SOURCE_ID } from '../src/sources/payments/items';
import type { BriefItem } from '../src/core/types';

const { db, now } = vi.hoisted(() => ({ db: {} as Record<string, unknown>, now: Date.parse('2026-12-26T14:00:00Z') }));
vi.mock('wxt/browser', () => ({
  browser: { storage: { local: {
    get: async (key: string) => ({ [key]: structuredClone(db[key]) }),
    set: async (values: Record<string, unknown>) => Object.assign(db, structuredClone(values)),
  } } },
}));
import { loadPaidPayments, paidPaymentsRevision, paidPaymentsSnapshot, setPaymentPaid } from '../src/lib/payments/storage';

const keyA = 'a'.repeat(64);
const keyB = 'b'.repeat(64);
const payment = (key: string): BriefItem => ({
  id: 'instance:' + key, sourceId: PAYMENTS_DUE_SOURCE_ID, kind: 'message', title: 'Invoice fixture',
  detail: 'Existing excerpt', url: 'https://x.example.test/invoice',
  meta: { amount: 25, currency: 'EUR', dueDate: '2026-12-31' },
});

describe('paid payment local storage', () => {
  beforeEach(() => {
    Object.keys(db).forEach((key) => delete db[key]);
    vi.spyOn(Date, 'now').mockReturnValue(now);
  });

  it('serializes competing writes, persists only display data and restores a payment', async () => {
    db.brief = { generatedAt: new Date(now).toISOString(), document: null, groups: [], errors: [], items: [payment(keyA), payment(keyB)] };
    const revision = paidPaymentsRevision();
    await Promise.all([setPaymentPaid(keyA, true), setPaymentPaid(keyB, true)]);
    expect((await loadPaidPayments()).map(({ key }) => key).sort()).toEqual([keyA, keyB]);
    expect(paidPaymentsRevision()).toBe(revision + 2);
    expect(JSON.stringify(db.paidPayments)).not.toMatch(/https:|Existing excerpt/);
    await setPaymentPaid(keyA, false);
    expect([...(await paidPaymentsSnapshot()).keys]).toEqual([keyB]);
  });

  it('prunes records older than 120 days and rejects unrecognized keys', async () => {
    db.paidPayments = [
      { key: keyA, title: 'Old fixture', markedAt: now - 121 * 86_400_000 },
      { key: keyB, title: 'Recent fixture', markedAt: now - 119 * 86_400_000 },
    ];
    expect([...(await paidPaymentsSnapshot()).keys]).toEqual([keyB]);
    expect(db.paidPayments).toHaveLength(1);
    await expect(setPaymentPaid(keyA, true)).rejects.toThrow('This payment is no longer available');
  });
});
