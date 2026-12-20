import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultSettings } from '../src/core/settings';
import { GITHUB_SOURCE_ID } from '../src/lib/oauth/github-config';
import { checkGithubReviews } from '../src/lib/oauth/github-reviews';

const fake = vi.hoisted(() => ({ load: vi.fn(), store: vi.fn(), token: vi.fn() }));
vi.mock('../src/lib/storage', () => ({ loadSettings: fake.load }));
vi.mock('../src/lib/oauth/accounts', () => ({ getGithubRevision: () => 4, saveGithubReviews: fake.store }));
vi.mock('../src/lib/oauth/github-account', () => ({ getGithubAccessToken: fake.token }));

const source = { sourceId: GITHUB_SOURCE_ID, instanceId: 'github-1', label: 'GitHub', enabled: true, privacy: 'local', config: {} };
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fake.load.mockReset().mockResolvedValue({ ...defaultSettings(), sources: [source] });
  fake.store.mockReset().mockResolvedValue(true);
  fake.token.mockReset().mockResolvedValue('fixture-token');
  fetchMock.mockReset().mockImplementation(async () => Response.json([
    { id: 'm', unread: true, reason: 'mention', repository: { full_name: 'example/downlink' }, subject: { title: 'Mention' } },
    { id: 'r', unread: true, reason: 'review_requested', repository: { full_name: 'example/downlink' }, subject: { title: 'Review' } },
  ]));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

describe('Check for reviews', () => {
  it('coalesces requests and stores only review requests without calling an AI endpoint', async () => {
    const first = checkGithubReviews();
    const second = checkGithubReviews();
    expect(second).toBe(first);
    await Promise.all([first, second]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]).toMatchObject([
      'https://api.github.com/notifications?all=false&per_page=50', { method: 'GET' },
    ]);
    expect(fake.store).toHaveBeenCalledWith(
      { checkedAt: expect.any(String), items: [expect.objectContaining({ id: 'r', title: 'Review' })] }, 'github-1', 4,
    );
  });

  it('cannot check a disabled source or publish a stale check', async () => {
    fake.load.mockResolvedValueOnce({ ...defaultSettings(), sources: [{ ...source, enabled: false }] });
    await expect(checkGithubReviews()).rejects.toThrow('Enable GitHub Notifications');
    expect(fetchMock).not.toHaveBeenCalled();
    fake.store.mockResolvedValueOnce(false);
    await expect(checkGithubReviews()).rejects.toThrow('settings changed');
  });
});
