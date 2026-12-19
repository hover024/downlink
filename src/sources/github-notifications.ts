import type { BriefItem, SourceConfig, SourceContext } from '../core/types';
import { GITHUB_ACCOUNT_ID, GITHUB_API, GITHUB_LOGIN } from '../lib/oauth/github-config';
import type { SourceIntegration } from './integration';

const REASONS = {
  review_requested: 'Review requested',
  mention: 'Mention',
  team_mention: 'Team mention',
};
const TYPES = { PullRequest: ['pulls', 'pull'], Issue: ['issues', 'issues'], Discussion: ['discussions', 'discussions'] } as const;
const LIMIT = 10;

interface Notification {
  id?: string;
  unread?: boolean;
  reason?: string;
  updated_at?: string;
  repository?: { full_name?: string };
  subject?: { title?: string; type?: string; url?: string };
}

function itemLink(repository: string, subject?: Notification['subject']): string {
  const type = subject?.type;
  if (!type || !Object.hasOwn(TYPES, type) || typeof subject?.url !== 'string') return `${GITHUB_LOGIN}/${repository}`;
  const [api, web] = TYPES[type as keyof typeof TYPES];
  try {
    const url = new URL(subject.url);
    const prefix = `/repos/${repository}/${api}/`;
    const number = url.pathname.slice(prefix.length);
    if (url.origin === GITHUB_API && url.pathname.startsWith(prefix) && /^\d+$/.test(number)) {
      return `${GITHUB_LOGIN}/${repository}/${web}/${number}`;
    }
  } catch {
    // Keep an entry with unusual subject URLs readable by linking to its repository.
  }
  return `${GITHUB_LOGIN}/${repository}`;
}

export function notificationItems(payload: unknown): BriefItem[] {
  if (!Array.isArray(payload)) throw new Error('GitHub returned an invalid notifications response.');
  const items = new Map<string, BriefItem>();
  for (const notification of payload as Notification[]) {
    const reason = notification?.reason;
    const title = notification?.subject?.title;
    const repository = notification?.repository?.full_name;
    const id = notification?.id;
    if (notification?.unread !== true || !reason || !Object.hasOwn(REASONS, reason) || typeof id !== 'string'
      || typeof title !== 'string' || !title.trim() || typeof repository !== 'string'
      || !/^[\w.-]+\/[\w.-]+$/.test(repository) || repository.split('/').some((part) => part === '.' || part === '..')) continue;
    const start = Date.parse(notification.updated_at ?? '');
    items.set(id, {
      id,
      sourceId: 'github-notifications',
      kind: 'message',
      title: title.trim().slice(0, 300),
      detail: `${REASONS[reason as keyof typeof REASONS]} · ${repository}`,
      start: Number.isFinite(start) ? new Date(start).toISOString() : undefined,
      url: itemLink(repository, notification.subject),
    });
  }
  return [...items.values()].sort((a, b) => (b.start ?? '').localeCompare(a.start ?? '')).slice(0, LIMIT);
}

function notifications(ctx: SourceContext, token: string) {
  return ctx.fetch(`${GITHUB_API}/notifications?all=false&per_page=50`, {
    method: 'GET',
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' },
    credentials: 'omit',
    redirect: 'error',
    signal: ctx.signal,
  });
}

export const githubNotificationsSource: SourceIntegration<SourceConfig> = {
  id: 'github-notifications',
  name: 'GitHub Notifications',
  description: 'Unread review requests, mentions and team mentions.',
  requiresConnection: true,
  defaultPrivacy: 'local',
  defaultConfig: {},
  settings: [],
  dataPermissions: { collect: [], modelWhenFull: ['personalCommunications'] },

  async collect(_config, ctx) {
    if (!ctx.getAccessToken) throw new Error('Connect GitHub in Downlink Settings.');
    const token = await ctx.getAccessToken(GITHUB_ACCOUNT_ID);
    let response = await notifications(ctx, token);
    if (response.status === 401) {
      const renewed = await ctx.getAccessToken(GITHUB_ACCOUNT_ID, token);
      response = await notifications(ctx, renewed);
    }
    if (!response.ok) throw new Error(`GitHub notifications request failed (HTTP ${response.status}).`);
    return notificationItems(await response.json());
  },
};
