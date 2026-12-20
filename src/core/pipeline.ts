import { readPhotoTheme, type BackgroundTheme } from './background-theme';
import { OutputTruncatedError } from './output-truncated-error';
import { applyPrivacy } from './privacy';
import { BRIEF_SCHEMA, BRIEF_WITH_PHOTO_SCHEMA, buildSystemPrompt, buildUserPrompt, parseBriefDocument } from './prompt';
import { MAX_BRIEF_MAX_TOKENS, type Settings } from './settings';
import type { BriefItem, BriefResult, LLMProvider, Source, SourceConfig, SourceContext, SourceError } from './types';

export interface PipelineDeps {
  sources: Record<string, Source<any>>;
  providers: Record<string, LLMProvider>;
  fetch: typeof fetch;
  now?: Date;
  timeZone?: string;
  getAccessToken?: SourceContext['getAccessToken'];
  includeItem?: (item: BriefItem) => boolean;
  allowSource?: (sourceId: string, config: SourceConfig) => Promise<void>;
  /** Browser-specific consent check immediately before a model request. */
  allowModel?: (sourceIds: readonly string[]) => Promise<void>;
  /** Per-source timeout, so one slow feed can't hold the whole brief. */
  sourceTimeoutMs?: number;
  /** Max time to wait for each model request. */
  modelTimeoutMs?: number;
}

const DEFAULT_SOURCE_TIMEOUT = 15_000;
// Surface the local brief before Chrome's worker gives up on a stalled fetch.
const DEFAULT_MODEL_TIMEOUT = 25_000;
class DeadlineError extends Error {}

function withTimeout<T>(run: (signal: AbortSignal) => Promise<T>, ms: number, label: string): Promise<T> {
  const ctrl = new AbortController();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      ctrl.abort();
      reject(new DeadlineError(`${label} timed out after ${Math.round(ms / 1000)}s`));
    }, ms);
    run(ctrl.signal).then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/**
 * collect → normalize → apply privacy → generate → validate the document.
 * Never throws for a failing source or model: errors are returned in the result
 * so the new tab can still show whatever did work.
 */
export type ModelRequestState = 'skipped' | 'attempted' | 'responded';

interface PipelineResult extends BriefResult {
  photoTheme?: BackgroundTheme;
  transientFailure: boolean;
  modelRequest: ModelRequestState;
}

