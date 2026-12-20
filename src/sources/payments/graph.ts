import type { SourceContext } from '../../core/types';
import { graphPath, httpsLink, microsoftGraph } from '../microsoft-graph';
import { DAY_MS, mailHtmlText, readMatchingMail, type PaymentMail } from './mail';

interface GraphMail {
  id: string;
  conversationId?: string;
  parentFolderId?: string;
  subject?: string;
  from?: { emailAddress?: { name?: string; address?: string } };
  receivedDateTime?: string;
  webLink?: string;
  hasAttachments?: boolean;
  isDraft?: boolean;
  body?: { contentType?: string; content?: string };
}

const LIST_FIELDS = 'id,conversationId,subject,from,receivedDateTime,webLink,hasAttachments,parentFolderId,isDraft';

export async function readGraphPayments(ctx: SourceContext, accountId: string, days: number, max: number, terms: readonly string[]): Promise<PaymentMail[]> {
  const graph = microsoftGraph(ctx, accountId);
  const end = ctx.now.getTime();
  const start = end - days * DAY_MS;
  const date = new Date(start).toISOString().slice(0, 10);
  const search = terms.map((term) => {
    const words = term.toLowerCase().split(/[\s-]+/).filter(Boolean);
    return words.length > 1 ? '(' + words.join(' AND ') + ')' : words[0];
  }).filter(Boolean).join(' OR ');
  const path = graphPath('/me/messages', {
    $search: '"received>=' + date + ' AND (' + search + ')"',
    $select: LIST_FIELDS,
    $top: String(Math.min(100, max * 2)),
  });

  // Search results can include mail from any folder. Resolve well-known folder aliases
  // to mailbox-specific IDs, then apply folder and exact timestamp checks locally.
  const excluded = new Set((await Promise.all(['sentitems', 'deleteditems'].map((folder) =>
    graph.get<{ id: string }>(graphPath('/me/mailFolders/' + folder, { $select: 'id' })),
  ))).map(({ id }) => id));
  const eligible = (mail: GraphMail) => {
    const received = Date.parse(mail.receivedDateTime ?? '');
    return !mail.isDraft && mail.parentFolderId && !excluded.has(mail.parentFolderId) && received >= start && received <= end;
  };
  const selected = new Set<string>();
  for await (const page of graph.pages<GraphMail>(path, 4)) {
    for (const mail of page) {
      if (eligible(mail) && mail.id) selected.add(mail.id);
      if (selected.size >= max) break;
    }
    if (selected.size >= max) break;
  }

  return readMatchingMail([...selected], async (id) => {
    let mail: GraphMail;
    try {
      mail = await graph.get<GraphMail>(
        graphPath('/me/messages/' + encodeURIComponent(id), { $select: LIST_FIELDS + ',body' }),
        { Prefer: 'outlook.body-content-type="text"' },
      );
    } catch (error) {
      // A message might be removed or moved between the search and the detail request.
      if (error instanceof HttpError && error.status === 404) return null;
      throw error;
    }
    if (!eligible(mail)) return null;
    const content = mail.body?.content ?? '';
    return {
      threadId: mail.conversationId || id,
      subject: mail.subject?.trim() || '(no subject)',
      received: Date.parse(mail.receivedDateTime!),
      sender: mail.from?.emailAddress?.name || mail.from?.emailAddress?.address,
      url: httpsLink(mail.webLink),
      body: mail.body?.contentType?.toLowerCase() === 'html' ? mailHtmlText(content) : content,
      hasAttachments: mail.hasAttachments,
    };
  }, ctx.signal);
}
import { HttpError } from '../../core/http-error';
