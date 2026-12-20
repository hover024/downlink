import type { ModelRequestState } from './pipeline';
import { isBriefStale, lastScheduledAt, nextBriefAt } from './settings';
import type { BriefResult, SourceError } from './types';

const RETRY_DELAYS = [60_000, 5 * 60_000, 15 * 60_000];

export interface BriefRefresh {
  attemptedAt: string;
  successfulAt?: string;
  windowAt: number;
  failures: number;
  retryAt?: number;
  errors: SourceError[];
}

export interface BriefGenerationFeedback {
  message: string;
  warning?: boolean;
}

export function describeGeneration(
  brief: BriefResult,
  model: { name: string; consent: boolean; request: ModelRequestState },
): BriefGenerationFeedback {
  const sourceError = brief.errors[0];
  if (sourceError && !brief.groups.length) {
    return {
      message: `No request sent to ${model.name}. Could not read sources. ${sourceError.label}: ${sourceError.message}`,
      warning: true,
    };
  }
  if (brief.llmError) {
    const status = {
      skipped: `No request sent to ${model.name}.`,
      attempted: `Tried to reach ${model.name}. No response received.`,
      responded: `${model.name} replied, but the AI summary could not be generated.`,
    }[model.request];
    return { message: `${status} ${brief.llmError}`, warning: true };
  }
  let message: string;
  if (brief.document) {
    message = `${model.name} generated the brief.`;
  } else {
    const reason = !model.consent
      ? 'Model sharing is off.'
      : brief.items.length
        ? 'Source privacy kept all collected items local.'
        : 'The sources returned no items to summarize.';
    message = `No request sent to ${model.name}. ${reason}`;
  }
  return sourceError ? { message: `${message} ${sourceError.label}: ${sourceError.message}`, warning: true } : { message };
}

function lastSuccessful(brief: BriefResult | null, refresh: BriefRefresh | null): string | undefined {
  return refresh?.successfulAt ?? (brief?.groups.length ? brief.generatedAt : undefined);
}

export function nextRefresh(
  brief: BriefResult, previous: BriefResult | null, refresh: BriefRefresh | null,
  briefTime: string, finishedAt: Date, transient: boolean,
): BriefRefresh {
  const windowAt = lastScheduledAt(briefTime, new Date(brief.generatedAt)).getTime();
  if (brief.groups.length) {
    return { attemptedAt: brief.generatedAt, successfulAt: brief.generatedAt, windowAt, failures: 0, errors: [] };
  }
  const failures = (refresh?.windowAt === windowAt ? refresh.failures : 0) + 1;
  const delay = transient ? RETRY_DELAYS[failures - 1] : undefined;
  const retryAt = delay === undefined ? undefined : finishedAt.getTime() + delay;
  return {
    attemptedAt: brief.generatedAt,
    successfulAt: lastSuccessful(previous, refresh),
    windowAt,
    failures,
    retryAt: retryAt !== undefined && retryAt < nextBriefAt(briefTime, new Date(brief.generatedAt)).getTime() ? retryAt : undefined,
    errors: brief.errors,
  };
}

export function shouldCatchUp(brief: BriefResult | null, refresh: BriefRefresh | null, briefTime: string, now: Date): boolean {
  const windowAt = lastScheduledAt(briefTime, now).getTime();
  if (refresh?.windowAt === windowAt && refresh.failures > 0) {
    return refresh.retryAt !== undefined && refresh.retryAt <= now.getTime();
  }
  return isBriefStale(lastSuccessful(brief, refresh), briefTime, now);
}
