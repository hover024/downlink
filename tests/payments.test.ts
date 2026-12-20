import { describe, expect, it, vi } from 'vitest';
import { paymentItemKey, PAYMENTS_DUE_SOURCE_ID, withoutPaidItems } from '../src/sources/payments/items';
import { modelDestination } from '../src/core/host-permissions';
import { runPipeline } from '../src/core/pipeline';
import { defaultSettings } from '../src/core/settings';
import type { Account, BriefResult, LLMProvider, SourceContext } from '../src/core/types';
import { addAccountSources } from '../src/entrypoints/options/integration-sources';
import { paymentsDueSource } from '../src/sources/payments-due';
import { collectPaymentCandidates, DEFAULT_PAYMENT_KEYWORDS, paymentKeywords } from '../src/sources/payments/extract';
import { readMatchingMail, type PaymentMail } from '../src/sources/payments/mail';
import { modelData, sourcePermissions } from '../src/sources/permissions';

const now = new Date('2026-12-26T14:00:00Z');
const zone = 'Europe/Warsaw';
const received = now.getTime() - 3_600_000;
const keywords = paymentKeywords(DEFAULT_PAYMENT_KEYWORDS);
const mail = (body: string, patch: Partial<PaymentMail> = {}): PaymentMail => ({
  body, received, subject: 'Faktura testowa', threadId: 'thread-one', ...patch,
});
const extract = (items: PaymentMail[], grace = 14) => collectPaymentCandidates(items, keywords, now, zone, grace);

