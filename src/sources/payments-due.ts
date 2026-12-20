import { paidPaymentsRevision, paidPaymentsSnapshot } from '../lib/payments/storage';
import { PAYMENTS_DUE_SOURCE_ID, paymentItemKey } from './payments/items';
import type { BriefItem, SourceConfig } from '../core/types';
import { GMAIL_ORIGIN } from '../lib/oauth/google-config';
import { GRAPH_ORIGIN } from '../lib/oauth/microsoft-config';
import type { SourceIntegration } from './integration';
import { collectPaymentCandidates, DEFAULT_PAYMENT_KEYWORDS, paymentKeywords, paymentSearchTerms } from './payments/extract';
import { readGmailPayments } from './payments/gmail';
import { readGraphPayments } from './payments/graph';

interface PaymentConfig extends SourceConfig {
  account: string;
  lookbackDays: number;
  maxMessages: number;
  overdueGraceDays: number;
  keywords: string;
}

const defaults: PaymentConfig = {
  account: '', lookbackDays: 45, maxMessages: 30, overdueGraceDays: 14, keywords: DEFAULT_PAYMENT_KEYWORDS,
};
const MAX_LOOKBACK = 180;
const MAX_MESSAGES = 60;
const MAX_GRACE = 120;

function setting(value: number, fallback: number, min: number, max: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.trunc(value))) : fallback;
}

async function paymentKey(parts: unknown[]): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(parts)));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function oneLine(value: string) {
  return value.replace(/\s+/g, ' ').trim();
}

export const paymentsDueSource: SourceIntegration<PaymentConfig> = {
  id: PAYMENTS_DUE_SOURCE_ID,
  promptFormat: { detailLimit: 1000, includeUrl: false, sectionKind: PAYMENTS_DUE_SOURCE_ID },
  async loadLocalState() {
    const snapshot = await paidPaymentsSnapshot();
    return {
      includeItem: (item) => !snapshot.keys.has(paymentItemKey(item) ?? ''),
      isCurrent: () => snapshot.revision === paidPaymentsRevision(),
    };
  },
  name: 'Ждёт оплаты',
  description: 'Счета, сроки и напоминания об оплате из Gmail или Outlook.',
  requiresConnection: true,
  defaultPrivacy: 'redacted',
  dataPermissions: { collect: [], modelWhenFull: ['personalCommunications', 'financialAndPaymentInfo'] },
  defaultConfig: defaults,
  settings: [
    { key: 'account', label: 'Account', type: 'account', provider: ['google', 'microsoft'] },
    { key: 'lookbackDays', label: 'Дней поиска', type: 'number', min: 1, max: MAX_LOOKBACK, step: 1 },
    { key: 'maxMessages', label: 'Максимум писем', type: 'number', min: 1, max: MAX_MESSAGES, step: 1 },
    { key: 'overdueGraceDays', label: 'Дней после срока', type: 'number', min: 0, max: MAX_GRACE, step: 1 },
    { key: 'keywords', label: 'Поисковые слова', type: 'textarea', help: 'По одному слову или выражению на строку.' },
  ],
  requiredOrigins(config, accounts) {
    const provider = accounts?.find(({ accountId }) => accountId === config.account)?.provider;
    if (provider === 'google') return [GMAIL_ORIGIN + '/*'];
    if (provider === 'microsoft') return [GRAPH_ORIGIN + '/*'];
    return [];
  },
  async collect(config, ctx) {
    const account = ctx.accounts?.find(({ accountId }) => accountId === config.account);
    if (!account) throw new Error('Выберите подключённый аккаунт Gmail или Microsoft 365.');
    const limit = setting(config.maxMessages, defaults.maxMessages, 1, MAX_MESSAGES);
    const days = setting(config.lookbackDays, defaults.lookbackDays, 1, MAX_LOOKBACK);
    const grace = setting(config.overdueGraceDays, defaults.overdueGraceDays, 0, MAX_GRACE);
    const keywords = paymentKeywords(typeof config.keywords === 'string' ? config.keywords : defaults.keywords);
    if (!keywords.length) return [];
    const terms = paymentSearchTerms(keywords);

    const messages = account.provider === 'google'
      ? await readGmailPayments(ctx, account, days, limit, terms)
      : await readGraphPayments(ctx, account.accountId, days, limit, terms);
    const candidates = collectPaymentCandidates(messages, keywords, ctx.now, ctx.timeZone, grace);
    return Promise.all(candidates.map(async ({ mail, money, dueDate, daysUntilDue, excerpt }): Promise<BriefItem> => {
      const id = await paymentKey([account.provider, account.accountId, mail.threadId, money?.amount, money?.currency, dueDate]);
      const attachmentNames = mail.attachmentNames?.map(oneLine).filter(Boolean).join(', ').slice(0, 200);
      const sender = oneLine(mail.sender ?? '').slice(0, 120);
      return {
        id,
        sourceId: PAYMENTS_DUE_SOURCE_ID,
        kind: 'message',
        title: oneLine(mail.subject).slice(0, 180) || '(no subject)',
        detail: [sender, excerpt].filter(Boolean).join(' — ').slice(0, 1000) || undefined,
        start: new Date(mail.received).toISOString(),
        url: mail.url,
        meta: {
          ...(money ?? {}),
          ...(dueDate ? { dueDate } : {}),
          ...(daysUntilDue === undefined ? {} : { daysUntilDue, overdue: daysUntilDue < 0 }),
          ...(attachmentNames ? { attachmentNames } : {}),
          ...(mail.hasAttachments ? { hasAttachments: true } : {}),
          confidence: money || dueDate ? 'high' : 'low',
        },
      };
    }));
  },
};
