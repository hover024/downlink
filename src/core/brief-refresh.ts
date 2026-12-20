import { isBriefStale, lastScheduledAt, nextBriefAt } from './settings';
import type { BriefResult, SourceError } from './types';

const RETRY_DELAYS = [60_000, 5 * 60_000, 15 * 60_000];

export interface BriefRefresh {
  attemptedAt: string;
  successfulAt?: string;
  windowAt: number;
  failures: number;
  retryAt?: number;
  resumeRetryAt?: number;
  errors: SourceError[];
}

function lastSuccessful(brief: BriefResult | null, refresh: BriefRefresh | null): string | undefined {
  return refresh ? refresh.successfulAt : brief?.groups.length ? brief.generatedAt : undefined;
}

export function nextRefresh(
  brief: BriefResult, previous: BriefResult | null, refresh: BriefRefresh | null,
  briefTime: string, finishedAt: Date, transient: boolean,
): BriefRefresh {
  const windowAt = lastScheduledAt(briefTime, new Date(brief.generatedAt)).getTime();
  if (brief.groups.length && !transient) {
    return { attemptedAt: brief.generatedAt, successfulAt: brief.generatedAt, windowAt, failures: 0, errors: [] };
  }
  const failures = (refresh?.windowAt === windowAt ? refresh.failures : 0) + 1;
  const delay = transient ? RETRY_DELAYS[failures - 1] : undefined;
  const nextWindow = nextBriefAt(briefTime, new Date(brief.generatedAt)).getTime();
  const retryAt = delay === undefined ? undefined : finishedAt.getTime() + delay;
  // After the alarm retries run out, a later foreground event can try again.
  const resumeRetryAt = transient && delay === undefined
    ? finishedAt.getTime() + RETRY_DELAYS[RETRY_DELAYS.length - 1]!
    : undefined;
  return {
    attemptedAt: brief.generatedAt,
    successfulAt: lastSuccessful(previous, refresh),
    windowAt,
    failures,
    retryAt: retryAt !== undefined && retryAt < nextWindow ? retryAt : undefined,
    resumeRetryAt: resumeRetryAt !== undefined && resumeRetryAt < nextWindow ? resumeRetryAt : undefined,
    errors: brief.errors,
  };
}

export function shouldCatchUp(
  brief: BriefResult | null, refresh: BriefRefresh | null, briefTime: string, now: Date, resuming = false,
): boolean {
  const windowAt = lastScheduledAt(briefTime, now).getTime();
  if (refresh?.windowAt === windowAt && refresh.failures > 0) {
    const retryAt = refresh.retryAt ?? (resuming ? refresh.resumeRetryAt : undefined);
    return retryAt !== undefined && retryAt <= now.getTime();
  }
  return isBriefStale(lastSuccessful(brief, refresh), briefTime, now);
}
