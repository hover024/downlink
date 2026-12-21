import { describe, expect, it, vi } from 'vitest';
import { describeGeneration } from '../src/lib/brief-feedback';
import { modelDestination } from '../src/core/host-permissions';
import { runPipeline } from '../src/core/pipeline';
import { defaultSettings, normalizeSettings, type Settings } from '../src/core/settings';
import type { LLMProvider, Source, SourceInstance } from '../src/core/types';
import { anthropicProvider } from '../src/providers/anthropic';
import { providers } from '../src/providers';

const now = new Date('2026-12-15T06:30:00Z');

const calendar: Source = {
  id: 'cal',
  name: 'Calendar',
  description: '',
  settings: [],
  defaultConfig: {},
  defaultPrivacy: 'full',
  collect: async () => [
    { id: 'a', sourceId: 'cal', kind: 'event', title: 'Sprint review', start: '2026-12-15T09:30:00.000Z', url: 'https://x/a' },
    { id: 'b', sourceId: 'cal', kind: 'event', title: 'Interview: Node.js', start: '2026-12-15T13:00:00.000Z' },
  ],
};

const broken: Source = { ...calendar, id: 'broken', collect: async () => Promise.reject(new Error('boom')) };
const calendarInstance: SourceInstance = { instanceId: 'w', sourceId: 'cal', label: 'Work', enabled: true, privacy: 'full', config: {} };

function settingsWith(overrides: Partial<Settings>): Settings {
  const provider = overrides.provider ?? { id: 'fake', apiKey: 'k', model: 'm' };
  return { ...defaultSettings(), modelConsent: true, provider, modelBinding: modelDestination(provider), ...overrides };
}

function fakeProvider(answer: unknown): LLMProvider & { generate: ReturnType<typeof vi.fn> } {
  return {
    id: 'fake',
    name: 'Fake',
    defaultModel: 'm',
    generate: vi.fn(async () => ({ data: answer, model: 'fake-1', usage: { inputTokens: 10, outputTokens: 5 } })),
  };
}

const goodAnswer = {
  headline: 'Two meetings, the interview at 14:00 matters most.',
  sections: [{ title: 'Calendar', bullets: [{ text: 'Interview at 14:00', priority: 'high', itemIds: ['w:b'] }] }],
};

const truncatedResponse = () => Response.json({ stop_reason: 'max_tokens', content: [{ type: 'text', text: '{' }] });
const completeResponse = () => Response.json({
  stop_reason: 'end_turn',
  content: [{ type: 'text', text: JSON.stringify(goodAnswer) }],
});
const anthropicSettings = () => {
  const provider = { ...defaultSettings().provider, apiKey: 'fixture-key' };
  return settingsWith({ sources: [calendarInstance], provider, modelBinding: modelDestination(provider) });
};
const requestLimits = (calls: [RequestInfo | URL, RequestInit?][]) =>
  calls.map(([, request]) => JSON.parse(request?.body as string).max_tokens as number);

