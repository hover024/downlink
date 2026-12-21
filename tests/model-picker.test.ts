import { describe, expect, it, vi } from 'vitest';
import { modelKeyRequired } from '../src/core/host-permissions';
import { checkModel } from '../src/providers/check-model';
import { listCompatibleModels, OPENAI_MODELS, recommendedModels } from '../src/providers/model-catalog';
import { openAICompatibleProvider } from '../src/providers/openai-compatible';

const direct = { id: 'openai-compatible', model: 'gpt-6-luna', apiKey: 'fixture-key' };
const local = { ...direct, model: 'fixture:local', apiKey: '', baseUrl: 'http://localhost:11434/v1' };

describe('model selection', () => {
  it('offers built-in choices without treating other endpoints as OpenAI', () => {
    expect(recommendedModels(direct)).toEqual(OPENAI_MODELS);
    expect(recommendedModels({ id: 'anthropic', model: '', apiKey: '' })[0]?.id).toBe('claude-sonnet-5-5');
    expect(recommendedModels(local)).toEqual([]);
    expect(recommendedModels({ ...direct, baseUrl: 'incomplete' })).toEqual([]);
    expect(modelKeyRequired(direct, true)).toBe(true);
    expect(modelKeyRequired(local, true)).toBe(false);
  });

  it('lists only supported OpenAI choices available to the supplied project', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({
      data: [{ id: 'gpt-6.1-terra' }, { id: 'text-embedding-3-small' }, { id: 'gpt-6.1-terra' }, { id: null }],
    }));
    expect(await listCompatibleModels(direct, fetch)).toEqual([OPENAI_MODELS[1]]);
    expect(fetch).toHaveBeenCalledExactlyOnceWith('https://api.openai.com/v1/models', {
      method: 'GET', credentials: 'omit', redirect: 'error', headers: { authorization: 'Bearer fixture-key' }, signal: undefined,
    });
  });

  it('lists and deduplicates models on an OpenAI-compatible local server without a key', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({
      data: [{ id: 'two:local' }, { id: 'one:local' }, { id: 'two:local' }, { id: 2 }],
    }));
    expect(await listCompatibleModels(local, fetch)).toEqual([
      { id: 'one:local', label: 'one:local' }, { id: 'two:local', label: 'two:local' },
    ]);
    expect(fetch).toHaveBeenCalledWith('http://localhost:11434/v1/models', expect.objectContaining({ method: 'GET', headers: undefined }));
  });

  it('sends only fixture text for the model check and keeps gateway parameters compatible', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({
      choices: [{ message: { content: JSON.stringify({
        headline: 'Water the plant.', sections: [{ title: 'Reminders', bullets: [{ text: 'Water the plant.' }] }],
      }) } }],
    }));
    expect(await checkModel(openAICompatibleProvider, local, fetch, new AbortController().signal)).toBe('fixture:local');
    expect(fetch.mock.calls[0]?.[0]).toBe('http://localhost:11434/v1/chat/completions');
    const body = JSON.parse(fetch.mock.calls[0]?.[1]?.body as string);
    expect(body).toMatchObject({
      model: 'fixture:local', max_tokens: 1024, messages: [
        { role: 'system' }, { role: 'user', content: expect.stringContaining('Water the plant') },
      ],
    });
    expect(body).not.toHaveProperty('store');
    expect(body).not.toHaveProperty('max_completion_tokens');
  });
});
