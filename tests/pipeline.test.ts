import { describe, expect, it, vi } from 'vitest';
import { runPipeline } from '../src/core/pipeline';
import { defaultSettings, type Settings } from '../src/core/settings';
import type { LLMProvider, Source } from '../src/core/types';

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

function settingsWith(overrides: Partial<Settings>): Settings {
  return { ...defaultSettings(), provider: { id: 'fake', apiKey: 'k', model: 'm' }, ...overrides };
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
    expect(res.llmError).toMatch(/API key/);
  });

  it('reports a malformed model answer instead of crashing', async () => {
    const res = await runPipeline(
      settingsWith({ sources: [{ instanceId: 'w', sourceId: 'cal', label: 'Work', enabled: true, privacy: 'full', config: {} }] }),
      { sources: { cal: calendar }, providers: { fake: fakeProvider({ nope: true }) }, fetch, now },
    );
    expect(res.document).toBeNull();
    expect(res.llmError).toMatch(/headline/);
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
