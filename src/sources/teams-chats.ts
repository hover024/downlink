import { Parser } from 'htmlparser2';
import type { BriefItem } from '../core/types';
import type { SourceIntegration } from './integration';
import { boundedInt, graphPath, httpsLink, microsoftGraph } from './microsoft-graph';

interface TeamsConfig {
  [key: string]: string | number | undefined;
  account: string;
  maxChats: number;
}

interface ChatMessage {
  id: string;
  messageType?: string;
  createdDateTime: string;
  from?: { user?: { id?: string; displayName?: string } } | null;
  body?: { content?: string; contentType?: string };
  webUrl?: string | null;
  deletedDateTime?: string | null;
}

interface Chat {
  id: string;
  topic?: string | null;
  webUrl?: string;
  viewpoint?: { lastMessageReadDateTime?: string | null } | null;
  lastMessagePreview?: Pick<ChatMessage, 'createdDateTime' | 'from'> | null;
}

const SEPARATORS = new Set(['br', 'div', 'p', 'li', 'blockquote', 'td', 'tr']);
const NON_CONTENT = new Set(['script', 'style', 'template']);

function previewText(content: string, html: boolean): string {
  const parts: string[] = [];
  if (html) {
    let ignored = 0;
    const parser = new Parser({
      onopentag(name) { if (NON_CONTENT.has(name)) ignored++; },
      ontext(value) { if (!ignored) parts.push(value); },
      onclosetag(name) {
        if (NON_CONTENT.has(name)) ignored--;
        if (!ignored && SEPARATORS.has(name)) parts.push(' ');
      },
    });
    parser.end(content);
  } else {
    parts.push(content);
  }
  return parts.join('').replace(/\s+/g, ' ').trim().slice(0, 300);
}

const lastRead = (chat: Chat) => Date.parse(chat.viewpoint?.lastMessageReadDateTime ?? '');

export function findUnreadChats(chats: Chat[], myId: string): Chat[] {
  return chats.filter((chat) => {
    const last = chat.lastMessagePreview;
    const sender = last?.from?.user?.id;
    return !!last && !!sender && sender !== myId && Date.parse(last.createdDateTime) > lastRead(chat);
  });
}

export function mapUnreadChatMessages(chat: Chat, messages: ChatMessage[], myId: string): BriefItem[] {
  const cutoff = lastRead(chat);
  return messages.flatMap((message) => {
    const sender = message.from?.user;
    if (message.messageType !== 'message' || message.deletedDateTime || !sender?.id || sender.id === myId
      || !(Date.parse(message.createdDateTime) > cutoff)) return [];
    return [{
      id: `${chat.id}:${message.id}`,
      sourceId: 'teams-chats',
      kind: 'message',
      title: [chat.topic, sender?.displayName].filter(Boolean).join(' — ') || 'Teams message',
      detail: previewText(message.body?.content ?? '', message.body?.contentType === 'html') || undefined,
      start: message.createdDateTime,
      url: httpsLink(message.webUrl) ?? httpsLink(chat.webUrl),
    }];
  });
}

export const teamsChatsSource: SourceIntegration<TeamsConfig> = {
  dataPermissions: { collect: [], modelWhenFull: ['personalCommunications'] },
  id: 'teams-chats',
  name: 'Microsoft Teams chats',
  description: 'Unread messages in recent one-to-one and group chats.',
  defaultPrivacy: 'redacted',
  defaultConfig: { account: '', maxChats: 5 },
  settings: [
    { key: 'account', label: 'Account', type: 'account', provider: 'microsoft' },
    { key: 'maxChats', label: 'Maximum chats', type: 'number', min: 1, max: 15, step: 1 },
  ],
  async collect(config, ctx) {
    const graph = microsoftGraph(ctx, config.account);
    const limit = boundedInt(config.maxChats, 5, 15);
    const me = await graph.get<{ id: string }>(graphPath('/me', { $select: 'id' }));
    const path = graphPath('/me/chats', {
      $expand: 'lastMessagePreview',
      $orderby: 'lastMessagePreview/createdDateTime desc',
      $top: '50',
    });
    const unread = new Map<string, Chat>();
    let hasReadMarker = false;
    let hasMessages = false;
    for await (const chats of graph.pages<Chat>(path, 5)) {
      hasReadMarker ||= chats.some((chat) => Number.isFinite(lastRead(chat)));
      hasMessages ||= chats.some((chat) => !!chat.lastMessagePreview);
      for (const chat of findUnreadChats(chats, me.id)) unread.set(chat.id, chat);
      if (unread.size >= limit) break;
    }
    if (hasMessages && !hasReadMarker) throw new Error('Microsoft Graph did not return Teams read timestamps. Unread status could not be determined.');

    const chats = [...unread.values()].slice(0, limit);
    const items: BriefItem[] = [];
    // Graph's chat endpoints do not support $select. Cap body reads and
    // use only the fields needed for previews.
    for (let i = 0; i < chats.length; i += 5) {
      const batch = await Promise.all(chats.slice(i, i + 5).map(async (chat) => {
        const path = graphPath(`/chats/${encodeURIComponent(chat.id)}/messages`, {
          $top: '5',
          $orderby: 'createdDateTime desc',
        });
        const { value } = await graph.get<{ value: ChatMessage[] }>(path);
        return mapUnreadChatMessages(chat, value.slice(0, 5), me.id);
      }));
      items.push(...batch.flat());
    }
    return items;
  },
};
