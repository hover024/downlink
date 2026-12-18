# Downlink

**An AI morning brief for your new tab.** Downlink collects your calendar, weather, reminders and other sources each morning, sends them to an LLM of your choice in one call, and shows a short, prioritized summary every time you open a new tab.

- **Local-first.** Settings, data and the brief stay in your browser. There is no Downlink server.
- **Bring your own key.** Claude by default; any OpenAI-compatible endpoint (OpenAI, OpenRouter, a local Ollama) works too.
- **Privacy per source.** Send a source as is, send only its times with titles redacted, or keep it fully local.
- **Pluggable.** A source is one file implementing one interface.
- **Cross-browser.** Firefox, Zen, Chrome, Edge, Brave: one codebase via [WXT](https://wxt.dev).

> Status: early. Microsoft 365 uses a Microsoft Entra app you register yourself. Gmail and Google Calendar use a local macOS helper and your own Google Cloud OAuth client. Bedrock and more sources are on the [roadmap](#roadmap).

## How it works

```mermaid
flowchart LR
    A[alarms: daily at HH:MM<br/>or Refresh] --> B[collect<br/>all sources in parallel,<br/>per-source timeout]
    B --> C[normalize<br/>BriefItem]
    C --> D{privacy mode}
    D -- full --> E[prompt]
    D -- redacted --> E
    D -- local --> G[raw list in UI]
    E --> F[LLM: one call,<br/>structured output]
    F --> H[validated BriefDocument]
    H --> I[new tab]
    G --> I
```

1. A background script runs at the time you choose, and catches up if the machine was asleep.
2. Every enabled source returns normalized `BriefItem`s. A failing or slow source is reported, not fatal.
3. Items are filtered by each source's privacy mode. `redacted` keeps only kind and times, so the model can say "3 meetings, first at 9:30" without seeing titles.
4. One LLM call returns a **structured** document (headline, sections, prioritized bullets with links back to source items). With Claude this is enforced by forcing a tool call whose input schema is the brief schema; the answer is validated again before rendering.
5. The new tab renders the brief. Without an API key, it still shows the raw items.

## Sources

| Source | What it gives | Notes |
| --- | --- | --- |
| Calendar (ICS link) | Today's events, recurrences and exceptions resolved | Outlook/Teams, Google, iCloud, Proton. Works where OAuth apps are blocked. |
| Microsoft 365 Calendar | Events and meeting links | [Connect a work or school account](docs/setup-microsoft.md). |
| Microsoft 365 Mail | Unread Inbox messages, short previews and unread count | Supports accounts in several tenants. |
| Microsoft Teams chats | Unread one-to-one and group chat messages | Uses Graph's read timestamp. |
| Gmail Inbox | Inbox messages received today, with an unread-only filter | [Connect one Google account on macOS](docs/setup-gmail.md). |
| Google Calendar | Today's events from the primary calendar | Uses the same Google account as Gmail Inbox. |
| Weather (Open-Meteo) | Daily summary, plus a cycling (wind/rain) or astronomy (cloud cover tonight) focus | Free, no key. |
| Reminders & countdowns | `2027-03-01 Lease buyout` countdowns and `monthly 20-30 …` reminders | Fully local data. |

### Fitness cards

The new tab can also show fitness data under **Settings → Fitness**. These cards are stored in the browser and stay outside the AI brief.

| Card | What it shows | Setup |
| --- | --- | --- |
| Garmin Connect | Latest workout, sleep duration and Body Battery | Connect your own Garmin account with a Personal API key. Refreshes on the daily schedule or when you click **Update Garmin**. |
| Strava export | Latest five workouts by activity date, with distance and time where available | Import your `activities.csv` from Strava's account archive. Reimport to update. |

**Garmin.** Create a [Personal API key](https://developer.garmin.com/gc-developer-program/personal/personal-api/) in Garmin Connect Web. Enter it in Downlink along with your device model for attribution, then click **Connect Garmin** and allow the Garmin host. The extension sends the key to Garmin's token endpoint, caches the short-lived token locally and uses GET to read the selected metrics. The key stays out of normal settings and version control. Replace the key when it expires, and sync your device in Garmin Connect to make fresh metrics available. **Disconnect and clear** removes the local key, token and card.

**Strava.** Request your [Strava account archive](https://support.strava.com/en-us/articles/15401919-how-do-i-export-my-strava-data), unzip it and select `activities.csv` under **Fitness**. The importer accepts the English activity headers and files up to 12 MB. It keeps only the displayed activity summaries and counts. This is a local file import. [Strava's API policy](https://www.strava.com/legal/api_policy) restricts use of API data in AI applications.

To try the fitness UI without connecting an account, click **Try example data** in the Strava section and open a new tab. The card labels these workouts as examples.

## Install (development)

Requires Node 22+.

```bash
npm install
npm run dev:firefox   # or: npm run dev  (Chrome)
```

WXT opens a browser with the extension loaded. To load a build manually:

- **Firefox / Zen:** `npm run build:firefox`, then `about:debugging` → This Firefox → Load Temporary Add-on → `.output/firefox-mv2/manifest.json`.
- **Chrome / Edge:** `npm run build`, then `chrome://extensions` → Developer mode → Load unpacked → `.output/chrome-mv3`.

Open the settings page, add an API key and a source or two, then press **Save and generate now**.

## Cost

One brief is a few thousand input tokens and a few hundred output tokens. With Claude Sonnet that is a few cents a day at most; with Claude Haiku, a fraction of a cent. The footer of the new tab shows the token count of the last run.

## Project layout

```
src/
  core/          browser-agnostic: types, pipeline, prompt + schema, privacy, scheduling math
  sources/       one file per source + registry
  providers/     one file per LLM provider + registry
  lib/           thin wrappers over browser.storage and messaging
  fitness/       Garmin Personal API and local Strava import, separate from the AI pipeline
  entrypoints/
    background.ts   alarms, catch-up, message handling
    newtab/         the brief
    options/        settings, rendered from each source's field schema
tests/           vitest, no browser needed
```

`src/core` never touches `browser.*`, so the whole pipeline is unit-tested in Node with fake sources, a fake provider and a fixed clock.

## Adding a source

See [CONTRIBUTING.md](CONTRIBUTING.md#adding-a-source). In short: implement `Source` in `src/sources/<name>.ts`, declare its settings fields (the options page renders them), add one line to `src/sources/index.ts`, write a test.

## Roadmap

- [x] Microsoft 365 via Graph: calendar, unread mail and Teams chats, several accounts and tenants
- [x] Gmail Inbox and Google Calendar on macOS via a local OAuth helper
- [ ] Amazon Bedrock provider
- [ ] RSS / news with keyword filters
- [ ] Market quotes and exchange rates
- [ ] GitHub notifications and PRs awaiting review
- [ ] Sidebar panel (Firefox `sidebar_action`, Chrome side panel)
- [ ] Signed releases on addons.mozilla.org and the Chrome Web Store

## Privacy

Downlink has no backend and no analytics. Network requests go only to the sources you enable and to the model provider you configure, directly from your browser. Your API key is stored in `browser.storage.local` on your machine. Choose `redacted` or `local` for any source you don't want a model to read.

### Read-only by design

1. Microsoft OAuth requests delegated read permissions for Graph. OAuth tokens live under a separate local storage key and stay out of settings.
2. The API fetch guard allows only GET and rejects redirects on protected API hosts. A separate client handles token exchanges with Entra.
3. Outlook mail requests select headers and short previews, without fetching full email bodies. Teams requests use read timestamps and fetch chat previews and a limited number of recent messages. Collection preserves unread status.

The Microsoft 365 sources default to `redacted` before sending anything to the model. See [Microsoft 365 setup](docs/setup-microsoft.md) for registration, tenant consent and reconnect troubleshooting.

## License

MIT