describe('runPipeline', () => {
  it('collects, namespaces ids and returns a validated document', async () => {
    const provider = fakeProvider(goodAnswer);
    const res = await runPipeline(
      settingsWith({ sources: [{ instanceId: 'w', sourceId: 'cal', label: 'Work', enabled: true, privacy: 'full', config: {} }] }),
      { sources: { cal: calendar }, providers: { fake: provider }, fetch, now, timeZone: 'Europe/Warsaw' },
    );
    expect(res.items.map((i) => i.id)).toEqual(['w:a', 'w:b']);
    expect(res.document?.sections[0]?.bullets[0]?.priority).toBe('high');
    expect(res.usage).toEqual({ inputTokens: 10, outputTokens: 5 });
    expect(res.errors).toEqual([]);
  });

  it('generates a valid brief through OpenAI and retries with the larger completion limit', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({ choices: [{ finish_reason: 'length', message: { content: '{' } }] }))
      .mockResolvedValueOnce(Response.json({
        model: 'gpt-6-luna',
        choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(goodAnswer) } }],
        usage: { prompt_tokens: 115, completion_tokens: 60 },
      }));
    const provider = { id: 'openai-compatible', model: 'gpt-6-luna', apiKey: 'fixture-key' };
    const settings = settingsWith({ provider, sources: [calendarInstance], briefMaxTokens: 2000 });

    const result = await runPipeline(settings, { sources: { cal: calendar }, providers, fetch, now });
    expect(result).toMatchObject({
      document: goodAnswer, model: 'gpt-6-luna', llmRetried: true, modelRequest: 'responded',
      usage: { inputTokens: 115, outputTokens: 60 },
    });
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      'https://api.openai.com/v1/chat/completions', 'https://api.openai.com/v1/chat/completions',
    ]);
    const requests = fetch.mock.calls.map(([, request]) => JSON.parse(request?.body as string));
    expect(requests.map(({ max_completion_tokens }) => max_completion_tokens)).toEqual([2000, 4000]);
    expect(requests[0]).toMatchObject({
      model: 'gpt-6-luna', reasoning_effort: 'none', store: false, response_format: { type: 'json_schema' },
    });
    expect(requests[0]).not.toHaveProperty('max_tokens');
    expect(fetch.mock.calls[0]?.[1]?.headers).toHaveProperty('authorization', 'Bearer fixture-key');
  });

  it('requires an OpenAI API key for the official endpoint before sending the brief', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    const provider = { id: 'openai-compatible', model: 'gpt-6-luna', apiKey: '' };
    const settings = settingsWith({ provider, sources: [calendarInstance] });
    const result = await runPipeline(settings, { sources: { cal: calendar }, providers, fetch, now });

    expect(result).toMatchObject({ llmError: 'no_api_key', modelRequest: 'skipped' });
    expect(result.items).toHaveLength(2);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('gets the photo theme from the same privacy-filtered Claude response', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(Response.json({
      stop_reason: 'end_turn',
      content: [{ type: 'text', text: JSON.stringify({ ...goodAnswer, photoTheme: 'city' }) }],
    }));
    const res = await runPipeline({
      ...anthropicSettings(),
      dailyBackground: true,
      sources: [calendarInstance, { ...calendarInstance, instanceId: 'secret', label: 'Never share this calendar', privacy: 'local' }],
    }, { sources: { cal: calendar }, providers: { anthropic: anthropicProvider }, fetch, now });
    expect(fetch).toHaveBeenCalledTimes(1);
    const request = JSON.parse(fetch.mock.calls[0]?.[1]?.body as string);
    expect(request.system).toContain('photoTheme');
    expect(request.output_config.format.schema.properties.photoTheme.enum).toContain('city');
    expect(request.messages[0].content).not.toContain('Never share this calendar');
    expect(request.messages[0].content).not.toContain('secret:a');
    expect(res.photoTheme).toBe('city');
  });

  it.each([
    { enabled: true, suggestion: 'https://example.invalid/private', expected: undefined },
    { enabled: false, suggestion: 'city', expected: undefined },
  ])('ignores a theme when disabled or outside the public vocabulary', async ({ enabled, suggestion, expected }) => {
    const provider = fakeProvider({ ...goodAnswer, photoTheme: suggestion });
    const res = await runPipeline(settingsWith({ dailyBackground: enabled, sources: [calendarInstance] }),
      { sources: { cal: calendar }, providers: { fake: provider }, fetch, now });
    expect(res.photoTheme).toBe(expected);
    expect(res.document?.headline).toBe(goodAnswer.headline);
    expect('photoTheme' in provider.generate.mock.calls[0]![0].schema.properties).toBe(enabled);
  });

  it('keeps going when one source fails', async () => {
    const res = await runPipeline(
      settingsWith({
        sources: [
          { instanceId: 'w', sourceId: 'cal', label: 'Work', enabled: true, privacy: 'full', config: {} },
          { instanceId: 'x', sourceId: 'broken', label: 'Broken', enabled: true, privacy: 'full', config: {} },
        ],
      }),
      { sources: { cal: calendar, broken }, providers: { fake: fakeProvider(goodAnswer) }, fetch, now },
    );
    expect(res.items).toHaveLength(2);
    expect(res.errors).toEqual([{ instanceId: 'x', label: 'Broken', message: 'boom' }]);
    expect(res.document).not.toBeNull();
  });

  it('retries a truncated Anthropic response once with double the limit', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockImplementationOnce(async () => truncatedResponse())
      .mockImplementationOnce(async () => completeResponse());
    const allowModel = vi.fn(async () => {});
    const result = await runPipeline(anthropicSettings(), {
      sources: { cal: calendar }, providers: { anthropic: anthropicProvider }, fetch, allowModel, now,
    });
    expect(requestLimits(fetch.mock.calls)).toEqual([8_000, 16_000]);
    expect(allowModel.mock.calls).toEqual([[['cal']], [['cal']]]);
    expect(result).toMatchObject({ document: goodAnswer, llmRetried: true });
    expect(result.llmError).toBeUndefined();
  });

  it('keeps raw items after a second truncation and caps the retry at 16000 tokens', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => truncatedResponse());
    const result = await runPipeline({ ...anthropicSettings(), briefMaxTokens: 10_000 }, {
      sources: { cal: calendar }, providers: { anthropic: anthropicProvider }, fetch, now,
    });
    expect(requestLimits(fetch.mock.calls)).toEqual([10_000, 16_000]);
    expect(result).toMatchObject({
      document: null, llmRetried: true,
      llmError: 'output_truncated',
      groups: [{ itemIds: ['w:a', 'w:b'] }],
    });
    expect(result.items.map(({ id }) => id)).toEqual(['w:a', 'w:b']);
  });

  it('passes the normalized custom limit to the provider', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => completeResponse());
    const result = await runPipeline(normalizeSettings({ ...anthropicSettings(), briefMaxTokens: 3_900 }), {
      sources: { cal: calendar }, providers: { anthropic: anthropicProvider }, fetch, now,
    });
    expect(requestLimits(fetch.mock.calls)).toEqual([3_900]);
    expect(result.document).toEqual(goodAnswer);
    expect(result.llmRetried).toBeUndefined();
  });

  it('rechecks permission before retrying and only marks a retry that was sent', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => truncatedResponse());
    const allowModel = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Model access changed.'));
    const result = await runPipeline(anthropicSettings(), {
      sources: { cal: calendar }, providers: { anthropic: anthropicProvider }, fetch, allowModel, now,
    });
    expect(requestLimits(fetch.mock.calls)).toEqual([8_000]);
    expect(result.llmRetried).toBeUndefined();
    expect(result.llmError).toBe('permission_denied');
  });

  it('redacts labels, IDs, titles and URLs while retaining local references for redacted items', async () => {
    const provider = fakeProvider({
      headline: 'Calendar',
      sections: [{ title: 'Calendar', bullets: [{ text: 'At 09:30', itemIds: ['redacted-1', 'p:b', 'unknown'] }] }],
    });
    const res = await runPipeline(
      settingsWith({
        sources: [
          { instanceId: 'w', sourceId: 'cal', label: 'Work', enabled: true, privacy: 'redacted', config: {} },
          { instanceId: 'p', sourceId: 'cal', label: 'Private', enabled: true, privacy: 'local', config: {} },
        ],
      }),
      { sources: { cal: calendar }, providers: { fake: provider }, fetch, now },
    );
    const prompt: string = provider.generate.mock.calls[0]![0].prompt;
    expect(prompt).not.toContain('Sprint review');
    expect(prompt).not.toContain('https://x/a');
    expect(prompt).not.toContain('w:a');
    expect(prompt).not.toContain('Work');
    expect(prompt).toContain('[event 1]');
    expect(prompt).toContain('start=2026-12-15T09:30:00.000Z');
    expect(prompt).not.toContain('## Private');
    expect(res.document?.sections[0]?.bullets[0]?.itemIds).toEqual(['w:a']);
    expect(res.groups[0]?.label).toBe('Work');
  });

  it('skips the model when no API key is set and still returns raw items', async () => {
    const provider = fakeProvider(goodAnswer);
    const res = await runPipeline(
      settingsWith({
        provider: { id: 'fake', apiKey: '', model: 'm' },
        sources: [{ instanceId: 'w', sourceId: 'cal', label: 'Work', enabled: true, privacy: 'full', config: {} }],
      }),
      { sources: { cal: calendar }, providers: { fake: provider }, fetch, now },
    );
    expect(provider.generate).not.toHaveBeenCalled();
    expect(res.document).toBeNull();
    expect(res.items).toHaveLength(2);
    expect(res.llmError).toBe('no_api_key');
  });

  it('shows raw items without a model error when sharing is off', async () => {
    const provider = fakeProvider(goodAnswer);
    const allowModel = vi.fn();
    const res = await runPipeline(settingsWith({ modelConsent: false, sources: [calendarInstance] }), {
      sources: { cal: calendar }, providers: { fake: provider }, fetch, now, allowModel,
    });
    expect(allowModel).not.toHaveBeenCalled();
    expect(provider.generate).not.toHaveBeenCalled();
    expect(res.items).toHaveLength(2);
    expect(res.llmError).toBeUndefined();
    expect(describeGeneration(res, { name: 'Claude', consent: false, request: res.modelRequest }).message)
      .toBe('No request sent to Claude. Model sharing is off.');
  });

  it('keeps successful empty and local groups without requesting a model', async () => {
    const empty: Source = { ...calendar, id: 'empty', collect: async () => [] };
    const provider = fakeProvider(goodAnswer);
    const res = await runPipeline(settingsWith({
      sources: [{ ...calendarInstance, privacy: 'local' }, { ...calendarInstance, instanceId: 'e', sourceId: 'empty' }],
    }), { sources: { cal: calendar, empty }, providers: { fake: provider }, fetch, now });
    expect(provider.generate).not.toHaveBeenCalled();
    expect(res.groups.map((group) => group.itemIds)).toEqual([['w:a', 'w:b'], []]);
    expect(res.errors).toEqual([]);
    expect(res.llmError).toBeUndefined();
    expect(describeGeneration(res, { name: 'Claude', consent: true, request: res.modelRequest }).message)
      .toBe('No request sent to Claude. Source privacy kept all collected items local.');
  });

  it('distinguishes a blocked request, a network failure and an HTTP response from Claude', async () => {
    const settings = settingsWith({
      sources: [calendarInstance],
      provider: { id: 'anthropic', apiKey: 'fixture-key', model: anthropicProvider.defaultModel },
    });
    const fetchImpl = vi.fn<typeof fetch>();
    const deps = { sources: { cal: calendar }, providers: { anthropic: anthropicProvider }, now, fetch: fetchImpl };
    const summarize = (result: Awaited<ReturnType<typeof runPipeline>>) =>
      describeGeneration(result, { name: 'Claude', consent: true, request: result.modelRequest });

    const blocked = await runPipeline(settings, {
      ...deps, allowModel: async () => { throw new Error('Review data permissions for Downlink in Settings.'); },
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(summarize(blocked)).toEqual({
      message: 'No request sent to Claude. Model sharing permissions or settings changed. Check Settings and try again.',
      warning: true,
    });

    fetchImpl.mockRejectedValueOnce(new TypeError('Network unavailable'));
    const unavailable = await runPipeline(settings, deps);
    expect(summarize(unavailable)).toEqual({
      message: 'Tried to reach Claude. No response received. The provider could not be reached. Check the API address and your connection.',
      warning: true,
    });

    fetchImpl.mockResolvedValueOnce(Response.json({ error: { message: 'Invalid key' } }, { status: 401 }));
    const rejected = await runPipeline(settings, deps);
    expect(summarize(rejected)).toEqual({
      message: 'Claude replied, but the AI summary could not be generated. The provider denied access. Check the API key and model permissions.',
      warning: true,
    });

    fetchImpl.mockResolvedValueOnce(Response.json({
      content: [{ type: 'text', text: JSON.stringify(goodAnswer) }],
    }));
    const completed = await runPipeline(settings, deps);
    expect(completed.modelRequest).toBe('responded');
    expect(summarize(completed).message).toBe('Claude generated the brief.');
  });

  it('aborts a timed-out model and keeps the collected items', async () => {
    const provider: LLMProvider = {
      ...fakeProvider(goodAnswer),
      generate: vi.fn<LLMProvider['generate']>(({ signal }) => new Promise<never>((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
      })),
    };
    const res = await runPipeline(settingsWith({ sources: [calendarInstance] }), {
      sources: { cal: calendar }, providers: { fake: provider }, fetch, now, modelTimeoutMs: 20,
    });
    expect(vi.mocked(provider.generate).mock.calls[0]?.[0].signal?.aborted).toBe(true);
    expect(res.document).toBeNull();
    expect(res.items).toHaveLength(2);
    expect(res.llmError).toBe('model_timeout');
  });

  it('reports a malformed model answer instead of crashing', async () => {
    const res = await runPipeline(
      settingsWith({ sources: [{ instanceId: 'w', sourceId: 'cal', label: 'Work', enabled: true, privacy: 'full', config: {} }] }),
      { sources: { cal: calendar }, providers: { fake: fakeProvider({ nope: true }) }, fetch, now },
    );
    expect(res.document).toBeNull();
    expect(res.llmError).toBe('invalid_model_response');
  });

  it('does not send an identical retry after the maximum output limit', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => truncatedResponse());
    const result = await runPipeline({ ...anthropicSettings(), briefMaxTokens: 16_000 }, {
      sources: { cal: calendar }, providers: { anthropic: anthropicProvider }, fetch, now,
    });
    expect(requestLimits(fetch.mock.calls)).toEqual([16_000]);
    expect(result.llmRetried).toBeUndefined();
    expect(result.llmError).toBe('output_truncated');
    expect(result.items).toHaveLength(2);
  });

  it('preserves the key but does not send anything to a destination that was not confirmed', async () => {
    const provider = fakeProvider(goodAnswer);
    const settings = normalizeSettings(settingsWith({
      sources: [calendarInstance], modelBinding: JSON.stringify(['fake', 'https://approved.example.test']),
      provider: { id: 'fake', model: 'm', apiKey: 'fixture-key', baseUrl: 'https://new.example.test' },
    }));
    expect(settings.provider.apiKey).toBe('fixture-key');
    const result = await runPipeline(settings, { sources: { cal: calendar }, providers: { fake: provider }, fetch, now });
    expect(provider.generate).not.toHaveBeenCalled();
    expect(result.llmError).toBe('destination_unconfirmed');
  });

  it('times out slow sources', async () => {
    const slow: Source = { ...calendar, id: 'slow', collect: () => new Promise(() => {}) };
    const res = await runPipeline(
      settingsWith({ sources: [{ instanceId: 's', sourceId: 'slow', label: 'Slow', enabled: true, privacy: 'full', config: {} }] }),
      { sources: { slow }, providers: { fake: fakeProvider(goodAnswer) }, fetch, now, sourceTimeoutMs: 20 },
    );
    expect(res.errors[0]?.message).toMatch(/timed out/);
  });
});
