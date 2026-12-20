import { modelBaseUrl } from '../core/host-permissions';
import { HttpError } from '../core/http-error';
import { OutputTruncatedError } from '../core/output-truncated-error';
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
  defaultModel: 'gpt-4.1-mini',
  keyOptional: true,

  async generate(req, config, fetchImpl) {
    const base = modelBaseUrl(config);
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (config.apiKey) headers.authorization = `Bearer ${config.apiKey}`;

    const res = await fetchImpl(`${base}/chat/completions`, {
      method: 'POST',
      redirect: 'error',
      signal: req.signal,
      headers,
      body: JSON.stringify({
        model: config.model || this.defaultModel,
        max_tokens: req.maxTokens,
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
      model: body.model ?? config.model,
      usage: {
        inputTokens: body.usage?.prompt_tokens ?? 0,
        outputTokens: body.usage?.completion_tokens ?? 0,
      },
    };
  },
};
