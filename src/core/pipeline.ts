import { applyPrivacy } from './privacy';
import { BRIEF_SCHEMA, buildSystemPrompt, buildUserPrompt, parseBriefDocument } from './prompt';
import type { Settings } from './settings';
import type { BriefItem, BriefResult, LLMProvider, Source, SourceContext, SourceError } from './types';

export interface PipelineDeps {
  sources: Record<string, Source<any>>;
  providers: Record<string, LLMProvider>;
  fetch: typeof fetch;
  now?: Date;
  timeZone?: string;
  getAccessToken?: SourceContext['getAccessToken'];
  /** Per-source timeout, so one slow feed can't hold the whole brief. */
  sourceTimeoutMs?: number;
}

const DEFAULT_SOURCE_TIMEOUT = 15_000;

function withTimeout<T>(run: (signal: AbortSignal) => Promise<T>, ms: number, label: string): Promise<T> {
  const ctrl = new AbortController();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      ctrl.abort();
      reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`));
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
 * collect → normalize → apply privacy → one LLM call → validated document.
 * Never throws for a failing source or model: errors are returned in the result
 * so the new tab can still show whatever did work.
 */
export async function runPipeline(settings: Settings, deps: PipelineDeps): Promise<BriefResult> {
  const now = deps.now ?? new Date();
  const timeZone = deps.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const timeout = deps.sourceTimeoutMs ?? DEFAULT_SOURCE_TIMEOUT;
  const instances = settings.sources.filter((s) => s.enabled);

  const settled = await Promise.allSettled(
    instances.map((inst) => {
      const source = deps.sources[inst.sourceId];
      if (!source) return Promise.reject(new Error(`Unknown source "${inst.sourceId}"`));
      const config = { ...source.defaultConfig, ...inst.config };
      return withTimeout(
        (signal) =>
          source.collect(config, {
            now, timeZone, locale: settings.language, fetch: deps.fetch, signal,
            accounts: settings.accounts, getAccessToken: deps.getAccessToken,
          }),
        timeout,
        inst.label,
      );
    }),
  );

  const items: BriefItem[] = [];
  const groups: BriefResult['groups'] = [];
  const errors: SourceError[] = [];
  const llmGroups: { label: string; redacted: boolean; items: BriefItem[] }[] = [];

  settled.forEach((res, i) => {
    const inst = instances[i]!;
    if (res.status === 'rejected') {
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
    }));
    items.push(...own);
    groups.push({ instanceId: inst.instanceId, label: inst.label, privacy: inst.privacy, itemIds: own.map((x) => x.id) });

    const forLlm = applyPrivacy(own, inst.privacy);
    if (forLlm) llmGroups.push({ label: inst.label, redacted: inst.privacy === 'redacted', items: forLlm });
  });

  const result: BriefResult = { generatedAt: now.toISOString(), document: null, items, groups, errors };

  const provider = deps.providers[settings.provider.id];
  if (!provider) {
    result.llmError = `Unknown provider "${settings.provider.id}"`;
    return result;
  }
  if (!settings.provider.apiKey && !provider.keyOptional) {
    result.llmError = 'No API key configured: showing raw items.';
    return result;
  }
  if (llmGroups.length === 0) return result;

  try {
    const out = await provider.generate(
      {
        system: buildSystemPrompt(settings.language),
        prompt: buildUserPrompt({ now, timeZone, language: settings.language, persona: settings.persona, groups: llmGroups }),
        schema: BRIEF_SCHEMA as unknown as Record<string, unknown>,
        maxTokens: 2000,
      },
      settings.provider,
      deps.fetch,
    );
    result.document = parseBriefDocument(out.data);
    result.model = out.model;
    if (out.usage) result.usage = out.usage;
  } catch (e) {
    result.llmError = e instanceof Error ? e.message : String(e);
  }
  return result;
}
