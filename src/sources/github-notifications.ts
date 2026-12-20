import type { BriefItem, SourceConfig, SourceContext } from '../core/types';
import { GITHUB_ACCOUNT_ID, GITHUB_API, GITHUB_LOGIN, GITHUB_SOURCE_ID } from '../lib/oauth/github-config';
import type { SourceIntegration } from './integration';

const REASONS = {
  review_requested: 'Review requested',
  mention: 'Mention',
  team_mention: 'Team mention',
};
const TYPES = { PullRequest: ['pulls', 'pull'], Issue: ['issues', 'issues'], Discussion: ['discussions', 'discussions'] } as const;
const LIMIT = 10;
const MAX_PAGES = 5;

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

export function notificationItems(payload: unknown, reviewOnly = false): BriefItem[] {
  if (!Array.isArray(payload)) throw new Error('GitHub returned an invalid notifications response.');
  const items = new Map<string, BriefItem>();
  for (const notification of payload as Notification[]) {
    const reason = notification?.reason;
    const title = notification?.subject?.title;
    const repository = notification?.repository?.full_name;
    const id = notification?.id;
    if (notification?.unread !== true || !reason || !Object.hasOwn(REASONS, reason) || (reviewOnly && reason !== 'review_requested') || typeof id !== 'string'
      || typeof title !== 'string' || !title.trim() || typeof repository !== 'string'
      || !/^[\w.-]+\/[\w.-]+$/.test(repository) || repository.split('/').some((part) => part === '.' || part === '..')) continue;
    const start = Date.parse(notification.updated_at ?? '');
    items.set(id, {
      id,
      sourceId: GITHUB_SOURCE_ID,
      kind: 'message',
      title: title.trim().slice(0, 300),
      detail: `${REASONS[reason as keyof typeof REASONS]} · ${repository}`,
      start: Number.isFinite(start) ? new Date(start).toISOString() : undefined,
      url: itemLink(repository, notification.subject),
    });
  }
  return mostRecent(items.values());
}

function mostRecent(items: Iterable<BriefItem>): BriefItem[] {
  return [...items].sort((a, b) => (b.start ?? '').localeCompare(a.start ?? '')).slice(0, LIMIT);
}

function notifications(ctx: SourceContext, token: string, page: number) {
  const query = new URLSearchParams({ all: 'false', per_page: '50' });
  if (page > 1) query.set('page', String(page));
  return ctx.fetch(`${GITHUB_API}/notifications?${query}`, {
    method: 'GET',
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' },
    credentials: 'omit',
    redirect: 'error',
    signal: ctx.signal,
  });
}

export async function collectGithubNotifications(ctx: SourceContext, reviewOnly = false): Promise<BriefItem[]> {
  if (!ctx.getAccessToken) throw new Error('Connect GitHub in Downlink Settings.');
  let token = await ctx.getAccessToken(GITHUB_ACCOUNT_ID);
  let renewed = false;
  const items = new Map<string, BriefItem>();
  for (let page = 1; page <= MAX_PAGES; page++) {
    ctx.signal?.throwIfAborted();
    let response = await notifications(ctx, token, page);
    if (response.status === 401 && !renewed) {
      renewed = true;
      token = await ctx.getAccessToken(GITHUB_ACCOUNT_ID, token);
      response = await notifications(ctx, token, page);
    }
    if (!response.ok) throw new Error(`GitHub notifications request failed (HTTP ${response.status}).`);
    for (const item of notificationItems(await response.json(), reviewOnly)) {
      if (!items.has(item.id)) items.set(item.id, item);
    }
    // The header only tells us that another page exists. Keep requests on the fixed GitHub API URL.
    if (items.size >= LIMIT || !/<[^>]+>;\s*rel="next"/i.test(response.headers.get('Link') ?? '')) break;
  }
  return mostRecent(items.values());
}

export const githubNotificationsSource: SourceIntegration<SourceConfig> = {
  id: GITHUB_SOURCE_ID,
  name: 'GitHub Notifications',
  description: 'Unread review requests, mentions and team mentions.',
  requiresConnection: true,
  defaultPrivacy: 'local',
  defaultConfig: {},
  settings: [],
  dataPermissions: { collect: [], modelWhenFull: ['personalCommunications'] },

  collect: (_config, ctx) => collectGithubNotifications(ctx),
};
