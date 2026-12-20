import { Parser } from 'htmlparser2';

export const DAY_MS = 86_400_000;

export interface PaymentMail {
  threadId: string;
  received: number;
  subject: string;
  sender?: string;
  body: string;
  alternateBody?: string;
  promotional?: boolean;
  url?: string;
  hasAttachments?: boolean;
  attachmentNames?: string[];
}

const MAX_BODY_REQUESTS = 5;
let activeReaders = 0;
const waitingReaders: (() => void)[] = [];

/** Share the body request limit across accounts and across providers. */
export async function readMatchingMail<T>(
  matches: readonly T[], read: (match: T) => Promise<PaymentMail | null>, signal?: AbortSignal,
): Promise<PaymentMail[]> {
  const result = await Promise.all(matches.map(async (match) => {
    if (activeReaders < MAX_BODY_REQUESTS) activeReaders++;
    else await new Promise<void>((ready) => waitingReaders.push(ready));
    try {
      signal?.throwIfAborted();
      return await read(match);
    } finally {
      const next = waitingReaders.shift();
      if (next) next();
      else activeReaders--;
    }
  }));
  return result.filter((mail): mail is PaymentMail => mail !== null);
}

const blocks = new Set(['br', 'div', 'p', 'li', 'td', 'tr', 'hr']);
const skip = new Set(['blockquote', 'script', 'style', 'head', 'template']);

export function mailHtmlText(html: string): string {
  const parts: string[] = [];
  let depth = 0;
  let ignoredAt = 0;
  const parser = new Parser({
    onopentag(name, attrs) {
      depth++;
      if (ignoredAt) return;
      if (skip.has(name) || /(?:gmail_quote|yahoo_quoted|divRplyFwdMsg)/i.test(`${attrs.class ?? ''} ${attrs.id ?? ''}`)) {
        ignoredAt = depth;
      } else if (blocks.has(name)) parts.push('\n');
    },
    ontext(text) {
      if (!ignoredAt) parts.push(text);
    },
    onclosetag(name) {
      if (!ignoredAt && blocks.has(name)) parts.push('\n');
      if (depth === ignoredAt) ignoredAt = 0;
      depth--;
    },
  });
  parser.end(html);
  return parts.join('');
}
