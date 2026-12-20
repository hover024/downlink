import { describe, expect, it, vi } from 'vitest';
import { OutputTruncatedError } from '../src/core/output-truncated-error';
import { BRIEF_SCHEMA, parseBriefDocument } from '../src/core/prompt';
import { anthropicProvider } from '../src/providers/anthropic';
import { extractJson, openAICompatibleProvider } from '../src/providers/openai-compatible';

const req = { system: 'sys', prompt: 'hi', schema: { type: 'object', additionalProperties: false }, maxTokens: 100 };
const config = { id: 'anthropic', apiKey: 'fixture-key', model: 'claude-sonnet-5-5' };

describe('anthropic provider', () => {
  it('requests native structured output for Claude Sonnet 5.5', async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({
        model: 'claude-sonnet-5-5',
        content: [{ type: 'text', text: JSON.stringify({ headline: 'ok', sections: [] }) }],
        usage: { input_tokens: 1200, output_tokens: 300 },
      }),
    );
    const out = await anthropicProvider.generate(req, config, fetchMock as unknown as typeof fetch);
    expect(out.data).toEqual({ headline: 'ok', sections: [] });
    expect(out.usage).toEqual({ inputTokens: 1200, outputTokens: 300 });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    const body = JSON.parse(init.body as string);
    expect(body.output_config).toEqual({ format: { type: 'json_schema', schema: req.schema } });
    expect(body.tool_choice).toBeUndefined();
    expect((init.headers as Record<string, string>)['x-api-key']).toBe('fixture-key');
  });

  it('surfaces API errors with their message', async () => {
    const fetchMock = vi.fn(async () => Response.json({ error: { message: 'invalid x-api-key' } }, { status: 401 }));
    await expect(anthropicProvider.generate(req, config, fetchMock as unknown as typeof fetch)).rejects.toThrow(
      'Anthropic API 401: invalid x-api-key',
    );
  });

  it('keeps descriptions while removing unsupported size constraints from the native schema', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      Response.json({ content: [{ type: 'text', text: '{"headline":"OK","sections":[]}' }] }),
    );
    await anthropicProvider.generate({ ...req, schema: BRIEF_SCHEMA }, config, fetch);
    const schema = JSON.parse(fetch.mock.calls[0]?.[1]?.body as string).output_config.format.schema;
    expect(schema.properties.headline.description).toContain('300');
    expect(schema.properties.sections.description).toContain('6');
    expect(JSON.stringify(schema)).not.toMatch(/"max(Items|Length)":/);
    expect(BRIEF_SCHEMA.properties.headline.maxLength).toBe(300);
  });

  it('reports truncation for an Anthropic-compatible gateway even with a tool block', async () => {
    const fetch: typeof globalThis.fetch = async () => Response.json({
      stop_reason: 'max_tokens', content: [{ type: 'tool_use', name: 'write_brief', input: {} }],
    });
    await expect(anthropicProvider.generate(req, { ...config, baseUrl: 'https://models.example' }, fetch))
      .rejects.toBeInstanceOf(OutputTruncatedError);
  });
});

it.each(['{', null])('reports OpenAI-compatible length truncation before parsing %s', async (content) => {
  const fetch: typeof globalThis.fetch = async () => Response.json({ choices: [{ finish_reason: 'length', message: { content } }] });
  await expect(openAICompatibleProvider.generate(req, { id: 'openai-compatible', model: 'fixture', apiKey: '' }, fetch))
    .rejects.toBeInstanceOf(OutputTruncatedError);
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

  it('drops a bullet that contains only a URL', () => {
    const doc = parseBriefDocument({
      headline: 'Review example.com before lunch.',
      sections: [{
        title: 'Calendar',
        bullets: [
          { text: 'Meet at 13:15. See https://example.com/a and www.other.pl.' },
          { text: 'Use support@vendor.net and vendor.io today.' },
          { text: 'https://example.com/only' },
        ],
      }],
    });
    expect(JSON.stringify(doc)).not.toMatch(/https?:|example\.com|www\.|vendor\./i);
    expect(doc.headline).toBe('Review example before lunch.');
    expect(doc.sections[0]?.bullets).toHaveLength(2);
    expect(doc.sections[0]?.bullets[0]?.text).toContain('Meet at 13:15.');
  });

  it.each([
    ['Update Node.js, README.md, and index.ts.', 'Update Node.js, README.md, and index.ts.'],
    ['Files: App.tsx, App.jsx, config.json, style.css, index.html.', 'Files: App.tsx, App.jsx, config.json, style.css, index.html.'],
    ['Files: config.yml, test.yaml, build.py, main.rs, main.go, build.sh.', 'Files: config.yml, test.yaml, build.py, main.rs, main.go, build.sh.'],
    ['Files: check.sql, notes.txt, manual.pdf, export.csv.', 'Files: check.sql, notes.txt, manual.pdf, export.csv.'],
    ['Sprawdź Allegro.pl i e-mail@firma.pl.', 'Sprawdź Allegro i e-mail.'],
    ['Contact first.last+review@www.firma.pl, then visit FIrmA.DE.', 'Contact first.last+review, then visit FIrmA.'],
    ['E-mail first.pl@firma.pl.', 'E-mail first.pl.'],
    ['Review example.org, example.io, example.eu, and пример.рф.', 'Review example, example, example, and пример.'],
    ['Open portal.firma.co.uk:443/reset?step=1.', 'Open firma.'],
    ['reset at m365-verify.example/login', 'reset at m365-verify'],
    ['Open https://example.com/a for details.', 'Open for details.'],
    ['Open http://example.com/b for details.', 'Open for details.'],
    ['Open www.example.com/c for details.', 'Open for details.'],
  ])('preserves useful text when cleaning %s', (input, expected) => {
    const doc = parseBriefDocument({
      headline: input,
      sections: [{ title: 'Update', bullets: [{ text: input }] }],
    });
    expect(doc.headline).toBe(expected);
    expect(doc.sections[0]?.bullets[0]?.text).toBe(expected);
  });

  it('enforces the size limits on responses from providers that ignore the schema', () => {
    const bullet = { text: 'я'.repeat(250), priority: 'normal', itemIds: ['a', 'b', 'c', 'd'] };
    const doc = parseBriefDocument({
      headline: '🗓'.repeat(350),
      sections: Array.from({ length: 7 }, () => ({ title: 'Calendar', bullets: Array(7).fill(bullet) })),
    });
    expect(Array.from(doc.headline)).toHaveLength(300);
    expect(doc.sections).toHaveLength(6);
    expect(doc.sections[0]?.bullets).toHaveLength(6);
    expect(doc.sections[0]?.bullets[0]).toMatchObject({ text: 'я'.repeat(220), itemIds: ['a', 'b', 'c'] });
  });
});
