import type { BriefItem } from '../../core/types';
import { collectGithubNotifications } from '../../sources/github-notifications';
import { readOnlyFetch } from '../read-only-fetch';
import { loadSettings } from '../storage';
import { getGithubRevision, saveGithubReviews } from './accounts';
import { getGithubAccessToken } from './github-account';
import { GITHUB_SOURCE_ID } from './github-config';

export interface GithubReviews {
  checkedAt: string;
  items: BriefItem[];
}

let checking: Promise<void> | undefined;

export function checkGithubReviews(): Promise<void> {
  checking ??= collectReviews().finally(() => { checking = undefined; });
  return checking;
}

async function collectReviews() {
  const settings = await loadSettings();
  const source = settings.sources.find((source) => source.sourceId === GITHUB_SOURCE_ID && source.enabled);
  if (!source) throw new Error('Enable GitHub Notifications in Settings first.');
  const revision = getGithubRevision();
  const items = await collectGithubNotifications({
    now: new Date(),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    locale: settings.language,
    fetch: readOnlyFetch((url, options) => fetch(url, options)),
    signal: AbortSignal.timeout(15_000),
    getAccessToken: (_id, rejected) => getGithubAccessToken(rejected),
  }, true);
  if (!await saveGithubReviews({ checkedAt: new Date().toISOString(), items }, source.instanceId, revision)) {
    throw new Error('GitHub settings changed during the review check. Try again.');
  }
}
