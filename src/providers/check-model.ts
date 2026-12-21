import { BRIEF_SCHEMA, parseBriefDocument } from '../core/prompt';
import type { LLMProvider, ProviderConfig } from '../core/types';

export async function checkModel(provider: LLMProvider, config: ProviderConfig, fetchImpl: typeof fetch, signal: AbortSignal) {
  const result = await provider.generate({
    system: 'Return a brief using the supplied JSON schema.',
    prompt: 'A sample reminder says: Water the plant. Write one headline and one bullet for this sample.',
    schema: BRIEF_SCHEMA,
    maxTokens: 1024,
    signal,
  }, config, fetchImpl);
  const brief = parseBriefDocument(result.data);
  if (!brief.headline || !brief.sections.length) throw new Error('The model did not return a usable brief.');
  return result.model;
}
