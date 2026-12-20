import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { BriefBullet, BriefItem, BriefResult } from '../src/core/types';
import { mailText } from '../src/entrypoints/brief/brief-items';
import { paymentPresentation } from '../src/sources/payments/presentation';
import { MailList, PaymentsCard } from '../src/entrypoints/brief/SourceLists';

const sample: BriefItem = {
  sourceId: 'payments-due', kind: 'message', title: 'Sample invoice', id: `payments:${'a'.repeat(64)}`,
  start: '2026-03-01T10:00:00Z', meta: { amount: 25.60, currency: 'EUR', dueDate: '2026-03-15' },
};
const duplicate = { ...sample, id: `another-feed:${'a'.repeat(64)}`, start: '2026-03-02T10:00:00Z' };
const otherInvoice = { ...sample, id: `another-feed:${'b'.repeat(64)}` };
const mail: BriefItem = {
  id: 'mail:sample', sourceId: 'gmail', kind: 'message', title: 'International &amp; local',
  detail: '"Example Sender" <sender@example.invalid> — Short&#39;s\u200b preview.\u00a0  With extra space.',
};
const paymentBullet: BriefBullet = { text: 'Pay the invoice.', itemIds: [sample.id, duplicate.id], priority: 'high' };
const mailBullet: BriefBullet = { text: 'New mail.', itemIds: [mail.id], priority: 'normal' };
const brief: BriefResult = {
  generatedAt: '2026-03-02T10:00:00Z',
  document: {
    headline: '',
    sections: [
      { ...{ kind: 'payments-due' }, title: 'Ждёт оплаты', bullets: [paymentBullet, mailBullet] },
      { title: 'Inbox', bullets: [paymentBullet, mailBullet] },
    ],
  },
  items: [sample, duplicate, otherInvoice, mail],
  groups: [
    { instanceId: 'payments', label: 'Ждёт оплаты', privacy: 'full', itemIds: [sample.id] },
    { instanceId: 'another-feed', label: 'Другой аккаунт', privacy: 'local', itemIds: [duplicate.id, otherInvoice.id] },
    { instanceId: 'mail', label: 'Inbox', privacy: 'full', itemIds: [mail.id] },
  ],
  errors: [],
};

describe('payment presentation', () => {
  it('uses one row per payment key and keeps distinct payments and unrelated model bullets', () => {
    const view = paymentPresentation(brief, new Set(['payments', 'another-feed']));
    expect(view.groupIds).toEqual(new Set(['payments', 'another-feed']));
    expect(view.items).toEqual([duplicate, otherInvoice]);
    expect(view.sections).toEqual([{ title: 'Inbox', bullets: [mailBullet] }]);
    expect(view.notes).toEqual([mailBullet]);
    expect(view.local).toBe(false);

    const html = renderToStaticMarkup(createElement(PaymentsCard, {
      ...view, byId: new Map(brief.items.map((item) => [item.id, item])), language: 'ru', onMarkPaid: () => {},
    }));
    expect(html.match(/<h2>Ждёт оплаты/g)).toHaveLength(1);
    expect(html.match(/class="mark-paid /g)).toHaveLength(2);
    expect(html).toContain('Дополнения из сводки');
  });

  it('recognizes an empty configured group and preserves summary notes about regular inbox items', () => {
    const sections = [{ title: 'Ждет оплаты', kind: 'payments-due', bullets: [mailBullet] }];
    const emptyResult: BriefResult = {
      ...brief,
      items: [mail],
      groups: [{ instanceId: 'payments', label: 'Bills', privacy: 'local', itemIds: [] }],
      document: { headline: '', sections },
    };
    expect(paymentPresentation(emptyResult, new Set(['payments']))).toMatchObject({
      items: [], sections: [], notes: [mailBullet], local: true,
    });
    expect(paymentPresentation({ ...emptyResult, groups: [] }, new Set())).toMatchObject({ sections, notes: [] });
  });
});

describe('compact mail', () => {
  it('separates sender and preview, decodes entities and removes padding from cached mail', () => {
    expect(mailText(mail)).toEqual({
      title: 'International & local', sender: 'Example Sender', preview: "Short's preview. With extra space.",
    });
    expect(mailText({ ...mail, detail: 'Plain preview with no sender.' })).toMatchObject({ preview: 'Plain preview with no sender.' });
  });

  it('limits the initial inbox list and puts the preview inside a closed disclosure', () => {
    const items = Array.from({ length: 8 }, (_, index) => ({ ...mail, title: `Message ${index}`, id: String(index) }));
    const html = renderToStaticMarkup(createElement(MailList, { items, language: 'ru' }));
    expect(html.match(/class="source-list-row"/g)).toHaveLength(6);
    expect(html).toContain('<details class="source-preview small">');
    expect(html).not.toContain('<details open');
    expect(html).toContain('Показать ещё · 2');
  });
});
