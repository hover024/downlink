import { describe, expect, it, vi } from 'vitest';
import { parseBriefDocument } from '../src/core/prompt';
import { anthropicProvider } from '../src/providers/anthropic';
import { extractJson } from '../src/providers/openai-compatible';

const req = { system: 'sys', prompt: 'hi', schema: { type: 'object' }, maxTokens: 100 };
const config = { id: 'anthropic', apiKey: 'sk-test', model: 'claude-sonnet-5-5' };

describe('anthropic provider', () => {
  it('forces the brief tool and returns its input', async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({
        model: 'claude-sonnet-5-5',
        content: [{ type: 'tool_use', name: 'write_brief', input: { headline: 'ok', sections: [] } }],
        usage: { input_tokens: 1200, output_tokens: 300 },
      }),
    );
    const out = await anthropicProvider.generate(req, config, fetchMock as unknown as typeof fetch);
    expect(out.data).toEqual({ headline: 'ok', sections: [] });
    expect(out.usage).toEqual({ inputTokens: 1200, outputTokens: 300 });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    const body = JSON.parse(init.body as string);
    expect(body.tool_choice).toEqual({ type: 'tool', name: 'write_brief' });
    expect((init.headers as Record<string, string>)['x-api-key']).toBe('sk-test');
  });

  it('surfaces API errors with their message', async () => {
    const fetchMock = vi.fn(async () => Response.json({ error: { message: 'invalid x-api-key' } }, { status: 401 }));
    await expect(anthropicProvider.generate(req, config, fetchMock as unknown as typeof fetch)).rejects.toThrow(
      'Anthropic API 401: invalid x-api-key',
    );
  });
});

describe('parsing', () => {
  it('extracts JSON from a fenced block', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });

  it('normalizes priorities and drops empty sections', () => {
    const doc = parseBriefDocument({
      headline: 'h',
      sections: [
        { title: 'A', bullets: [{ text: 'x', priority: 'urgent' }] },
        { title: 'B', bullets: [] },
      ],
    });
    expect(doc.sections).toEqual([{ title: 'A', bullets: [{ text: 'x', priority: 'normal' }] }]);
  });
});
