# Downlink

**An AI morning brief for your browser.** Downlink collects your calendar, inbox, weather and reminders and opens a prioritized brief at the time you choose. You choose which sources the model can see.

- **Local-first.** Downlink stores your settings and latest brief in the browser. Integrations and the optional model call go directly to the chosen services.
- **Bring your own key.** Use Claude, an OpenAI-compatible service, or a local Ollama endpoint.
- **Privacy per source.** Send a source as is, send only its times with titles redacted, or keep it fully local.
- **Pluggable.** A source is one file implementing one interface.
- **Cross-browser.** Firefox, Zen, Chrome, Edge, Brave: one codebase via [WXT](https://wxt.dev).

## Try it without keys

1. Install Node 22.13+ in the Node 22 line, or Node 24 LTS. Clone the repo and run `npm ci`.
2. **Chrome:** run `npm run build`. Open `chrome://extensions`, turn on **Developer mode**, and **Load unpacked** from `.output/chrome-mv3`.
3. **Zen or Firefox:** run `npm run build:firefox`. Open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select `.output/firefox-mv2/manifest.json`.
4. Click the Downlink toolbar icon and choose **Try demo**. The sample is bundled, starts without credentials, and leaves your source settings untouched.

The Firefox and Zen installation above lasts until the browser restarts. For an installation that stays available across restarts, use a Mozilla-signed add-on. [Firefox temporary installation](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/)

![Downlink’s offline demo in Dashboard layout with an example brief, hourly weather, and a sample Garmin card](docs/demo.png)

### Choose a layout

Use **Layout** in the brief toolbar to switch between **Cards**, the existing grid, **Journal**, a single column with section dividers, and **Dashboard**, which puts the brief on the left and fitness and review requests in a sidebar. The sidebar moves below the brief on narrow screens. All three layouts work with AI summaries and source lists. Downlink saves the choice locally and applies it to the demo too.

## How it works

```mermaid
flowchart LR
    A[alarms: daily at HH:MM<br/>or Refresh] --> B[collect<br/>all sources in parallel,<br/>per-source timeout]
    B --> C[normalize<br/>BriefItem]
    C --> D{privacy mode}
    D -- full --> E[prompt]
    D -- redacted --> E
    D -- local --> G[raw list in UI]
    E --> F[LLM: bounded output,<br/>structured output]
    F --> H[validated BriefDocument]
    H --> I[brief tab]
    G --> I
```

1. A background script runs at the time you choose, and catches up if the machine was asleep. **Open the brief at this time** opens a Downlink tab when the browser is running. Use the toolbar icon to open it any time.
2. Every enabled source returns normalized `BriefItem`s. A failing or slow source is reported, not fatal.
3. Items are filtered by each source's privacy mode. `redacted` keeps only kind and times, so the model can say "3 meetings, first at 9:30" without seeing titles.
4. When you allow model sharing, the model returns a **structured** document (headline, sections and prioritized bullets). Downlink uses Claude's JSON Schema output and validates the result before rendering.
5. The Downlink tab renders the brief and links back to source items. It can show raw items with model sharing turned off.

## Sources

| Source | What it gives | Notes |
| --- | --- | --- |
| Calendar (ICS link) | Today's events, recurrences and exceptions resolved | Outlook/Teams, Google, iCloud, Proton. Works where OAuth apps are blocked. |
| Microsoft 365 Calendar | Events and meeting links | [Connect a work or school account](docs/setup-microsoft.md). |
| Microsoft 365 Mail | Up to seven days of Inbox messages, short previews and total unread count | Unread only by default, with an all-messages option and adjustable lookback. |
| Microsoft Teams chats | Unread one-to-one and group chat messages | Uses Graph's read timestamp. |
| Gmail Inbox | Inbox messages from the last seven days, with an unread-only filter | macOS only, advanced: requires building a native helper (Xcode Command Line Tools). |
| Ждёт оплаты | Amounts and due dates from matching Gmail or Microsoft 365 mail | Searches 45 days by default. Uses read-only access and keeps paid marks on the device. |
| Google Calendar | Today's events from the primary calendar | macOS only, advanced: requires building a native helper (Xcode Command Line Tools). |
| GitHub Notifications | Unread review requests, mentions and team mentions | [Connect GitHub using Device Flow](docs/setup-github.md). |
| RSS / Atom feed | Recent headlines and short previews from public feeds | Add one source per feed using its final HTTPS URL. |
| Weather (Open-Meteo) | Illustrated daily forecast with temperature, rain and wind, plus a scrollable hourly forecast | Free, with optional cycling or astronomy notes. |
| Reminders & countdowns | `2027-03-01 Lease buyout` countdowns and `monthly 20-30 …` reminders | Fully local data. |

### Gmail and Google Calendar

Gmail and Google Calendar are macOS only, advanced: requires building a native helper (Xcode Command Line Tools). Both use the same Google account and helper. Google requires a secret for the Desktop OAuth client, so the helper stores that secret and the refresh token in your login Keychain. The extension receives short-lived access tokens. Follow the [Google setup guide](docs/setup-gmail.md) to install the helper and connect your account.

### Inbox follow-ups

The seven-day inbox window reserves part of each source’s message limit for mail older than 48 hours when available, so newer mail leaves room for earlier requests. Gmail includes read mail by default. In Outlook, choose **All inbox messages** to include read mail. The brief shows received dates and preserves the provider’s read status.

For AI summaries of requests and deadlines in your mail, choose **Send to the model** for the inbox source. **Send times only** shares dates and times, and **Keep local** shows the messages directly in the brief.

### Ждёт оплаты

Under **Settings → + Integration → Ждёт оплаты**, choose a connected personal Gmail or Microsoft 365 account. The default search covers 45 days and reads up to 30 matching messages. Customize the lookback, message count, overdue grace period, or keywords in the source settings.

Downlink reads amounts and dates from the message text. It can show attachment names from Gmail and the attachment flag from Outlook. It never requests attachment content or changes a mailbox. **Оплачено** hides the matching payment from this source in the brief, its linked bullets, and future requests to the model. A different amount or due date in the same thread can appear as a new payment. Use **Показать скрытые** to restore a position. Paid marks are kept locally for 120 days.

With **Send to the model** and model sharing enabled, the model receives the subject, sender, detected payment details and short excerpts around the amount and due date. Use **Keep local** for the source list without model sharing. The separate Gmail and Outlook Inbox sources follow their own settings.

Example for **About you**:

> Добавляй раздел «Ждёт оплаты». Для каждой позиции укажи отправителя, сумму и срок, если они есть. Сначала покажи просроченные платежи и ближайшие сроки. Привязывай пункты к исходным письмам.

### Fitness cards

The Downlink tab can also show fitness data under **Settings → Fitness**. These cards are stored in the browser and stay outside the AI brief.

The Garmin card uses today’s sleep and Body Battery alongside recent sleep and workouts to suggest a comfortable training focus. Under **Settings → Fitness → Training history**, choose 1–7 days (3 by default). Save, then choose **Update Garmin** to apply the window immediately. The card explains which readings informed the suggestion and waits for fresh readings before suggesting an activity.

| Card | What it shows | Setup |
| --- | --- | --- |
| Garmin Connect | Latest workout, sleep duration and Body Battery | Connect your own Garmin account with a Personal API key. Refreshes on the daily schedule or when you click **Update Garmin**. |
| Strava export | Latest five workouts by activity date, with distance and time where available | Import your `activities.csv` from Strava's account archive. Reimport to update. |

**Garmin.** Create a [Personal API key](https://developer.garmin.com/gc-developer-program/personal/personal-api/) in Garmin Connect Web. Enter it in Downlink along with your device model for attribution, then click **Connect Garmin** and allow the Garmin host. The extension sends the key to Garmin's token endpoint, caches the short-lived token locally and uses GET to read the selected metrics. The key stays out of normal settings and version control. Replace the key when it expires, and sync your device in Garmin Connect to make fresh metrics available. **Disconnect and clear** removes the local key, token and card.

**Strava.** Request your [Strava account archive](https://support.strava.com/en-us/articles/15401919-how-do-i-export-my-strava-data), unzip it and select `activities.csv` under **Fitness**. The importer accepts the English activity headers and files up to 12 MB. It keeps only the displayed activity summaries and counts. This is a local file import. [Strava's API policy](https://www.strava.com/legal/api_policy) restricts use of API data in AI applications.

To try the fitness UI without connecting an account, click **Try example data** in the Strava section and open the Downlink brief. The card labels these workouts as examples.

### Daily background

Turn on the daily background under **Settings → Brief** to download a licensed photograph from Wikimedia Commons each day. The connected model can choose a broad photo theme in the same response as the brief, based on the weather or topics it already sees. Wikimedia receives only public category names. When there is no model suggestion, Downlink chooses a place and photograph at random.

**Change photo** looks for a different photo in a different place. Downlink shows the place, credits the photographer, and links to the source file and license. The demo has its own bundled photograph so it also works offline.

## Run in development

```bash
npm ci
npm run dev            # Chrome
npm run dev:firefox    # Firefox or configured Zen
```

WXT opens a browser with the extension loaded. See the [contributor guide](CONTRIBUTING.md#develop-in-zen) for a persistent Zen development profile. For a live brief, add sources in **Settings → + Integration**. To use an AI model, choose a provider, enable model sharing and supply a key if the endpoint requires one. Then choose **Save and generate now**.

## Cost

Model cost depends on your provider, model and the size of your source data. The brief footer shows token usage when the provider reports it.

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
    brief/          the brief and its layouts
    options/        settings, rendered from each source's field schema
tests/           vitest, no browser needed
```

`src/core` never touches `browser.*`, so the whole pipeline is unit-tested in Node with fake sources, a fake provider and a fixed clock.

## Adding a source

Implement `SourceIntegration` in `src/sources/<name>.ts`. Declare its settings and permissions in that module, register it in `src/sources/index.ts` and add a fixture test. See [CONTRIBUTING.md](CONTRIBUTING.md#adding-a-source).

## Roadmap

- [x] Microsoft 365 via Graph: calendar, weekly inbox and Teams chats, several accounts and tenants
- [x] Gmail Inbox and Google Calendar on macOS via a local OAuth helper
- [ ] Amazon Bedrock provider
- [x] RSS / Atom headlines from public feeds
- [ ] RSS keyword filters
- [ ] Market quotes and exchange rates
- [x] GitHub notifications for review requests and mentions
- [ ] Sidebar panel (Firefox `sidebar_action`, Chrome side panel)
- [ ] Signed store releases. See the [release checklist](docs/release.md).

## Privacy

Downlink has no backend or analytics. The [privacy policy](docs/privacy.md) describes the data each integration uses, what reaches the model and how to clear saved data.

### Read-only by design

1. Microsoft OAuth requests delegated read permissions for Graph. OAuth tokens live under a separate local storage key and stay out of settings.
2. The API fetch guard allows only GET and rejects redirects on protected API hosts. A separate client handles token exchanges with Entra.
3. Outlook mail requests select headers and short previews, without fetching full email bodies. Teams requests use read timestamps and fetch chat previews and a limited number of recent messages. Collection preserves unread status.

The Microsoft 365 sources default to `redacted` before sending anything to the model. See [Microsoft 365 setup](docs/setup-microsoft.md) for registration, tenant consent and reconnect troubleshooting.

## License

MIT