export async function runPipeline(settings: Settings, deps: PipelineDeps): Promise<PipelineResult> {
  const now = deps.now ?? new Date();
  const timeZone = deps.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const timeout = deps.sourceTimeoutMs ?? DEFAULT_SOURCE_TIMEOUT;
  const instances = settings.sources.filter((s) => s.enabled);
  const transient = new Set<string>();

  const settled = await Promise.allSettled(
    instances.map((inst) => {
      const source = deps.sources[inst.sourceId];
      if (!source) return Promise.reject(new Error(`Unknown source "${inst.sourceId}"`));
      const config = { ...source.defaultConfig, ...inst.config };
      return withTimeout(
        async (signal) => {
          await deps.allowSource?.(inst.sourceId, config);
          signal.throwIfAborted();
          const fetchForSource: typeof fetch = async (input, init) => {
            try {
              const response = await deps.fetch(input, init);
              if (response.status === 429 || response.status >= 500) transient.add(inst.instanceId);
              return response;
            } catch (error) {
              if (error instanceof TypeError) transient.add(inst.instanceId);
              throw error;
            }
          };
          return source.collect(config, {
            now, timeZone, locale: settings.language, fetch: fetchForSource, signal,
            accounts: settings.accounts, getAccessToken: deps.getAccessToken,
          });
        },
        timeout,
        inst.label,
      );
    }),
  );

  const items: BriefItem[] = [];
  const groups: BriefResult['groups'] = [];
  const errors: SourceError[] = [];
  const llmGroups: { sourceId: string; label: string; redacted: boolean; items: BriefItem[] }[] = [];
  const promptIds = new Map<string, string>();
  let redactedCount = 0;

  settled.forEach((res, i) => {
    const inst = instances[i]!;
    if (res.status === 'rejected') {
      if (res.reason instanceof DeadlineError) transient.add(inst.instanceId);
      errors.push({
        instanceId: inst.instanceId,
        label: inst.label,
        message: res.reason instanceof Error ? res.reason.message : String(res.reason),
      });
      return;
    }
    // Namespace ids per instance so two calendars can't collide.
    const own = res.value.map((item) => ({
      ...item,
      id: `${inst.instanceId}:${item.id}`,
      sourceId: inst.sourceId,
    })).filter((item) => deps.includeItem?.(item) ?? true);
    items.push(...own);
    groups.push({ instanceId: inst.instanceId, label: inst.label, privacy: inst.privacy, itemIds: own.map((x) => x.id) });

    const forLlm = applyPrivacy(own, inst.privacy);
    if (!forLlm?.length) return;
    const redacted = inst.privacy === 'redacted';
    const promptItems = forLlm.map((item) => {
      // Local IDs always contain a colon. These aliases cannot collide with them.
      const id = redacted ? `redacted-${++redactedCount}` : item.id;
      promptIds.set(id, item.id);
      return { ...item, id };
    });
    llmGroups.push({ sourceId: inst.sourceId, label: redacted ? 'Redacted source' : inst.label, redacted, items: promptItems });
  });

  const transientFailure = errors.length > 0 && groups.length === 0 && errors.every(({ instanceId }) => transient.has(instanceId));
  const result: PipelineResult = {
    generatedAt: now.toISOString(), document: null, items, groups, errors, transientFailure, modelRequest: 'skipped',
  };
  if (!settings.modelConsent || llmGroups.length === 0) return result;

  const provider = deps.providers[settings.provider.id];
  if (!provider) {
    result.llmError = `Unknown provider "${settings.provider.id}"`;
    return result;
  }
  if (!settings.provider.apiKey && !provider.keyOptional) {
    result.llmError = 'No API key configured: showing raw items.';
    return result;
  }
  try {
    const request = {
      system: buildSystemPrompt(settings.language, settings.dailyBackground),
      prompt: buildUserPrompt({ now, timeZone, language: settings.language, persona: settings.persona, groups: llmGroups }),
      schema: settings.dailyBackground ? BRIEF_WITH_PHOTO_SCHEMA : BRIEF_SCHEMA,
    };
    const fetchForModel: typeof fetch = async (input, init) => {
      result.modelRequest = 'attempted';
      const response = await deps.fetch(input, init);
      result.modelRequest = 'responded';
      return response;
    };
    const sourceIds = llmGroups.map(({ sourceId }) => sourceId);
    const generate = async (maxTokens: number, retry = false) => {
      await deps.allowModel?.(sourceIds);
      if (retry) result.llmRetried = true;
      return withTimeout(
        async (signal) => provider.generate({ ...request, maxTokens, signal }, settings.provider, fetchForModel),
        deps.modelTimeoutMs ?? DEFAULT_MODEL_TIMEOUT,
        'AI model',
      );
    };
    const out = await generate(settings.briefMaxTokens).catch((error: unknown) => {
      if (!(error instanceof OutputTruncatedError)) throw error;
      return generate(Math.min(settings.briefMaxTokens * 2, MAX_BRIEF_MAX_TOKENS), true);
    });
    result.document = parseBriefDocument(out.data);
    if (settings.dailyBackground && out.data && typeof out.data === 'object' && 'photoTheme' in out.data) {
      const photoTheme = readPhotoTheme(out.data.photoTheme);
      if (photoTheme) result.photoTheme = photoTheme;
    }
    for (const section of result.document.sections) {
      for (const bullet of section.bullets) {
        if (bullet.itemIds) bullet.itemIds = bullet.itemIds.flatMap((id) => promptIds.get(id) ?? []);
      }
    }
    result.model = out.model;
    if (out.usage) result.usage = out.usage;
  } catch (e) {
    result.llmError = e instanceof OutputTruncatedError
      ? 'Сводка не поместилась в лимит ответа. Увеличьте Max output tokens в настройках или отключите часть источников'
      : e instanceof Error ? e.message : String(e);
  }
  return result;
}