describe('payment extraction', () => {
  it.each([
    ['Do zapłaty: 1 234,56 zł\nTermin płatności: 27.12.2026', 1234.56, 'PLN', '2026-12-27'],
    ['Do zapłaty: 1234.56 PLN. Termin płatności: 27 grudnia 2026', 1234.56, 'PLN', '2026-12-27'],
    ['Amount due €49.00 by Dec 27, 2026', 49, 'EUR', '2026-12-27'],
    ['к оплате 1500 руб. до 27.12.2026', 1500, 'RUB', '2026-12-27'],
    ['$12.99. Due date: 2026-12-28', 12.99, 'USD', '2026-12-28'],
    ['Kwota netto 49,00 EUR. Razem: 60,00 EUR', 60, 'EUR', undefined],
    ['Subtotal: $100.00. Total: $123.00.', 123, 'USD', undefined],
    ['Netto: 100,00 zł. Brutto: 123,00 zł.', 123, 'PLN', undefined],
    ['Total excl. VAT: 100,00 EUR. Total incl. VAT: 123,00 EUR.', 123, 'EUR', undefined],
    ['Subtotal: 100 USD. Amount due: 123 USD. Balance due: 123 USD.', 123, 'USD', undefined],
    ['Suma częściowa: 100 PLN. Do zapłaty: 123 PLN.', 123, 'PLN', undefined],
    ['Termin płatności: 27.12.2026r.\nDo zapłaty: 123 PLN', 123, 'PLN', '2026-12-27'],
    ['Płatne do: 27.12.2026r\nDo zapłaty: 123 PLN', 123, 'PLN', '2026-12-27'],
    ['Amount due: $123.00. Due date: January 5th, 2027', 123, 'USD', '2027-01-05'],
    ['Amount due: $123.00. Due date: 5th of January 2027', 123, 'USD', '2027-01-05'],
    ['Do zapłaty: 123 PLN. Płatne do: 05.01.27', 123, 'PLN', '2027-01-05'],
  ])('reads amount, currency and date in %s', (body, amount, currency, dueDate) => {
    expect(extract([mail(body)])[0]).toMatchObject({ money: { amount, currency }, dueDate });
  });

  it.each([
    ['Do zapłaty: 0,00 zł. Zapłacono: 123,00 zł. Termin płatności: 27.12.2026r.', 'Faktura testowa'],
    ['Amount due: $0.00. Total: $123.00. Due date: 2026-12-27', 'Invoice'],
    ['Balance due: $0.00. Refund: $15.00. Prior charge: $123.00.', 'Invoice'],
    ['Do zwrotu: 123,00 zł. Termin płatności: 27.12.2026r.', 'Faktura testowa'],
    ['Faktura. Do zwrotu: 50,00 zł', 'Faktura testowa'],
    ['Zwrot środków zrealizowany. Faktura: 123,00 zł.', 'Faktura testowa'],
    ['Amount due: $15.00.', 'Refund for invoice 20'],
    ['Faktura VAT na 15 PLN.', 'Faktura korygująca'],
    ['Refund amount: 15 USD', 'Correction to your bill'],
    ['Invoice total: 15.00 EUR.', 'Credit note'],
    ['Счёт на оплату 1500 руб.', 'Возврат по счёту'],
  ])('does not queue a zero balance or refund (%s)', (body, subject) => {
    expect(extract([mail(body, { subject })])).toEqual([]);
  });

  it('lets a newer zero balance close an earlier invoice and checks the alternative email body', () => {
    expect(extract([
      mail('Amount due: $123.00', { alternateBody: 'Current balance due: $0.00', received: received + 100 }),
      mail('Amount due: $123.00'),
    ])).toEqual([]);
    expect(extract([mail('Subtotal: $123.00. Our refund policy is available online. Amount due: $123.00.')])[0]?.money)
      .toEqual({ amount: 123, currency: 'USD' });
  });

  it('ignores a quoted amount and old receipt and omits excerpts when there is no amount or due date', () => {
    const [payment] = extract([mail('See attached.\n> Total 45 PLN\nOn Fri, Test wrote:\nPayment received\nAmount due €29.00')]);
    expect(payment).toMatchObject({ money: undefined, dueDate: undefined, excerpt: '' });
  });

  it('reads split amounts and a scheduled payment date from an invoice', () => {
    const [payment] = extract([mail('Kwota płatności:\n1\u202f234,56\n\nz\u200bł\nData płatności:\n2026/12/29', {
      hasAttachments: true,
    })]);
    expect(payment).toMatchObject({ money: { amount: 1234.56, currency: 'PLN' }, dueDate: '2026-12-29' });
  });

  it('uses the invoice currency column for an explicitly labelled total without a unit', () => {
    const [payment] = extract([mail('Numer faktury\nData płatności\nKwota w zł\n2011223344\n29.12.2026\n42,15\nDo zapłaty:\n42,15.')]);
    expect(payment?.money).toEqual({ amount: 42.15, currency: 'PLN' });
    expect(extract([mail('Kwota w zł\nCurrency: EUR\nDo zapłaty:\n42,15')])[0]?.money).toBeUndefined();
    expect(extract([mail('Kwota w zł\nDo zapłaty:\n-42,15')])[0]?.money).toBeUndefined();
  });

  it('uses a footnoted amount due without borrowing the currency of a processor fee', () => {
    const body = [
      'Kwota faktury', '128,75', 'Kwota do zapłaty*', '109,50',
      'Do kwoty przelewu doliczana jest opłata 2,49 zł na rzecz operatora płatności.',
    ].join('\n');
    expect(extract([mail(body)])[0]?.money).toEqual({ amount: 109.50 });
  });

  it('uses the invoice total if a separate payment fee is the only amount with currency', () => {
    expect(extract([mail('Kwota faktury: 128,75. Opłata za obsługę płatności: 2,49 zł.')])[0]?.money).toEqual({ amount: 128.75 });
    expect(extract([mail('Kwota faktury: 128,75PLN. Payment processing fee: 2.49 EUR.')])[0]?.money)
      .toEqual({ amount: 128.75, currency: 'PLN' });
  });

  it('does not turn a separate processing fee into a bill or suppress a billed monthly fee', () => {
    expect(extract([mail('Do kwoty przelewu doliczana jest opłata 2,49 zł na rzecz operatora płatności.')])[0]?.money).toBeUndefined();
    expect(extract([mail('Payment processing fee of 2.49 EUR.')])[0]?.money).toBeUndefined();
    expect(extract([mail('2.49 EUR payment processing fee.')])[0]?.money).toBeUndefined();
    expect(extract([mail('Monthly membership fee: 128.75 EUR.')])[0]?.money).toEqual({ amount: 128.75, currency: 'EUR' });
  });

  it('uses the payment-date column of a flattened invoice table rather than the issue dates', () => {
    const body = [
      'Numer faktury', 'Data wystawienia', 'Data płatności', 'Kwota należności [zł]',
      'F/0101', '04.12.2026', '13.12.2026', '42,15',
      'F/0102', '12.12.2026', '29.12.2026', '10,00',
      'Do zapłaty:', '52,15',
    ].join('\n');
    expect(extract([mail(body)])[0]).toMatchObject({
      money: { amount: 52.15, currency: 'PLN' }, dueDate: '2026-12-13', daysUntilDue: -13,
    });
    expect(extract([mail(body)], 2)[0]?.dueDate).toBe('2026-12-29');
  });

  it('reads the end of a labelled payment range with a year on the final date', () => {
    expect(extract([mail('Срок оплаты в этом месяце:\n01.12-27.12.2026')])[0]?.dueDate).toBe('2026-12-27');
  });

  it('uses the year near the message date for explicit due dates written with a month name', () => {
    expect(extract([mail('Płatne do 2 stycznia')])[0]?.dueDate).toBe('2027-01-02');
    expect(extract([mail('Срок оплаты: 28 декабря')])[0]?.dueDate).toBe('2026-12-28');
  });

  it('keeps unspecified, ambiguous, and unrelated dates out of the due field', () => {
    expect(extract([mail('Termin płatności: brak\nData wystawienia: 27.12.2026')])[0]?.dueDate).toBeUndefined();
    expect(extract([mail('Due date: 01/02/2027')])[0]?.dueDate).toBeUndefined();
    expect(extract([mail('Invoice number: 123. Data płatności: 2026-12-23')])[0]?.dueDate).toBeUndefined();
    expect(extract([mail('Due date: 12/29/2026')])[0]?.dueDate).toBe('2026-12-29');
    expect(extract([mail('Do zapłaty: 15 PLN. Reference: 05.01.27')])[0]?.dueDate).toBeUndefined();
    expect(extract([mail('Płatne do: 31.02.27. Do zapłaty: 15 PLN')])[0]?.dueDate).toBeUndefined();
  });

  it('skips promotional keyword hits while retaining an invoice Gmail categorizes as a promotion', () => {
    const results = extract([
      mail('Save! Annual subscription for 49 EUR', { promotional: true, subject: 'Holiday sale', threadId: 'promotion' }),
      mail('See attached.', {
        promotional: true, subject: 'Invoice for December', threadId: 'invoice', hasAttachments: true,
      }),
    ]);
    expect(results.map(({ mail: candidate }) => candidate.threadId)).toEqual(['invoice']);
    expect(results[0]).toMatchObject({ money: undefined, dueDate: undefined });
  });

  it('does not interpret a credit or a request for a missing receipt as a paid invoice', () => {
    const [payment] = extract([
      mail('Amount due: EUR 40.00. Credit: -50,00 PLN', { received: received - 100 }),
      mail('Receipt requested.', { subject: 'Payment receipt requested' }),
    ]);
    expect(payment?.money).toEqual({ amount: 40, currency: 'EUR' });
    const [credit] = extract([mail('Credit −12,99 PLN or -€15.00')]);
    expect(credit?.money).toBeUndefined();
  });

  it('ignores invalid and unrelated dates and keeps a bounded excerpt around both matches', () => {
    const text = 'Doc id 2026-12-26. ' + 'private '.repeat(400)
      + 'Amount due EUR 49.00. ' + 'space '.repeat(90) + 'Due date: 31.02.2026.';
    const [payment] = extract([mail(text)]);
    expect(payment).toMatchObject({ money: { amount: 49, currency: 'EUR' }, dueDate: undefined });
    expect(payment?.excerpt).not.toContain('Doc id');
    expect(payment?.excerpt.length).toBeLessThan(450);
  });

  it('suppresses a later receipt, deduplicates newest invoices and sorts eligible due dates', () => {
    const entries = [
      mail('płatność otrzymana', { subject: 'Potwierdzenie', threadId: 'paid', received: received + 100 }),
      mail('Amount due 90 PLN', { threadId: 'paid' }),
      mail('Amount due 50 PLN. Due date: 2026-12-29', { threadId: 'future' }),
      mail('Amount due 20 PLN. Due date: 2026-12-10', { threadId: 'past' }),
      mail('Amount due 40 PLN. Due date: 2026-12-24', { threadId: 'late' }),
      mail('Amount due 70 PLN. Due date: 2026-12-25', { threadId: 'late', received: received - 100 }),
      mail('Do zapłaty: 99,50 zł', { threadId: 'unscheduled' }),
    ];
    expect(extract(entries).map(({ mail, money }) => [mail.threadId, money?.amount]))
      .toEqual([['late', 40], ['future', 50], ['unscheduled', 99.5]]);
    expect(extract(entries, 0).map(({ mail }) => mail.threadId)).toEqual(['future', 'unscheduled']);
  });
});

