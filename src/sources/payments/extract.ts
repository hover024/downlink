import { daysUntil, localDateKey } from '../../core/dates';
import { DAY_MS, type PaymentMail } from './mail';

export const DEFAULT_PAYMENT_KEYWORDS = [
  'faktura', 'faktura VAT', 'do zapłaty', 'termin płatności', 'przypomnienie o płatności',
  'wezwanie do zapłaty', 'rachunek', 'opłata', 'płatność', 'e-Doręczenia', 'invoice',
  'payment due', 'amount due', 'bill', 'renewal', 'subscription', 'счёт', 'счет на оплату', 'оплатить',
].join('\n');

const PAID_TERMS = ['płatność otrzymana', 'dziękujemy za wpłatę', 'opłacono', 'payment received', 'receipt', 'оплачено'];
const PAID_STATEMENT = /(?<![\p{L}\p{N}])(?:płatność otrzymana|dziękujemy za wpłatę|opłacono|payment received|оплачено)(?![\p{L}\p{N}])/iu;
const PAID_NEGATION = /(?:no payment received|payment not received|not paid|nie opłacono|nie otrzymano|не оплачено|receipt (?:requested|missing|required|needed|pending)|(?:request|awaiting|missing)\s+(?:a |your |payment )?receipt)/iu;
const QUOTE_HEADER = /^(?:[-– ]*Original Message[-– ]*|W dniu .{1,350} napisa[łl][^:]*:|On .{1,350} wrote:|From:\s*.+\nSent:)/imu;
const AMOUNT_HINT = /(?<![\p{L}\p{N}])(?:kwota płatności|suma należności|сумма платежа)(?![\p{L}\p{N}])/giu;
const DUE_HINT = /(?<![\p{L}\p{N}])(?:termin (?:płatności|zapłaty)|data wymagalności|płatn(?:e|y|a) do|(?:zapłać|opłacić) do|due date|due (?:by|on)|payment due|amount due|pay (?:by|before)|next (?:charge|payment)(?: date)?|renews on|оплатить до|срок (?:оплаты|платежа)|к оплате)(?![\p{L}\p{N}])/giu;
const REFUND_SUBJECT = /^(?:(?:re|fw|fwd|odp|pd):\s*)*(?:(?:your |payment )?refund|credit note|faktura korygująca|do zwrotu|zwrot|возврат)(?![\p{L}\p{N}])/iu;
const REFUND_NOTICE = /(?<![\p{L}\p{N}])do zwrotu[ \t]*(?:[:=]|(?=\d|[$€£₽]))|(?:^|\n)[ \t]*(?:(?:kwota zwrotu|refund(?: amount)?|сумма возврата)[ \t]*(?:[:=]|(?=\d|[$€£₽]))|(?:credit note|faktura korygująca)[ \t]*(?:[:#\d]|\n|$))|(?<!\p{L})(?:refund (?:issued|processed|completed)|zwrot (?:środków )?(?:zlecony|zrealizowany)|возврат (?:выполнен|оформлен))(?!\p{L})/iu;
const INVOICE_SUBJECT = /^(?:(?:re|fw|fwd|odp|pd):\s*)*(?:(?:twoja |new |your |e-)?(?:faktur[ayę]|invoice|rachunek|сч[её]т)|przypomnienie o płatności|payment reminder)(?![\p{L}\d])/iu;
const INVOICE_TEXT = /faktur[ayę]|invoice|rachunek|сч[её]т|amount due|do zapłaty|к оплате/iu;
const PAYMENT_REQUEST = /termin (?:płatności|zapłaty)|płatne do|do zapłaty|amount due|payment due|balance due|next (?:charge|payment)|оплатить до|срок оплаты|к оплате/iu;
const SOFT_DUE_HINT = /data płatności|scheduled payment date|дата предстоящего платежа/giu;
const DATE_CONTEXT_BREAK = /(?:wystawion[aoey]|data wystawienia|issued|invoice date|order date|date of purchase|delivery|wysyłk|zamówienia|дата выставления|дата заказа)/iu;
const MONTHS = [
  ['stycznia', 'january', 'jan', 'января'], ['lutego', 'february', 'feb', 'февраля'], ['marca', 'march', 'mar', 'марта'],
  ['kwietnia', 'april', 'apr', 'апреля'], ['maja', 'may', 'мая'], ['czerwca', 'june', 'jun', 'июня'],
  ['lipca', 'july', 'jul', 'июля'], ['sierpnia', 'august', 'aug', 'августа'], ['września', 'september', 'sep', 'sept', 'сентября'],
  ['października', 'october', 'oct', 'октября'], ['listopada', 'november', 'nov', 'ноября'], ['grudnia', 'december', 'dec', 'декабря'],
];
const monthWords = MONTHS.flat().join('|');
const DATE = new RegExp(
  String.raw`(?<![\p{L}\p{N}/-])(?:(\d{4})[-./](\d{1,2})[-./](\d{1,2})|(\d{1,2})[-./](\d{1,2})[-./](\d{4})(?:[ \t]*r\.?)?|(\d{1,2})(?:st|nd|rd|th)?[ \t\n]+(?:of[ \t\n]+)?(${monthWords})\.?(?:[ \t\n]+(\d{4}))?|(${monthWords})\.?[ \t\n]+(\d{1,2})(?:st|nd|rd|th)?(?:,?[ \t\n]+(\d{4}))?)(?![\p{L}\p{N}/-])`,
  'giu',
);
const DATE_RANGE_END = /(?<=\d[-–—])(\d{1,2})\.(\d{1,2})\.(\d{4})(?![\p{L}\p{N}])/gu;
const SHORT_DATE = /(?<![\p{L}\p{N}./-])(\d{1,2})\.(\d{1,2})\.(\d{2})(?![\p{L}\p{N}/-]|\.\d)/gu;
const amountNumber = String.raw`(?:\d{1,3}(?:[ .,\u00a0\u202f]\d{3})+|\d+)(?:[.,]\d{1,2})?`;
const signedAmount = String.raw`(?:[-−][ \t\u00a0]*)?${amountNumber}`;
const amountGap = String.raw`[ \t\u00a0\u202f]*(?:\n[ \t\u00a0\u202f]*)?`;
const currencySymbol = '[€$£₽]';
const currencyPrefix = '(?:PLN|EUR|USD|GBP|RUB|CZK|CHF|CAD|AUD|' + currencySymbol + ')';
const currencySuffix = '(?:PLN|EUR|USD|GBP|RUB|CZK|CHF|CAD|AUD|zł(?:oty|ote|otych)?|euro|руб(?:\\.|лей|ля)?|' + currencySymbol + ')';
const AMOUNT = new RegExp(
  String.raw`(?<![\p{L}\p{N}.,/])(?:(?:([-−])[ \t]*)?(${currencyPrefix})${amountGap}(${signedAmount})|(${signedAmount})${amountGap}(${currencySuffix}))(?![\p{L}\p{N}])`,
  'giu',
);
const CURRENCY_LABEL = new RegExp(
  String.raw`(?:kwota(?: (?:płatności|należności|do zapłaty|brutto))?(?: w|[ \t]*[[(])|amount in|сумма в|waluta\s*:|currency\s*:|валюта\s*:)${amountGap}(${currencySuffix})(?!\p{L})`,
  'giu',
);
const BALANCE_LABEL = 'do zapłaty|amount due|balance due|total due|к оплате';
const GROSS_LABEL = String.raw`(?:kwota faktury|(?:kwota )?brutto|invoice total|total invoice amount|invoice amount|(?:gross )?total(?:[ \t]+incl\.? VAT)?|incl\.? VAT|including VAT|razem|сумма сч[её]та|итого(?: по сч[её]ту)?)`;
const NET_LABEL = String.raw`(?:(?:kwota )?netto|sub[ -]?total|excl\.? VAT|excluding VAT|suma częściowa)`;
const BEFORE_NET = new RegExp(String.raw`(?<![\p{L}\p{N}])${NET_LABEL}[ \t:*=]*$`, 'iu');
const AFTER_NET = new RegExp(String.raw`^[ \t(]*${NET_LABEL}(?![\p{L}\p{N}])`, 'iu');
const AFTER_GROSS = new RegExp(String.raw`^[ \t(]*${GROSS_LABEL}(?![\p{L}\p{N}])`, 'iu');
const PAYMENT_FEE = String.raw`(?:opłat[ayę] (?:manipulacyjn[aąe]|transakcyjn[aąe]|serwisow[aąe]|za (?:obsługę|płatność|przelew)(?: online)?|operatora płatności)|doliczan[aoeyą]+[ \t]+(?:jest[ \t]+)?opłat[ayę]|(?:payment(?:[- ]processing| gateway)?|card(?: processing)?|processing|service|convenience|handling) fee|комисси[яию] (?:плат[её]жного (?:сервиса|оператора)|за (?:оплату|перевод|обработку)))`;
const FEE_BEFORE_AMOUNT = new RegExp(String.raw`${PAYMENT_FEE}(?:[ \t]+of)?[ \t:=(]*\n?[ \t]*$`, 'iu');
const FEE_AFTER_AMOUNT = new RegExp(String.raw`^[ \t(,–—-]*${PAYMENT_FEE}(?!\p{L})`, 'iu');
const INVOICE_TABLE_HEADER = /(?:^|\n)[^\S\n]*data wystawienia[^\S\n]*\n[^\S\n]*(?:data płatności|termin płatności)[^\S\n]*\n[^\S\n]*kwota[^\n]*\n/iu;
const TABLE_ROW = /^[^\S\n]*[\p{L}\d/-]+\s*\n[^\S\n]*(\d{1,2}\.\d{1,2}\.\d{4})[^\S\n]*\n[^\S\n]*(\d{1,2}\.\d{1,2}\.\d{4})[^\S\n]*\n[^\S\n]*\d[\d .,  ]*[^\S\n]*(?:\n|$)/u;
const CURRENCIES: Record<string, string> = { EURO: 'EUR', '€': 'EUR', '$': 'USD', '£': 'GBP', '₽': 'RUB' };

interface Match<T> { value: T; start: number; end: number }
type MoneyMatch = Match<Money> & { rank: number };
export interface Money { amount: number; currency?: string }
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

function stripQuotedMail(body: string): string {
  const clean = body.replace(/\r\n?|\u2028|\u2029/g, '\n')
    .replace(/[\u00ad\u034f\u200b\u200e\u200f\u2060\ufeff]/g, '').normalize('NFC');
  const footer = clean.search(QUOTE_HEADER);
  return (footer < 0 ? clean : clean.slice(0, footer)).split('\n').filter((line) => !/^\s*>/.test(line))
    .join('\n').replace(/\n(?:[ \t]*\n)+/g, '\n').trim();
}

function locate<T>(text: string, re: RegExp, parse: (match: RegExpMatchArray) => T | undefined): Match<T>[] {
  return [...text.matchAll(re)].flatMap((match) => {
    const value = parse(match);
    const start = match.index ?? 0;
    return value === undefined ? [] : [{ value, start, end: start + match[0].length }];
  });
}

function currencyCode(unit: string): string {
  const uppercase = unit.toUpperCase();
  return uppercase.startsWith('РУБ') ? 'RUB' : uppercase.startsWith('ZŁ') ? 'PLN' : CURRENCIES[uppercase] ?? uppercase;
}

function parseMoney(signed: string, currency?: string, allowZero = false): Money | undefined {
  if (/^[-−]/.test(signed)) return undefined;
  const number = signed.replace(/[ \u00a0\u202f]/g, '');
  const decimal = /[.,](\d{1,2})$/.exec(number);
  const integer = number.slice(0, decimal?.index ?? number.length).replace(/[.,]/g, '');
  const amount = Number(integer + (decimal ? '.' + decimal[1] : ''));
  if (!Number.isFinite(amount) || (amount === 0 && !allowZero) || amount > 999_999_999) return undefined;
  return currency ? { amount, currency } : { amount };
}

function moneyFromMatch(match: RegExpMatchArray): Money | undefined {
  return match[1] ? undefined : parseMoney(match[3] ?? match[4]!, currencyCode(match[2] ?? match[5]!));
}

function labeledAmountPattern(label: string): RegExp {
  // Invoice templates often put a footnote marker after the label and the amount on the next line.
  return new RegExp(
    String.raw`(?<![\p{L}\d])(?:${label})(?![\p{L}\d])[ \t\u00a0*†¹²³]*[:=]?${amountGap}(?:(${currencyPrefix})${amountGap})?(${signedAmount})(?:${amountGap}(${currencySuffix})(?![\p{L}\p{N}]|[ \t]+\d)|(?![\p{L}\d]|[.,/-]\d))`,
    'giu',
  );
}

const LABELED_BALANCE = labeledAmountPattern(BALANCE_LABEL);
const LABELED_INVOICE_TOTAL = labeledAmountPattern(GROSS_LABEL);

function findInvoiceAmount(text: string): MoneyMatch | undefined {
  const currencies = new Set([...text.matchAll(CURRENCY_LABEL)].map((match) => currencyCode(match[1]!)));
  const [currency] = currencies;
  const readLabel = (pattern: RegExp, rank: number): MoneyMatch | undefined => {
    const labeled = locate(text, pattern, (match) => {
      const explicitUnit = match[1] ?? match[3];
      const money = parseMoney(match[2]!, explicitUnit ? currencyCode(explicitUnit) : currency, pattern === LABELED_BALANCE);
      return !explicitUnit && currencies.size > 1 && money?.amount !== 0 ? undefined : money;
    }).sort((a, b) => Number(a.value.amount !== 0) - Number(b.value.amount !== 0))[0];
    return labeled && { ...labeled, rank };
  };
  const labeled = readLabel(LABELED_BALANCE, 3) ?? readLabel(LABELED_INVOICE_TOTAL, 2);
  if (labeled) return labeled;

  const amounts = locate(text, AMOUNT, moneyFromMatch).filter(({ start, end }) =>
    !FEE_BEFORE_AMOUNT.test(text.slice(Math.max(0, start - 100), start))
    && !FEE_AFTER_AMOUNT.test(text.slice(end, end + 100))
    && !BEFORE_NET.test(text.slice(Math.max(0, start - 40), start))
    && !AFTER_NET.test(text.slice(end, end + 40)),
  );
  const gross = amounts.find(({ end }) => AFTER_GROSS.test(text.slice(end, end + 40)));
  if (gross) return { ...gross, rank: 2 };
  const hints = locate(text, AMOUNT_HINT, (match) => match[0]);
  const direct = amounts.sort((a, b) => precedingHint(a, hints, 48) - precedingHint(b, hints, 48))[0];
  return direct && { ...direct, rank: Number(Number.isFinite(precedingHint(direct, hints, 48))) };
}

function calendarDate(year: number, month: number, day: number): string | undefined {
  if (!Number.isInteger(year) || year < 1900 || year > 2200 || !month || !day) return undefined;
  const iso = new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
  return iso === [year, String(month).padStart(2, '0'), String(day).padStart(2, '0')].join('-') ? iso : undefined;
}

function dateFromMatch(match: RegExpMatchArray, receivedDay: string): string | undefined {
  const quotedYear = match[1] ?? match[6] ?? match[9] ?? match[12];
  const monthWord = match[8] ?? match[10];
  let month = monthWord
    ? MONTHS.findIndex((entry) => entry.includes(monthWord.toLowerCase())) + 1
    : Number(match[2] ?? match[5]);
  let day = Number(match[3] ?? match[4] ?? match[7] ?? match[11]);
  // Slash dates can be day-first or month-first. Accept the unambiguous forms.
  if (match[4] && match[0].includes('/')) {
    if (day <= 12 && month <= 12 && day !== month) return undefined;
    if (month > 12 && day <= 12) [day, month] = [month, day];
  }
  if (quotedYear) return calendarDate(Number(quotedYear), month, day);
  const year = Number(receivedDay.slice(0, 4));
  const received = Date.parse(receivedDay);
  const dates = [year, year - 1, year + 1].map((candidate) => calendarDate(candidate, month, day))
    .filter((date): date is string => date !== undefined);
  const closest = dates.sort((a, b) => Math.abs(Date.parse(a) - received) - Math.abs(Date.parse(b) - received))[0];
  return closest && Math.abs(Date.parse(closest) - received) <= 183 * DAY_MS ? closest : undefined;
}

function precedingHint<T>(match: Match<T>, hints: readonly Match<string>[], maxGap: number, text?: string): number {
  let nearest = Infinity;
  for (const { end } of hints) {
    const gap = match.start - end;
    if (gap < 0 || gap > maxGap || (text && DATE_CONTEXT_BREAK.test(text.slice(end, match.start)))) continue;
    nearest = Math.min(nearest, gap);
  }
  return nearest;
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

function tableDeadline(text: string, cutoff: string): Match<string> | undefined {
  const header = INVOICE_TABLE_HEADER.exec(text);
  if (!header || !PAYMENT_REQUEST.test(text)) return undefined;
  const deadlines: Match<string>[] = [];
  let offset = header.index + header[0].length;
  // The issuer's export flattens the header and each invoice row to four lines.
  for (let count = 0; count < 60; count++) {
    const row = TABLE_ROW.exec(text.slice(offset));
    if (!row) break;
    const [day, month, year] = row[2]!.split('.').map(Number);
    const due = calendarDate(year!, month!, day!);
    const start = offset + row[0].lastIndexOf(row[2]!);
    if (due) deadlines.push({ value: due, start, end: start + row[2]!.length });
    offset += row[0].length;
  }
  deadlines.sort((a, b) => a.value.localeCompare(b.value));
  return deadlines.find(({ value }) => value >= cutoff) ?? deadlines.at(-1);
}

function findFields(text: string, receivedDay: string, invoice: boolean, cutoff: string) {
  const money = findInvoiceAmount(text);
  const dates = [
    ...locate(text, DATE, (match) => dateFromMatch(match, receivedDay)),
    ...locate(text, DATE_RANGE_END, (match) => calendarDate(Number(match[3]), Number(match[2]), Number(match[1]))),
  ];
  const near = (hints: Match<string>[], maxGap: number, earliest?: string) => dates
    .map((date) => ({ date, distance: precedingHint(date, hints, maxGap, text) }))
    .filter(({ date, distance }) => Number.isFinite(distance) && (!earliest || date.value >= earliest))
    .sort((a, b) => a.distance - b.distance)[0]?.date;
  const hints = locate(text, DUE_HINT, (match) => match[0]);
  // Two-digit years are only meaningful immediately after a due-date label.
  const short = locate(text, SHORT_DATE, (match) => calendarDate(2000 + Number(match[3]), Number(match[2]), Number(match[1])))
    .find(({ start }) => hints.some(({ end }) => start >= end && start - end <= 16 && /^[:= \t\n]*$/u.test(text.slice(end, start))));
  const due = (invoice ? tableDeadline(text, cutoff) : undefined)
    ?? near(hints, 55)
    ?? short
    ?? (invoice ? near(locate(text, SOFT_DUE_HINT, (match) => match[0]), 30, receivedDay) : undefined);
  return { money, due };
}

export function collectPaymentCandidates(
  messages: readonly PaymentMail[], keywords: readonly string[], now: Date, zone: string, overdueGraceDays: number,
): PaymentCandidate[] {
  const threads = new Set<string>();
  const ordered = [...messages].sort((a, b) => b.received - a.received);
  const candidates: PaymentCandidate[] = [];
  const cutoff = new Date(Date.parse(localDateKey(now, zone)) - overdueGraceDays * DAY_MS).toISOString().slice(0, 10);
  for (const mail of ordered) {
    if (threads.has(mail.threadId)) continue;
    const subject = mail.subject.normalize('NFC');
    const body = stripQuotedMail(mail.body);
    const alternateBody = mail.alternateBody ? stripQuotedMail(mail.alternateBody) : '';
    const text = [subject, body].join('\n');
    if (REFUND_SUBJECT.test(subject) || REFUND_NOTICE.test(body) || REFUND_NOTICE.test(alternateBody)) {
      threads.add(mail.threadId);
      continue;
    }
    if (!PAID_NEGATION.test(text) && (PAID_STATEMENT.test(text) || /\breceipt\b/i.test(mail.subject))) {
      threads.add(mail.threadId);
      continue;
    }
    const alternate = alternateBody ? [subject, alternateBody].join('\n') : '';
    if (!matchesKeyword(text, keywords) && !matchesKeyword(alternate, keywords)) continue;
    const invoiceSubject = INVOICE_SUBJECT.test(subject);
    if (mail.promotional && !invoiceSubject && !PAYMENT_REQUEST.test(text) && !PAYMENT_REQUEST.test(alternate)) continue;
    threads.add(mail.threadId);
    const invoice = invoiceSubject || (Boolean(mail.hasAttachments) && (INVOICE_TEXT.test(text) || INVOICE_TEXT.test(alternate)));
    const receivedDay = localDateKey(new Date(mail.received), zone);
    const primary = findFields(text, receivedDay, invoice, cutoff);
    const fallback = alternate ? findFields(alternate, receivedDay, invoice, cutoff) : undefined;
    if (primary.money?.value.amount === 0 || fallback?.money?.value.amount === 0) continue;
    const htmlMoney = fallback?.money;
    const plainMoney = primary.money;
    const useHtmlMoney = htmlMoney && (!plainMoney || htmlMoney.rank > plainMoney.rank
      || (htmlMoney.rank === plainMoney.rank && htmlMoney.value.amount === plainMoney.value.amount
        && !plainMoney.value.currency && Boolean(htmlMoney.value.currency)));
    const money = useHtmlMoney ? htmlMoney : plainMoney;
    const due = primary.due ?? fallback?.due;
    const daysUntilDue = due ? daysUntil(due.value, now, zone) : undefined;
    if (daysUntilDue !== undefined && daysUntilDue < -overdueGraceDays) continue;
    const excerpt = [
      matchingWindows(text, [useHtmlMoney ? undefined : plainMoney, primary.due].filter((match) => match !== undefined)),
      matchingWindows(alternate, [useHtmlMoney ? htmlMoney : undefined, primary.due ? undefined : fallback?.due]
        .filter((match) => match !== undefined)),
    ].filter(Boolean).join(' … ');
    candidates.push({ mail, money: money?.value, dueDate: due?.value, daysUntilDue, excerpt });
  }
  return candidates.sort((a, b) => (a.daysUntilDue ?? Infinity) - (b.daysUntilDue ?? Infinity) || b.mail.received - a.mail.received);
}
