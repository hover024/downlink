import { ANTHROPIC_API_BASE, modelBaseUrl, OPENAI_API_BASE } from '../core/host-permissions';
import { HttpError } from '../core/http-error';
import type { ProviderConfig } from '../core/types';

export interface ModelOption {
  id: string;
  label: string;
}

export const OPENAI_MODELS = [
  { id: 'gpt-6-luna', label: 'GPT-6 Luna', effort: 'none' },
  { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', effort: 'none' },
  { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', effort: 'low' },
  { id: 'gpt-6.3-astra', label: 'GPT-6.3 Astra', effort: 'low' },
] as const;

const ANTHROPIC_MODELS: readonly ModelOption[] = [
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5' },
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5' },
];

export function recommendedModels(config: ProviderConfig): readonly ModelOption[] {
  try {
    const base = modelBaseUrl(config);
    if (config.id === 'openai-compatible' && base === OPENAI_API_BASE) return OPENAI_MODELS;
    if (config.id === 'anthropic' && base === ANTHROPIC_API_BASE) return ANTHROPIC_MODELS;
  } catch {
    // The address can be temporarily incomplete while the user is editing it.
  }
  return [];
}

export async function listCompatibleModels(config: ProviderConfig, fetchImpl: typeof fetch, signal?: AbortSignal): Promise<ModelOption[]> {
  const base = modelBaseUrl(config);
  const response = await fetchImpl(`${base}/models`, {
    method: 'GET',
    credentials: 'omit',
    redirect: 'error',
    headers: config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : undefined,
    signal,
  });
  if (!response.ok) throw new HttpError(response.status, 'Could not load models.');
  const result = await response.json() as { data?: { id?: unknown }[] } | null;
  if (!Array.isArray(result?.data)) throw new Error('Invalid model list.');
  const ids = new Set(result.data.flatMap((model) =>
    typeof model?.id === 'string' && model.id.length > 0 && model.id.length <= 180 ? [model.id] : [],
  ));
  // The OpenAI list also contains image, audio and embedding models.
  if (base === OPENAI_API_BASE) return OPENAI_MODELS.filter(({ id }) => ids.has(id));
  return [...ids].sort().map((id) => ({ id, label: id }));
}