const google: Account = { accountId: 'google-fixture', provider: 'google', label: 'Fixture Gmail', username: 'mailbox@example.test' };
const microsoft: Account = { accountId: 'microsoft-fixture', provider: 'microsoft', label: 'Fixture Outlook' };
const context = (fetch: typeof globalThis.fetch, account: Account): SourceContext => ({
  now, timeZone: zone, locale: 'ru', fetch, accounts: [account], getAccessToken: async () => 'fixture-token',
});
const config = (account: Account) => ({ ...paymentsDueSource.defaultConfig, account: account.accountId });

interface Call { url: URL; method?: string; headers: Headers }
function capture(calls: Call[], input: RequestInfo | URL, init?: RequestInit): URL {
  const url = new URL(String(input));
  calls.push({ url, method: init?.method, headers: new Headers(init?.headers) });
  return url;
}

function googleFixture(id: string, amount: number, patch: { labelIds?: string[]; html?: boolean; body?: string; alternateHtml?: string } = {}) {
  const { labelIds = ['INBOX'], html = false, body = 'Amount due EUR ' + amount + '. Due date: 2026-12-27',
    alternateHtml = '<p>Amount due USD 999</p>', ...rest } = patch;
  return {
    id, threadId: 'thread-' + id, internalDate: String(received), labelIds, ...rest,
    payload: {
      mimeType: 'multipart/mixed',
      headers: [{ name: 'Subject', value: 'Invoice for ' + id }, { name: 'From', value: 'Vendor <vendor@example.test>' }],
      parts: [
        { mimeType: 'text/html', body: { data: Buffer.from(html ? body : alternateHtml).toString('base64url') } },
        ...(html ? [] : [{ mimeType: 'text/plain', body: { data: Buffer.from(body).toString('base64url') } }]),
        { mimeType: 'application/pdf', filename: 'fixture.pdf', body: { attachmentId: 'pdf-id' } },
        { mimeType: 'text/plain', filename: 'not-body.txt', body: { data: Buffer.from('Payment received').toString('base64url') } },
      ],
    },
  };
}

