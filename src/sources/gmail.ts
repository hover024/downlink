import type { BriefItem } from '../core/types';
import type { SourceIntegration } from './integration';
import { GMAIL_ORIGIN } from '../lib/oauth/google-config';
import { googleGet } from './google-api';
import { mailWindow, selectWeeklyMail } from '../core/mail-window';

interface GmailConfig {
  [key: string]: string | number | undefined;
  account: string;
  maxItems: number;
  mode: string;
}

interface GmailMetadata {
  id: string;
  labelIds?: string[];
  internalDate?: string;
  snippet?: string;
  payload?: { headers?: { name: string; value: string }[] };
}

const baseUrl = `${GMAIL_ORIGIN}/gmail/v1/users/me`;

function item(mail: GmailMetadata): BriefItem {
  const headers = mail.payload?.headers ?? [];
  const header = (name: string) => headers.find((entry) => entry.name.toLowerCase() === name)?.value.trim();
  const received = new Date(Number(mail.internalDate));
  return {
    id: mail.id,
    sourceId: 'gmail',
    kind: 'message',
    title: header('subject')?.slice(0, 180) || '(no subject)',
    detail: [header('from')?.slice(0, 180), mail.snippet?.trim().slice(0, 300)].filter(Boolean).join(' — ') || undefined,
    start: Number.isFinite(received.getTime()) ? received.toISOString() : undefined,
    meta: { unread: mail.labelIds?.includes('UNREAD') ?? false },
  };
}

export const gmailSource: SourceIntegration<GmailConfig> = {
  dataPermissions: { collect: [], modelWhenFull: ['personalCommunications'] },
  id: 'gmail',
  name: 'Gmail Inbox',
  description: 'Inbox messages from the last seven days, with metadata and previews.',
  defaultPrivacy: 'redacted',
  defaultConfig: { account: '', maxItems: 10, mode: 'all' },
  settings: [
    { key: 'account', label: 'Account', type: 'account', provider: 'google' },
    { key: 'mode', label: 'Messages', type: 'select', options: [
      { value: 'all', label: 'All inbox messages' },
      { value: 'unread', label: 'Unread inbox messages' },
    ] },
    { key: 'maxItems', label: 'Maximum messages', type: 'number', min: 1, max: 25, step: 1 },
  ],
  requiredOrigins: () => [`${GMAIL_ORIGIN}/*`],
  async collect(config, ctx) {
    const request = await googleGet(ctx, config.account);
    const max = typeof config.maxItems === 'number' && Number.isFinite(config.maxItems)
      ? Math.min(25, Math.max(1, Math.trunc(config.maxItems))) : 10;
    const labels = config.mode === 'unread' ? ['INBOX', 'UNREAD'] : ['INBOX'];
    const { start, split, end } = mailWindow(ctx.now);

    async function listMessages(from: number, before: number) {
      const list = new URL(`${baseUrl}/messages`);
      for (const label of labels) list.searchParams.append('labelIds', label);
      list.searchParams.set('q', `after:${Math.floor(from / 1000) - 1} before:${Math.ceil(before / 1000)}`);
      list.searchParams.set('maxResults', String(max));
      list.searchParams.set('fields', 'messages(id)');
      const response = await request(list);
      if (!response.ok) throw new Error(`Could not list Gmail messages (HTTP ${response.status}).`);
      const page = await response.json() as { messages?: { id: string }[] };
      return (page.messages ?? []).slice(0, max);
    }

    const [recent, earlier] = await Promise.all([listMessages(split, end), listMessages(start, split)]);
    const selected = selectWeeklyMail(recent, earlier, max);

    const metadata = await Promise.all(selected.map(async ({ id }) => {
      const url = new URL(`${baseUrl}/messages/${encodeURIComponent(id)}`);
      url.search = new URLSearchParams([
        ['format', 'metadata'], ['metadataHeaders', 'Subject'], ['metadataHeaders', 'From'],
        ['fields', 'id,labelIds,internalDate,snippet,payload(headers)'],
      ]).toString();
      const message = await request(url);
      if (message.status === 404) return null;
      if (!message.ok) throw new Error(`Could not read Gmail message metadata (HTTP ${message.status}).`);
      return await message.json() as GmailMetadata;
    }));
    return metadata.flatMap((mail) => {
      const received = Number(mail?.internalDate);
      return mail && received >= start && received < end && labels.every((label) => mail.labelIds?.includes(label))
        ? [item(mail)] : [];
    }).sort((a, b) => (b.start ?? '').localeCompare(a.start ?? ''));
  },
};
