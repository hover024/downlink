import { describe, expect, it, vi } from 'vitest';
import type { SourceContext } from '../src/core/types';
import { GITHUB_ACCOUNT_ID } from '../src/lib/oauth/github-config';
import { readOnlyFetch } from '../src/lib/read-only-fetch';
import { collectGithubNotifications, githubNotificationsSource, notificationItems } from '../src/sources/github-notifications';

const review = {
  id: '1', unread: true, reason: 'review_requested', updated_at: '2026-12-20T08:00:00Z',
  repository: { full_name: 'example/downlink' },
  subject: { title: 'Review this PR', type: 'PullRequest', url: 'https://api.github.com/repos/example/downlink/pulls/12' },
};

describe('GitHub Notifications source', () => {
  it('keeps actionable unread items and reconstructs links on GitHub', () => {
    const items = notificationItems([
      review,
      { ...review, id: '2', reason: 'subscribed' },
      { ...review, id: '3', unread: false },
      { ...review, id: '4', reason: 'mention', subject: { ...review.subject, url: 'https://elsewhere.test/pulls/12' } },
      { ...review, id: '5', repository: { full_name: '../anything' } },
      null,
    ]);
    expect(items).toMatchObject([
      { id: '1', url: 'https://github.com/example/downlink/pull/12', detail: 'Review requested · example/downlink' },
      { id: '4', url: 'https://github.com/example/downlink', detail: 'Mention · example/downlink' },
    ]);
    expect(githubNotificationsSource.defaultPrivacy).toBe('local');
  });

  it('reads with GET, retries a rejected token once and sends no other requests', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(Response.json([review]));
    const getAccessToken = vi.fn().mockResolvedValueOnce('fixture-old').mockResolvedValueOnce('fixture-new');
    const ctx: SourceContext = { fetch, getAccessToken, now: new Date(), timeZone: 'UTC', locale: 'en' };
    expect(await githubNotificationsSource.collect({}, ctx)).toHaveLength(1);
    expect(getAccessToken.mock.calls).toEqual([[GITHUB_ACCOUNT_ID], [GITHUB_ACCOUNT_ID, 'fixture-old']]);
    expect(fetch.mock.calls.map(([url, init]) => [String(url), init?.method, new Headers(init?.headers).get('authorization')])).toEqual([
      ['https://api.github.com/notifications?all=false&per_page=50', 'GET', 'Bearer fixture-old'],
      ['https://api.github.com/notifications?all=false&per_page=50', 'GET', 'Bearer fixture-new'],
    ]);
    await expect(readOnlyFetch(fetch)('https://api.github.com/notifications', { method: 'PUT' })).rejects.toThrow('only allows GET');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('finds review requests beyond the first page without following the header URL', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json([
        { ...review, id: 'mention', reason: 'mention' },
        { ...review, id: 'subscribed', reason: 'subscribed' },
      ], { headers: { Link: '<https://other.example.test/next>; rel="next"' } }))
      .mockResolvedValueOnce(Response.json([review]));
    const ctx: SourceContext = { fetch, getAccessToken: async () => 'fixture', now: new Date(), timeZone: 'UTC', locale: 'en' };
    expect(await collectGithubNotifications(ctx, true)).toMatchObject([{ id: review.id }]);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      'https://api.github.com/notifications?all=false&per_page=50',
      'https://api.github.com/notifications?all=false&per_page=50&page=2',
    ]);
  });

  it('stops after five pages of unrelated notifications', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json([{ ...review, reason: 'subscribed' }], {
      headers: { Link: '<https://api.github.com/notifications>; rel="next"' },
    }));
    const ctx: SourceContext = { fetch, getAccessToken: async () => 'fixture', now: new Date(), timeZone: 'UTC', locale: 'en' };
    expect(await collectGithubNotifications(ctx)).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(5);
  });
});
