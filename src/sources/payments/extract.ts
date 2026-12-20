import { daysUntil } from '../../core/dates';
import type { PaymentMail } from './mail';

export const DEFAULT_PAYMENT_KEYWORDS = [
  'faktura', 'faktura VAT', 'do zapłaty', 'termin płatności', 'przypomnienie o płatności',
  'wezwanie do zapłaty', 'rachunek', 'opłata', 'płatność', 'e-Doręczenia', 'invoice',
  'payment due', 'amount due', 'bill', 'renewal', 'subscription', 'счёт', 'счет на оплату', 'оплатить',
].join('\n');

const PAID_TERMS = ['płatność otrzymana', 'dziękujemy za wpłatę', 'opłacono', 'payment received', 'receipt', 'оплачено'];
const PAID_STATEMENT = /(?<![\p{L}\p{N}])(?:płatność otrzymana|dziękujemy za wpłatę|opłacono|payment received|оплачено)(?![\p{L}\p{N}])/iu;
const PAID_NEGATION = /(?:no payment received|payment not received|not paid|nie opłacono|nie otrzymano|не оплачено|receipt (?:requested|missing|required|needed|pending)|(?:request|awaiting|missing)\s+(?:a |your |payment )?receipt)/iu;
const QUOTE_HEADER = /^(?:[-– ]*Original Message[-– ]*|W dniu .{1,350} napisa[łl][^:]*:|On .{1,350} wrote:|From:\s*.+\nSent:)/imu;
const AMOUNT_HINT = /do zapłaty|razem|total(?: due)?|amount due|к оплате/giu;
const DUE_HINT = /termin płatności|zapłać do|due date|due by|payment due|amount due|оплатить до|срок оплаты|к оплате/giu;
const MONTHS = [
  ['stycznia', 'january', 'jan'], ['lutego', 'february', 'feb'], ['marca', 'march', 'mar'],
  ['kwietnia', 'april', 'apr'], ['maja', 'may'], ['czerwca', 'june', 'jun'],
  ['lipca', 'july', 'jul'], ['sierpnia', 'august', 'aug'], ['września', 'september', 'sep', 'sept'],
  ['października', 'october', 'oct'], ['listopada', 'november', 'nov'], ['grudnia', 'december', 'dec'],
];
const monthWords = MONTHS.flat().join('|');
const DATE = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(?:(\d{4})-(\d\d)-(\d\d)|(\d{1,2})\.(\d{1,2})\.(\d{4})|(\d{1,2})[ \t]+(${monthWords})\.?[ \t]+(\d{4})|(${monthWords})\.?[ \t]+(\d{1,2}),?[ \t]+(\d{4}))(?!\d)`,
  'giu',
);
const amountNumber = String.raw`(?:\d{1,3}(?:[ .,\u00a0\u202f]\d{3})+|\d+)(?:[.,]\d{1,2})?`;
const signedAmount = String.raw`(?:[-−][ \t\u00a0]*)?${amountNumber}`;
const currencySymbol = '[€$£₽]';
const currencyPrefix = '(?:PLN|EUR|USD|GBP|RUB|CZK|CHF|CAD|AUD|' + currencySymbol + ')';
const currencySuffix = '(?:PLN|EUR|USD|GBP|RUB|CZK|CHF|CAD|AUD|zł|руб(?:\\.|лей|ля)?|' + currencySymbol + ')';
const AMOUNT = new RegExp(
  String.raw`(?<![\p{L}\p{N}.,])(?:(?:([-−])[ \t]*)?(${currencyPrefix})[ \t\u00a0]*(${signedAmount})|(${signedAmount})[ \t\u00a0]*(${currencySuffix}))(?![\p{L}\p{N}])`,
  'giu',
);
const CURRENCIES: Record<string, string> = { 'ZŁ': 'PLN', '€': 'EUR', '$': 'USD', '£': 'GBP', '₽': 'RUB' };

interface Match<T> { value: T; start: number; end: number }
export interface Money { amount: number; currency: string }
export interface PaymentCandidate {
  mail: PaymentMail;
  money?: Money;
  dueDate?: string;
  daysUntilDue?: number;
  excerpt: string;
}

export function paymentKeywords(value: string): string[] {
  return [...new Set(value.split(/\r?\n/).map((line) => line.normalize('NFC')
    .replace(/[^\p{L}\p{N}\p{M} -]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60))
    .filter((term) => /[\p{L}\p{N}]/u.test(term)))].slice(0, 24);
}

export function paymentSearchTerms(keywords: readonly string[]): string[] {
  return [...new Map([...keywords, ...PAID_TERMS].map((term) => [term.toLowerCase(), term])).values()];
}

export function stripQuotedMail(body: string): string {
  const clean = body.replace(/\r\n?/g, '\n').normalize('NFC');
  const footer = clean.search(QUOTE_HEADER);
  return (footer < 0 ? clean : clean.slice(0, footer)).split('\n').filter((line) => !/^\s*>/.test(line)).join('\n').trim();
}

function locate<T>(text: string, re: RegExp, parse: (match: RegExpMatchArray) => T | undefined): Match<T>[] {
  return [...text.matchAll(re)].flatMap((match) => {
    const value = parse(match);
    const start = match.index ?? 0;
    return value === undefined ? [] : [{ value, start, end: start + match[0].length }];
  });
}

function moneyFromMatch(match: RegExpMatchArray): Money | undefined {
  const signed = match[3] ?? match[4]!;
  if (match[1] || /^[-−]/.test(signed)) return undefined;
  const number = signed.replace(/[ \u00a0\u202f]/g, '');
  const decimal = /[.,](\d{1,2})$/.exec(number);
  const integer = number.slice(0, decimal?.index ?? number.length).replace(/[.,]/g, '');
  const amount = Number(integer + (decimal ? '.' + decimal[1] : ''));
  if (!Number.isFinite(amount) || amount <= 0 || amount > 999_999_999) return undefined;
  const unit = (match[2] ?? match[5]!).toUpperCase();
  return { amount, currency: unit.startsWith('РУБ') ? 'RUB' : CURRENCIES[unit] ?? unit };
}

function dateFromMatch(match: RegExpMatchArray): string | undefined {
  const year = Number(match[1] ?? match[6] ?? match[9] ?? match[12]);
  const monthWord = match[8] ?? match[10];
  const month = monthWord
    ? MONTHS.findIndex((entry) => entry.includes(monthWord.toLowerCase())) + 1
    : Number(match[2] ?? match[5]);
  const day = Number(match[3] ?? match[4] ?? match[7] ?? match[11]);
  if (year < 1900 || year > 2200 || !month || !day) return undefined;
  const iso = new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
  return iso === [year, String(month).padStart(2, '0'), String(day).padStart(2, '0')].join('-') ? iso : undefined;
}

function precedingHint<T>(match: Match<T>, hints: readonly Match<string>[], maxGap: number): number {
  return Math.min(Infinity, ...hints.map(({ end }) => match.start >= end && match.start - end <= maxGap ? match.start - end : Infinity));
}

function matchingWindows(text: string, matches: readonly Match<unknown>[]): string {
  const windows: { start: number; end: number }[] = [];
  for (const match of [...matches].sort((a, b) => a.start - b.start)) {
    const start = Math.max(0, match.start - 200);
    const end = Math.min(text.length, match.end + 200);
    const previous = windows.at(-1);
    if (previous && start <= previous.end) previous.end = Math.max(previous.end, end);
    else windows.push({ start, end });
  }
  return windows.map(({ start, end }) => text.slice(start, end).replace(/\s+/g, ' ').trim()).join(' … ');
}

function matchesKeyword(text: string, keywords: readonly string[]): boolean {
  const haystack = ' ' + text.toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ') + ' ';
  return keywords.some((term) => haystack.includes(' ' + term.toLowerCase().replace(/-+/g, ' ') + ' '));
}

export function collectPaymentCandidates(
  messages: readonly PaymentMail[], keywords: readonly string[], now: Date, zone: string, overdueGraceDays: number,
): PaymentCandidate[] {
  const threads = new Set<string>();
  const ordered = [...messages].sort((a, b) => b.received - a.received);
  const candidates: PaymentCandidate[] = [];
  for (const mail of ordered) {
    if (threads.has(mail.threadId)) continue;
    const body = stripQuotedMail(mail.body);
    const text = [mail.subject.normalize('NFC'), body].join('\n');
    if (!PAID_NEGATION.test(text) && (PAID_STATEMENT.test(text) || /\breceipt\b/i.test(mail.subject))) {
      threads.add(mail.threadId);
      continue;
    }
    if (!matchesKeyword(text, keywords)) continue;
    threads.add(mail.threadId);
    const amounts = locate(text, AMOUNT, moneyFromMatch);
    const amountHints = locate(text, AMOUNT_HINT, (match) => match[0]);
    const money = amounts.sort((a, b) => precedingHint(a, amountHints, 48) - precedingHint(b, amountHints, 48))[0];
    const dueHints = locate(text, DUE_HINT, (match) => match[0]);
    const dates = locate(text, DATE, dateFromMatch).filter((entry) => Number.isFinite(precedingHint(entry, dueHints, 55)));
    const due = dates.sort((a, b) => precedingHint(a, dueHints, 55) - precedingHint(b, dueHints, 55))[0];
    const daysUntilDue = due ? daysUntil(due.value, now, zone) : undefined;
    if (daysUntilDue !== undefined && daysUntilDue < -overdueGraceDays) continue;
    const matches = [money, due].filter((match): match is Match<Money> | Match<string> => match !== undefined);
    candidates.push({ mail, money: money?.value, dueDate: due?.value, daysUntilDue, excerpt: matchingWindows(text, matches) });
  }
  return candidates.sort((a, b) => (a.daysUntilDue ?? Infinity) - (b.daysUntilDue ?? Infinity) || b.mail.received - a.mail.received);
}
