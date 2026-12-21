import { modelBaseUrl, OPENAI_API_BASE } from '../core/host-permissions';
import { HttpError } from '../core/http-error';
import { OutputTruncatedError } from '../core/output-truncated-error';
import { OPENAI_MODELS } from './model-catalog';
import type { LLMProvider } from '../core/types';

interface ChatResponse {
  model?: string;
  choices?: { finish_reason?: string | null; message?: { content?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

/** Strip a ```json fence if a model adds one despite being asked not to. */
export function extractJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return JSON.parse(fenced ? fenced[1]! : trimmed);
}

/**
 * Any server that speaks the OpenAI Chat Completions format: OpenAI itself,
 * OpenRouter, a local Ollama or LM Studio. The API key is optional for local servers.
 */
export const openAICompatibleProvider: LLMProvider = {
  id: 'openai-compatible',
  name: 'OpenAI-compatible (OpenAI, OpenRouter, Ollama…)',
  defaultModel: OPENAI_MODELS[0].id,
  keyOptional: true,

  async generate(req, config, fetchImpl) {
    const base = modelBaseUrl(config);
    const direct = base === OPENAI_API_BASE;
    const model = config.model || openAICompatibleProvider.defaultModel;
    const effort = OPENAI_MODELS.find(({ id }) => id === model)?.effort;
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (config.apiKey) headers.authorization = `Bearer ${config.apiKey}`;

    const res = await fetchImpl(`${base}/chat/completions`, {
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
      signal: req.signal,
      headers,
      body: JSON.stringify({
        model,
        ...(direct ? {
          max_completion_tokens: req.maxTokens,
          store: false,
          ...(effort ? { reasoning_effort: effort } : {}),
        } : { max_tokens: req.maxTokens }),
        messages: [
          { role: 'system', content: `${req.system}\nAnswer with a single JSON object only.` },
          { role: 'user', content: req.prompt },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: { name: 'brief', schema: req.schema, strict: false },
        },
      }),
    });

    if (!res.ok) throw new HttpError(res.status, `LLM API ${res.status}: ${await res.text().catch(() => res.statusText)}`);

    const body = (await res.json()) as ChatResponse;
    const choice = body.choices?.[0];
    if (choice?.finish_reason === 'length') throw new OutputTruncatedError();
    const content = choice?.message?.content;
    if (!content) throw new Error('Model returned an empty answer');

    return {
      data: extractJson(content),
      model: body.model ?? model,
      usage: {
        inputTokens: body.usage?.prompt_tokens ?? 0,
        outputTokens: body.usage?.completion_tokens ?? 0,
      },
    };
  },
};
