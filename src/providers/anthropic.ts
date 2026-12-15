import type { LLMProvider } from '../core/types';

const TOOL_NAME = 'write_brief';

interface AnthropicResponse {
  model?: string;
  content?: { type: string; name?: string; input?: unknown; text?: string }[];
  usage?: { input_tokens?: number; output_tokens?: number };
  stop_reason?: string;
}

/**
 * Claude via the Messages API. Structured output is obtained by forcing a single
 * tool call whose `input_schema` is the brief schema: the model must answer with
 * an object of that shape instead of free text.
 */
export const anthropicProvider: LLMProvider = {
  id: 'anthropic',
  name: 'Anthropic (Claude API)',
  defaultModel: 'claude-sonnet-5-5',

  async generate(req, config, fetchImpl) {
    const base = (config.baseUrl || 'https://api.anthropic.com').replace(/\/+$/, '');
    const res = await fetchImpl(`${base}/v1/messages`, {
      method: 'POST',
      signal: req.signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': config.apiKey,
        'anthropic-version': '2023-06-01',
        // Required for calls straight from a browser context; the key never
        // leaves the user's machine except to Anthropic.
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: config.model || this.defaultModel,
        max_tokens: req.maxTokens,
        system: req.system,
        messages: [{ role: 'user', content: req.prompt }],
        tools: [
          {
            name: TOOL_NAME,
            description: 'Return the finished morning brief.',
            input_schema: req.schema,
          },
        ],
        tool_choice: { type: 'tool', name: TOOL_NAME },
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
      throw new Error(`Anthropic API ${res.status}: ${detail}`);
    }

    const body = (await res.json()) as AnthropicResponse;
    const call = body.content?.find((c) => c.type === 'tool_use' && c.name === TOOL_NAME);
    if (!call) throw new Error(`Model did not return a brief (stop_reason: ${body.stop_reason ?? 'unknown'})`);

    return {
      data: call.input,
      model: body.model ?? config.model,
      usage: {
        inputTokens: body.usage?.input_tokens ?? 0,
        outputTokens: body.usage?.output_tokens ?? 0,
      },
    };
  },
};
