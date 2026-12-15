# Contributing

```bash
npm install
npm test          # vitest
npm run typecheck
npm run dev       # Chrome; npm run dev:firefox for Firefox/Zen
```

## Adding a source

A source turns some external data into `BriefItem`s. It knows nothing about the LLM, the UI or storage.

```ts
// src/sources/hacker-news.ts
import type { Source } from '../core/types';

interface Config {
  [key: string]: string | number | undefined;
  minScore: number;
}

export const hackerNewsSource: Source<Config> = {
  id: 'hacker-news',
  name: 'Hacker News',
  description: 'Top stories above a score threshold.',
  defaultPrivacy: 'full',
  defaultConfig: { minScore: 300 },
  settings: [{ key: 'minScore', label: 'Minimum score', type: 'number', min: 0 }],
  requiredOrigins: () => ['https://hacker-news.firebaseio.com/*'],

  async collect(config, ctx) {
    const res = await ctx.fetch('https://hacker-news.firebaseio.com/v0/topstories.json', { signal: ctx.signal });
    // …fetch items, filter by config.minScore…
    return [{ id: '123', sourceId: 'hacker-news', kind: 'article', title: '…', url: '…', meta: { score: 512 } }];
  },
};
```

Then register it in `src/sources/index.ts`.

Guidelines:

- **Use `ctx.fetch`, `ctx.now` and `ctx.signal`.** They make the source testable and let the pipeline time it out.
- **Return little, return clean.** The model reads every item; trim to what matters today and put numbers in `meta`.
- **Ids must be stable within a run** and unique within the source. The pipeline prefixes them with the instance id.
- **Pick a sensible `defaultPrivacy`.** Anything personal (mail, work calendar) should default to `redacted` or `local`.
- **Declare `requiredOrigins`** for any host not already in the manifest; the options page asks for permission on save.
- **Throw on failure** with a short human message. The brief still renders and shows your error under it.
- **Put parsing in a pure exported function** and test it with a fixture, like `eventsInRange` in `ics.ts`.

## Adding a provider

Implement `LLMProvider` in `src/providers/<name>.ts` and register it in `src/providers/index.ts`. `generate` receives the prompt and a JSON Schema and must return an object matching it; prefer the provider's native structured-output mechanism over parsing free text.

## Commits

Small, focused commits with imperative messages ("Add RSS source", "Fix DST in ICS expansion").
