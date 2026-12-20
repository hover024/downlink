import { browser } from 'wxt/browser';
import { paymentItemKey } from '../../core/payment-items';
import type { BriefItem } from '../../core/types';
import { loadBrief } from '../storage';

export const PAID_PAYMENTS_KEY = 'paidPayments';
const RETENTION_MS = 120 * 86_400_000;

export interface PaidPayment {
  key: string;
  title: string;
  markedAt: number;
  amount?: number;
  currency?: string;
  dueDate?: string;
}

let writes: Promise<unknown> = Promise.resolve();
let revision = 0;

function write<T>(action: () => Promise<T>): Promise<T> {
  const operation = writes.then(action);
  writes = operation.catch(() => undefined);
  return operation;
}

function isPaidPayment(value: unknown): value is PaidPayment {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Partial<PaidPayment>;
  return typeof entry.key === 'string' && /^[a-f0-9]{64}$/.test(entry.key)
    && typeof entry.title === 'string' && typeof entry.markedAt === 'number' && Number.isFinite(entry.markedAt);
}

export function activePaidPayments(data: unknown, now = Date.now()): PaidPayment[] {
  return Array.isArray(data) ? data.filter(isPaidPayment).filter(({ markedAt }) => markedAt > now - RETENTION_MS) : [];
}

async function persistedPayments(): Promise<unknown> {
  return (await browser.storage.local.get(PAID_PAYMENTS_KEY))[PAID_PAYMENTS_KEY];
}

function save(entries: PaidPayment[]): Promise<void> {
  return browser.storage.local.set({ [PAID_PAYMENTS_KEY]: entries });
}

export async function loadPaidPayments(): Promise<PaidPayment[]> {
  return activePaidPayments(await persistedPayments());
}

export function paidPaymentsRevision(): number {
  return revision;
}

export function paidPaymentsSnapshot(): Promise<{ keys: ReadonlySet<string>; revision: number }> {
  return write(async () => {
    const saved = await persistedPayments();
    const entries = activePaidPayments(saved);
    if (Array.isArray(saved) && saved.length !== entries.length) await save(entries);
    return { keys: new Set(entries.map(({ key }) => key)), revision };
  });
}

function paidEntry(item: BriefItem, key: string): PaidPayment {
  const { amount, currency, dueDate } = item.meta ?? {};
  return {
    key,
    title: item.title,
    markedAt: Date.now(),
    amount: typeof amount === 'number' ? amount : undefined,
    currency: typeof currency === 'string' ? currency : undefined,
    dueDate: typeof dueDate === 'string' ? dueDate : undefined,
  };
}

export function setPaymentPaid(key: string, paid: boolean): Promise<void> {
  return write(async () => {
    if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('Некорректная отметка платежа.');
    const entries = await loadPaidPayments();
    const marked = entries.some((entry) => entry.key === key);
    if (paid === marked) return;
    if (!paid) {
      revision++;
      await save(entries.filter((entry) => entry.key !== key));
      return;
    }
    const item = (await loadBrief())?.items.find((entry) => paymentItemKey(entry) === key);
    if (!item) throw new Error('Позиция уже недоступна. Обновите сводку.');
    revision++;
    await save([paidEntry(item, key), ...entries]);
  });
}
