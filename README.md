# Downlink

A browser extension that turns your calendar, inbox, weather, and reminders into a daily brief.

[![CI](https://github.com/hover024/downlink/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/hover024/downlink/actions/workflows/ci.yml)

![Downlink’s English demo showing the daily brief with fictional data](docs/demo.png)

## Two-minute quick start

1. Use Node 22.13+ or 24 LTS. Clone the repository and run `npm ci`.
2. **Chrome** — Run `npm run build` and load `.output/chrome-mv3` through **Developer mode → Load unpacked** at `chrome://extensions`.
3. **Zen or Firefox** — Run `npm run build:firefox`. At `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and select `.output/firefox-mv2/manifest.json`.
4. The brief opens with a setup prompt on first install. Choose **Set up Downlink** and add an ICS calendar, weather, or reminders from **+ Integration**.
5. For AI summaries, choose Claude, an OpenAI-compatible provider, or local Ollama. Select a model from the list and enter a key if the endpoint requires one. **Test model** checks the selected model using a fictional reminder. Then enable model sharing and select **Save and generate now**.

The toolbar button reopens the brief. **Layout** switches among Cards, Journal and Dashboard. You can schedule the brief to open automatically. If it misses the scheduled run, Downlink catches up when the browser starts, gains focus, or you open the brief. The browser keeps its usual New Tab page. Temporary Firefox and Zen installs expire on restart. [Persistent Zen development profile](CONTRIBUTING.md#develop-in-zen) · [Store release procedure](docs/release.md)

## Sources

| Source | What it shows | Setup |
| --- | --- | --- |
| Calendar via ICS | Today’s events, including recurrences | Private feed URL |
| Microsoft 365 | Outlook Calendar, up to seven days of inbox mail, and unread Teams chats | [Connect a work or school account](docs/setup-microsoft.md) |
| Gmail Inbox and Google Calendar | Seven days of inbox mail and today’s primary calendar events | macOS only, outside store builds. [Set up the helper](docs/setup-gmail.md) |
| Payments due | Amounts and due dates from matching mail | Experimental and initially disabled in store builds. [See supported mail providers and paid marks](docs/brief-features.md#payments-due) |
| GitHub Notifications | Review requests and mentions | [Connect with Device Flow](docs/setup-github.md) |
| RSS / Atom | Recent headlines and summaries | Public HTTPS feed |
| Weather | Illustrated daily and hourly forecast | Open-Meteo and configured location |
| Reminders and countdowns | Local date-based reminders | No account required |
| Garmin and Strava | Training guidance or imported activities | Outside store builds. [Set up fitness cards](docs/brief-features.md#fitness-cards) |
| Daily photo | A credited Wikimedia photo, with an optional theme from the brief | Outside store builds. [Photo settings](docs/brief-features.md#daily-background) |

## Highlights for engineers

- [Structured LLM output](src/core/prompt.ts) uses JSON Schema with runtime validation and bounded retry on truncation.
- [Privacy modes](src/core/privacy.ts) keep sources local, replace sensitive details with redacted aliases, or share selected source details.
- A [GET-only guard](src/lib/read-only-fetch.ts) protects the provider data APIs, with a specific exception for Garmin token exchange in the full build.
- The [source integration contract](src/sources/integration.ts) defines configuration, permissions, collection and optional presentation hooks.
- The [pipeline](src/core/pipeline.ts) runs independently of browser APIs and is [tested in Node](tests/pipeline.test.ts).
- Microsoft uses [PKCE](src/lib/oauth/microsoft.ts) and GitHub uses [Device Flow](src/lib/oauth/github-device.ts).
- [Prompt and output handling](src/core/prompt.ts) treats collected text as untrusted. Source links are rendered from referenced items and show their destination hosts.

## Security model

Downlink makes read-only calls to provider data APIs. It has no application backend or analytics. Configuration and the latest brief are stored in the browser. The optional model receives source content only after model sharing is enabled and each source’s privacy setting allows it. [Privacy policy](docs/privacy.md) · [Report a vulnerability](SECURITY.md)

## Contribute

Run `npm run dev` for Chrome or `npm run dev:firefox` for Firefox and Zen. See the [contributor guide](CONTRIBUTING.md) to add a source or provider, and the [changelog](CHANGELOG.md) for recent releases.

MIT license.