describe('mail adapters', () => {
  it('shares the limit of five body requests across concurrent mailbox scans', async () => {
    let active = 0;
    let peak = 0;
    const read = async (id: number) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active--;
      return mail('Due 25 PLN', { threadId: String(id) });
    };
    const both = await Promise.all([readMatchingMail([0, 1, 2, 3], read), readMatchingMail([4, 5, 6, 7], read)]);
    expect(peak).toBe(5);
    expect(both.flat()).toHaveLength(8);
  });

  it('uses Gmail search and full GETs for matched messages, prefers plain text and skips attachment bodies', async () => {
    const calls: Call[] = [];
    let active = 0;
    let peak = 0;
    const ids = ['one', 'two', 'three', 'four', 'five', 'six', 'seven'];
    const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
      const url = capture(calls, input, init);
      if (url.pathname.endsWith('/messages')) return Response.json({ messages: ids.map((id) => ({ id })) });
      const id = url.pathname.split('/').at(-1)!;
      expect(ids).toContain(id);
      active++;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active--;
      return Response.json(googleFixture(id, 49, id === 'seven' ? { labelIds: ['TRASH'] } : {}));
    });
    const results = await paymentsDueSource.collect(config(google), context(fetch, google));
    expect(peak).toBe(5);
    expect(calls.every(({ method }) => method === 'GET')).toBe(true);
    expect(calls[0]?.url.searchParams.get('q')).toContain('newer_than:45d -in:sent -in:trash {');
    expect(calls[0]?.url.searchParams.get('q')).toContain('"termin płatności"');
    expect(calls.slice(1).every(({ url }) => url.searchParams.get('format') === 'full')).toBe(true);
    expect(calls.slice(1).map(({ url }) => url.pathname.split('/').at(-1)).sort()).toEqual([...ids].sort());
    expect(calls.some(({ url }) => url.pathname.includes('/attachments/'))).toBe(false);
    expect(results).toHaveLength(6);
    expect(results[0]).toMatchObject({ meta: { amount: 49, currency: 'EUR', attachmentNames: 'fixture.pdf, not-body.txt', confidence: 'high' } });
  });

  it('reads HTML when Gmail has no plain body and ignores the quoted HTML history', async () => {
    const fetch: typeof globalThis.fetch = async (input) => String(input).includes('/messages?')
      ? Response.json({ messages: [{ id: 'one' }, { id: 'two' }] })
      : Response.json(googleFixture(String(input).includes('/one?') ? 'one' : 'two', 49, {
        html: true,
        body: '<div>Invoice attached.</div><blockquote>Amount due 888 PLN</blockquote><style>Payment received</style>',
      }));
    const found = await paymentsDueSource.collect(config(google), context(fetch, google));
    expect(found).toHaveLength(2);
    expect(found.every(({ meta, detail }) => meta?.confidence === 'low' && !meta.amount && !detail?.includes('888'))).toBe(true);
  });

  it('fills only missing fields from the Gmail HTML alternative without fetching attachments', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async (input) => String(input).includes('/messages?')
      ? Response.json({ messages: [{ id: 'one' }] })
      : Response.json(googleFixture('one', 42, {
        body: 'Amount due EUR 42. Check your invoice.',
        alternateHtml: '<p>64 EUR</p><p>Płatne do</p><p>27 grudnia</p><blockquote>Due date: 2026-12-28</blockquote>',
      })));
    const [payment] = await paymentsDueSource.collect(config(google), context(fetch, google));
    expect(payment?.meta).toMatchObject({ amount: 42, currency: 'EUR', dueDate: '2026-12-27' });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('prefers a labeled invoice amount from the Gmail HTML alternative to an incidental plain-text charge', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async (input) => String(input).includes('/messages?')
      ? Response.json({ messages: [{ id: 'one' }] })
      : Response.json(googleFixture('one', 42, {
        body: 'Invoice available. A charge of 1.23 EUR can apply.',
        alternateHtml: '<p>Invoice total</p><p>42 EUR</p><p>Payment processing fee: 1.23 EUR.</p>',
      })));
    const [payment] = await paymentsDueSource.collect(config(google), context(fetch, google));
    expect(payment?.meta).toMatchObject({ amount: 42, currency: 'EUR' });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('uses Graph KQL, excludes folder matches and only loads bodies for eligible search hits', async () => {
    const calls: Call[] = [];
    const fixture = (id: string, parentFolderId = 'inbox-id') => ({
      id, conversationId: id, subject: 'Faktura testowa', parentFolderId,
      receivedDateTime: new Date(received).toISOString(),
      hasAttachments: true, webLink: 'https://outlook.example.test/message',
      body: { contentType: 'text', content: 'Do zapłaty: 123,45 zł. Termin płatności: 27.12.2026' },
    });
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const url = capture(calls, input, init);
      const leaf = url.pathname.split('/').at(-1);
      if (url.pathname.includes('/mailFolders/')) return Response.json({ id: leaf + '-id' });
      if (leaf === 'messages') return Response.json({
        value: [fixture('one'), fixture('moved'), fixture('sent', 'sentitems-id'), fixture('bin', 'deleteditems-id')],
      });
      if (leaf === 'moved') return Response.json(fixture('moved', 'deleteditems-id'));
      expect(leaf).toBe('one');
      return Response.json(fixture('one'));
    };
    const results = await paymentsDueSource.collect(config(microsoft), context(fetch, microsoft));
    expect(calls.every(({ method }) => method === 'GET')).toBe(true);
    const lookup = calls.find(({ url }) => url.pathname === '/v1.0/me/messages')!;
    expect(lookup.url.searchParams.get('$search')).toMatch(/received>=2026-11-11 AND .*faktura/);
    expect(lookup.url.searchParams.has('$filter') || lookup.url.searchParams.has('$orderby')).toBe(false);
    expect(lookup.headers.has('ConsistencyLevel')).toBe(false);
    expect(lookup.url.searchParams.get('$select')?.split(',')).not.toContain('body');
    const details = calls.filter(({ url }) => url.pathname.startsWith('/v1.0/me/messages/'));
    expect(details.map(({ url }) => url.pathname.split('/').at(-1))).toEqual(['one', 'moved']);
    expect(details[0]?.headers.get('Prefer')).toBe('outlook.body-content-type="text"');
    expect(details.every(({ url }) => url.searchParams.get('$select')?.split(',').includes('body'))).toBe(true);
    expect(calls.some(({ url }) => url.pathname.includes('/attachments'))).toBe(false);
    expect(results).toHaveLength(1);
    expect(results[0]?.meta).toMatchObject({ hasAttachments: true, amount: 123.45, currency: 'PLN', dueDate: '2026-12-27' });
  });
});

