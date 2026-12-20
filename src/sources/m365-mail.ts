import type { BriefItem } from '../core/types';
import type { SourceIntegration } from './integration';
import { boundedInt, graphPath, httpsLink, microsoftGraph } from './microsoft-graph';
import { MAIL_LOOKBACK_HOURS, mailWindow, selectWeeklyMail } from '../core/mail-window';

interface MailConfig {
  [key: string]: string | number | undefined;
  account: string;
  maxItems: number;
  onlyLastHours: number;
  mode: string;
}

interface GraphMail {
  id: string;
  subject?: string;
  from?: { emailAddress?: { name?: string; address?: string } };
  receivedDateTime?: string;
  bodyPreview?: string;
  importance?: string;
  webLink?: string;
  isRead?: boolean;
}

export function mapMail(messages: GraphMail[], unreadCount: number): BriefItem[] {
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
      meta: { importance: mail.importance ?? 'normal', unreadCount, unread: mail.isRead === false },
    };
  });
}

export const m365MailSource: SourceIntegration<MailConfig> = {
  dataPermissions: { collect: [], modelWhenFull: ['personalCommunications'] },
  id: 'm365-mail',
  name: 'Microsoft 365 Mail',
  description: 'Inbox messages from the last seven days, short previews and total unread count.',
  defaultPrivacy: 'redacted',
  defaultConfig: { account: '', maxItems: 15, onlyLastHours: MAIL_LOOKBACK_HOURS, mode: 'unread' },
  settings: [
    { key: 'account', label: 'Account', type: 'account', provider: 'microsoft' },
    { key: 'mode', label: 'Messages', type: 'select', options: [
      { value: 'unread', label: 'Unread inbox messages' },
      { value: 'all', label: 'All inbox messages' },
    ] },
    { key: 'maxItems', label: 'Maximum messages', type: 'number', min: 1, max: 50, step: 1 },
    { key: 'onlyLastHours', label: 'Only the last (hours)', type: 'number', min: 1, max: 168, step: 1 },
  ],
  async collect(config, ctx) {
    const graph = microsoftGraph(ctx, config.account);
    const top = boundedInt(config.maxItems, 15, 50);
    const { start, split, end } = mailWindow(ctx.now, boundedInt(config.onlyLastHours, MAIL_LOOKBACK_HOURS, MAIL_LOOKBACK_HOURS));
    const unreadOnly = config.mode !== 'all';
    async function listMessages(from: number, before: number) {
      const path = graphPath('/me/mailFolders/inbox/messages', {
        // Graph requires ordered properties to appear first in the filter.
        $filter: `receivedDateTime ge ${new Date(from).toISOString()} and receivedDateTime lt ${new Date(before).toISOString()}${unreadOnly ? ' and isRead eq false' : ''}`,
        $select: 'id,subject,from,receivedDateTime,bodyPreview,importance,webLink,isRead',
        $orderby: 'receivedDateTime desc',
        $top: String(top),
      });
      const page = await graph.get<{ value: GraphMail[] }>(path);
      return page.value.filter((mail) => {
        const received = Date.parse(mail.receivedDateTime ?? '');
        return received >= from && received < before && (!unreadOnly || mail.isRead === false);
      }).slice(0, top);
    }

    const folder = graphPath('/me/mailFolders/inbox', { $select: 'unreadItemCount' });
    const [recent, earlier, inbox] = await Promise.all([
      listMessages(split, end),
      start < split ? listMessages(start, split) : Promise.resolve([]),
      graph.get<{ unreadItemCount: number }>(folder),
    ]);
    return mapMail(selectWeeklyMail(recent, earlier, top), inbox.unreadItemCount);
  },
};
