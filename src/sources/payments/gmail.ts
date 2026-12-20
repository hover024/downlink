import type { Account, SourceContext } from '../../core/types';
import { readOnlyFetch } from '../../lib/read-only-fetch';
import { GMAIL_ORIGIN } from '../../lib/oauth/google-config';
import { googleGet } from '../google-api';
import { DAY_MS, mailHtmlText, readMatchingMail, type PaymentMail } from './mail';

interface Part {
  filename?: string;
  mimeType?: string;
  headers?: { name: string; value: string }[];
  parts?: Part[];
  body?: { data?: string; attachmentId?: string };
}

interface GmailMail {
  id: string;
  threadId?: string;
  labelIds?: string[];
  internalDate?: string;
  payload?: Part;
}

const API = GMAIL_ORIGIN + '/gmail/v1/users/me/messages';

function header(part: Part | undefined, name: string): string | undefined {
  return part?.headers?.find((entry) => entry.name.toLowerCase() === name)?.value.trim();
}

function decodeBody(data: string): string {
  try {
    const bytes = Uint8Array.from(atob(data.replace(/-/g, '+').replace(/_/g, '/')), (value) => value.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
}

function parseParts(payload: Part | undefined) {
  const plain: string[] = [];
  const html: string[] = [];
  const names = new Set<string>();
  let hasAttachments = false;
  function walk(part: Part) {
    if (part.filename || /^attachment\b/i.test(header(part, 'content-disposition') ?? '')) {
      hasAttachments = true;
      if (part.filename) names.add(part.filename);
      return;
    }
    const type = part.mimeType?.toLowerCase();
    if (type?.startsWith('multipart/')) {
      part.parts?.forEach(walk);
      return;
    }
    if (type === 'text/plain' || type === 'text/html') {
      if (part.body?.data) (type === 'text/plain' ? plain : html).push(decodeBody(part.body.data));
    } else if (part.body?.attachmentId) {
      hasAttachments = true;
    }
  }
  if (payload) walk(payload);
  const text = plain.join('\n').trim();
  const htmlText = html.map(mailHtmlText).join('\n').trim();
  return {
    body: text || htmlText,
    alternateBody: text && htmlText && htmlText !== text ? htmlText : undefined,
    attachmentNames: [...names],
    hasAttachments,
  };
}

function mailLink(account: Account, thread: string): string {
  const url = new URL('https://mail.google.com/mail/u/0/');
  if (account.username) {
    url.pathname = '/mail/u/';
    url.searchParams.set('authuser', account.username);
  }
  url.hash = 'all/' + encodeURIComponent(thread);
  return url.href;
}

export async function readGmailPayments(ctx: SourceContext, account: Account, days: number, max: number, terms: readonly string[]): Promise<PaymentMail[]> {
  const request = await googleGet({ ...ctx, fetch: readOnlyFetch(ctx.fetch) }, account.accountId);
  const end = ctx.now.getTime();
  const start = end - days * DAY_MS;
  const keywords = terms.map((term) => /\s/.test(term) ? '"' + term + '"' : term).join(' ');
  const list = new URL(API);
  list.searchParams.set('q', 'newer_than:' + days + 'd -in:sent -in:trash {' + keywords + '}');
  list.searchParams.set('maxResults', String(max));
  list.searchParams.set('fields', 'messages(id,threadId),nextPageToken');
  const matches = new Map<string, { id: string; threadId?: string }>();
  const visited = new Set<string>();
  for (let page = 0; page < 4; page++) {
    const response = await request(list);
    if (!response.ok) throw new Error('Could not search Gmail for payments (HTTP ' + response.status + ').');
    const data = await response.json() as { messages?: { id: string; threadId?: string }[]; nextPageToken?: string };
    for (const match of data.messages ?? []) {
      if (match.id) matches.set(match.id, match);
      if (matches.size >= max) break;
    }
    if (matches.size >= max || !data.nextPageToken || visited.has(data.nextPageToken)) break;
    visited.add(data.nextPageToken);
    list.searchParams.set('pageToken', data.nextPageToken);
  }

  return readMatchingMail([...matches.values()], async ({ id, threadId }) => {
    const url = new URL(API + '/' + encodeURIComponent(id));
    url.searchParams.set('format', 'full');
    url.searchParams.set('fields', 'id,threadId,internalDate,labelIds,payload');
    const response = await request(url);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error('Could not read Gmail payment message (HTTP ' + response.status + ').');
    const mail = await response.json() as GmailMail;
    const received = Number(mail.internalDate);
    if (!(received >= start && received <= end) || mail.labelIds?.some((label) => ['SENT', 'TRASH', 'DRAFT'].includes(label))) return null;
    const thread = mail.threadId || threadId || id;
    return {
      threadId: thread,
      received,
      subject: header(mail.payload, 'subject') || '(no subject)',
      sender: header(mail.payload, 'from'),
      promotional: mail.labelIds?.includes('CATEGORY_PROMOTIONS'),
      url: mailLink(account, thread),
      ...parseParts(mail.payload),
    };
  }, ctx.signal);
}
