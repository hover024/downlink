import type { LLMProvider } from '../core/types';
import { anthropicProvider } from './anthropic';
import { openAICompatibleProvider } from './openai-compatible';

/** Register new providers here. Amazon Bedrock is next on the roadmap. */
export const providers: Record<string, LLMProvider> = {
  [anthropicProvider.id]: anthropicProvider,
  [openAICompatibleProvider.id]: openAICompatibleProvider,
};
