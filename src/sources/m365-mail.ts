import type { BriefItem } from '../core/types';
import type { SourceIntegration } from './integration';
import { boundedInt, graphPath, httpsLink, microsoftGraph } from './microsoft-graph';

interface MailConfig {
  [key: string]: string | number | undefined;
  account: string;
  maxItems: number;
  onlyLastHours: number;
}

interface GraphMail {
  id: string;
  subject?: string;
  from?: { emailAddress?: { name?: string; address?: string } };
  receivedDateTime?: string;
  bodyPreview?: string;
  importance?: string;
  webLink?: string;
}

export function mapUnreadMail(messages: GraphMail[], unreadCount: number): BriefItem[] {
  return messages.map((mail) => {
    const sender = mail.from?.emailAddress;
    const preview = mail.bodyPreview?.trim().slice(0, 300);
    return {
      id: mail.id,
      sourceId: 'm365-mail',
      kind: 'message',
      title: mail.subject || '(no subject)',
      detail: [sender?.name || sender?.address, preview].filter(Boolean).join(' — ') || undefined,
      start: mail.receivedDateTime,
      url: httpsLink(mail.webLink),
      meta: { importance: mail.importance ?? 'normal', unreadCount },
    };
  });
}

export const m365MailSource: SourceIntegration<MailConfig> = {
  dataPermissions: { collect: [], modelWhenFull: ['personalCommunications'] },
  id: 'm365-mail',
  name: 'Microsoft 365 Mail',
  description: 'Recent unread Inbox messages and the total unread count.',
  defaultPrivacy: 'redacted',
  defaultConfig: { account: '', maxItems: 15, onlyLastHours: 24 },
  settings: [
    { key: 'account', label: 'Account', type: 'account', provider: 'microsoft' },
    { key: 'maxItems', label: 'Maximum messages', type: 'number', min: 1, max: 50, step: 1 },
    { key: 'onlyLastHours', label: 'Only the last (hours)', type: 'number', min: 1, max: 168, step: 1 },
  ],
  async collect(config, ctx) {
    const graph = microsoftGraph(ctx, config.account);
    const top = boundedInt(config.maxItems, 15, 50);
    const since = new Date(ctx.now.getTime() - boundedInt(config.onlyLastHours, 24, 168) * 3_600_000).toISOString();
    const path = graphPath('/me/mailFolders/inbox/messages', {
      // Graph requires ordered properties to appear first in the filter.
      $filter: `receivedDateTime ge ${since} and isRead eq false`,
      $select: 'id,subject,from,receivedDateTime,bodyPreview,importance,webLink',
      $orderby: 'receivedDateTime desc',
      $top: String(top),
    });
    const folder = graphPath('/me/mailFolders/inbox', { $select: 'unreadItemCount' });
    const [page, inbox] = await Promise.all([
      graph.get<{ value: GraphMail[] }>(path),
      graph.get<{ unreadItemCount: number }>(folder),
    ]);
    return mapUnreadMail(page.value.slice(0, top), inbox.unreadItemCount);
  },
};
