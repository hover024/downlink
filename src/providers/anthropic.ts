import { ANTHROPIC_API_BASE, modelBaseUrl } from '../core/host-permissions';
import { HttpError } from '../core/http-error';
import { OutputTruncatedError } from '../core/output-truncated-error';
import type { LLMProvider } from '../core/types';

const TOOL_NAME = 'write_brief';

interface AnthropicResponse {
  model?: string;
  content?: { type: string; name?: string; input?: unknown; text?: string }[];
  usage?: { input_tokens?: number; output_tokens?: number };
  stop_reason?: string;
}

function structuredOutputSchema(schema: Record<string, unknown>): Record<string, unknown> {
  // The Messages API rejects these constraints in structured output schemas.
  // The brief describes the limits in its fields and enforces them when parsed.
  return JSON.parse(JSON.stringify(schema, (key, value: unknown) =>
    (key === 'maxItems' || key === 'maxLength') && typeof value === 'number' ? undefined : value,
  )) as Record<string, unknown>;
}

/** Claude via Messages API. Custom Anthropic-compatible gateways can still use the tool format. */
export const anthropicProvider: LLMProvider = {
  id: 'anthropic',
  name: 'Anthropic (Claude API)',
  defaultModel: 'claude-sonnet-5-5',

  async generate(req, config, fetchImpl) {
    const base = modelBaseUrl(config);
    const structured = base === ANTHROPIC_API_BASE;
    const format = structured
      ? { output_config: { format: { type: 'json_schema', schema: structuredOutputSchema(req.schema) } } }
      : {
          tools: [{ name: TOOL_NAME, description: 'Return the finished morning brief.', input_schema: req.schema }],
          tool_choice: { type: 'tool', name: TOOL_NAME },
        };
    const res = await fetchImpl(`${base}/v1/messages`, {
      method: 'POST',
      redirect: 'error',
      signal: req.signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': config.apiKey,
        'anthropic-version': '2023-06-01',
        // Required for direct browser calls to Anthropic.
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: config.model || anthropicProvider.defaultModel,
        max_tokens: req.maxTokens,
        system: req.system,
        messages: [{ role: 'user', content: req.prompt }],
        ...format,
      }),
    });

    if (!res.ok) {
      let detail = res.statusText;
      try {
        const err = (await res.json()) as { error?: { message?: string } };
        detail = err.error?.message ?? detail;
      } catch {
        /* body was not JSON */
      }
      throw new HttpError(res.status, `Anthropic API ${res.status}: ${detail}`);
    }

    const body = (await res.json()) as AnthropicResponse;
    if (body.stop_reason === 'max_tokens') throw new OutputTruncatedError();
    const block = body.content?.find((c) => structured ? c.type === 'text' : c.type === 'tool_use' && c.name === TOOL_NAME);
    if (!block || (structured && (!block.text || ['refusal', 'model_context_window_exceeded'].includes(body.stop_reason ?? '')))) {
      throw new Error(`Model did not return a brief (stop_reason: ${body.stop_reason ?? 'unknown'})`);
    }

    return {
      data: structured ? JSON.parse(block.text!) as unknown : block.input,
      model: body.model ?? (config.model || anthropicProvider.defaultModel),
      usage: {
        inputTokens: body.usage?.input_tokens ?? 0,
        outputTokens: body.usage?.output_tokens ?? 0,
      },
    };
  },
};