describe('local payments', () => {
  it('uses redacted privacy for newly added payment sources', () => {
    expect(paymentsDueSource.defaultPrivacy).toBe('redacted');
  });
  it('keeps the source out of bulk account setup and requests finance consent only for full model sharing', () => {
    const base = defaultSettings();
    const settings = { ...base, accounts: [google, microsoft] };
    const registry = { [PAYMENTS_DUE_SOURCE_ID]: paymentsDueSource };
    expect(addAccountSources([], 'google', google.accountId).map(({ sourceId }) => sourceId)).not.toContain(PAYMENTS_DUE_SOURCE_ID);
    expect(addAccountSources([], 'microsoft', microsoft.accountId).map(({ sourceId }) => sourceId)).not.toContain(PAYMENTS_DUE_SOURCE_ID);
    expect(sourcePermissions(paymentsDueSource, config(google), settings.accounts).origins).toEqual(['https://gmail.googleapis.com/*']);
    expect(sourcePermissions(paymentsDueSource, config(microsoft), settings.accounts).origins).toEqual(['https://graph.microsoft.com/*']);
    const instance = {
      instanceId: 'payments', label: 'Payments', sourceId: PAYMENTS_DUE_SOURCE_ID, config: config(google), enabled: true,
    };
    expect(modelData({ ...settings, sources: [{ ...instance, privacy: 'full' }] }, registry)).toContain('financialAndPaymentInfo');
    expect(modelData({ ...settings, sources: [{ ...instance, privacy: 'local' }] }, registry)).not.toContain('financialAndPaymentInfo');
  });

  it('filters a hidden payment before model use and allows a new amount in the same thread', async () => {
    let amount = 36;
    const fetch: typeof globalThis.fetch = async (input) => String(input).includes('/messages?')
      ? Response.json({ messages: [{ id: 'one' }] })
      : Response.json(googleFixture('one', amount));
    const generate = vi.fn<LLMProvider['generate']>(async () => ({ model: 'fixture', data: { headline: 'Test', sections: [] } }));
    const sources = { [PAYMENTS_DUE_SOURCE_ID]: paymentsDueSource };
    const provider: LLMProvider = { id: 'fixture', name: 'Fixture', defaultModel: 'fixture', keyOptional: true, generate };
    const configProvider = { id: 'fixture', model: 'fixture', apiKey: '' };
    const settings = {
      ...defaultSettings(), modelConsent: true, provider: configProvider, modelBinding: modelDestination(configProvider), accounts: [google],
      sources: [{ instanceId: 'pay', sourceId: PAYMENTS_DUE_SOURCE_ID, label: 'Test bills', privacy: 'full' as const, enabled: true, config: config(google) }],
    };
    const paid = new Set<string>();
    const run = () => runPipeline(settings, {
      sources, providers: { fixture: provider }, now, timeZone: zone, fetch,
      getAccessToken: async () => 'fixture-token', includeItem: (item) => !paid.has(paymentItemKey(item) ?? ''),
    });
    const first = await run();
    paid.add(paymentItemKey(first.items[0])!);
    expect(generate.mock.calls[0]?.[0].prompt).toContain('amount=36');
    expect(generate.mock.calls[0]?.[0].prompt).not.toContain('mailbox@example.test');
    generate.mockClear();
    expect((await run()).items).toEqual([]);
    expect(generate).not.toHaveBeenCalled();
    amount = 49;
    const newBrief = await run();
    expect(newBrief.items[0]?.meta?.amount).toBe(49);
    expect(generate.mock.calls[0]?.[0].prompt).toContain('amount=49');
    expect(generate.mock.calls[0]?.[0].prompt).not.toContain('amount=36');

    const stored: BriefResult = {
      ...first, document: { headline: 'Test', sections: [{ title: 'Bills', bullets: [
        { text: 'Invoice', priority: 'high', itemIds: [first.items[0]!.id] },
        { text: 'Other', priority: 'normal' },
      ] }] },
    };
    const visible = withoutPaidItems(stored, paid);
    expect(visible?.items).toEqual([]);
    expect(visible?.groups[0]?.itemIds).toEqual([]);
    expect(visible?.document?.headline).toBe('');
    expect(visible?.document?.sections[0]?.bullets.map(({ text }) => text)).toEqual(['Other']);
  });
});
