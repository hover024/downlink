# Contributing

See [AGENTS.md](AGENTS.md) for branch, pull request, and data access rules.

Use Node 22.13+ in the Node 22 line or Node 24 LTS. The bundled demo is available through **Try demo** on the new tab.

```bash
npm ci
npm test          # vitest
npm run typecheck
npm run dev       # Chrome; npm run dev:firefox for Firefox/Zen
```

## Develop in Zen

Create a dedicated directory for the profile, for example `mkdir -p "$HOME/.local/share/downlink-zen"`. Add this to your ignored `web-ext.config.ts` at the repository root. Adjust the binary path if Zen is installed elsewhere.

```ts
import { homedir } from 'node:os';
import { join } from 'node:path';
import { defineWebExtConfig } from 'wxt';

export default defineWebExtConfig({
  binaries: { firefox: '/Applications/Zen.app/Contents/MacOS/zen' },
  firefoxProfile: join(homedir(), '.local/share/downlink-zen'),
  keepProfileChanges: true,
  firefoxPref: { 'zen.urlbar.replace-newtab': false },
});
```

Run `npm run dev:firefox` to keep accounts and settings in that profile between sessions.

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

Then register it in `src/sources/index.ts`. Sources without an account field are listed directly under **+ Integration**.

For Microsoft or Google, declare an account field such as
`{ key: 'account', label: 'Account', type: 'account', provider: 'microsoft' }`.
The picker lists it under the provider and associates the selected account. Use
`ctx.getAccessToken` with that account ID, build on the provider's existing read-only
API helper and test the collector with a fixture. For a new provider, add the sign-in
and data-permission flow along with its first source.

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
