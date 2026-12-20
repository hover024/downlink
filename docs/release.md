# Downlink store release

## Build and review

Use Node 22.13+ or 24 LTS from a clean checkout. The build runs without model credentials, OAuth client files or the macOS helper.

```sh
npm ci
npm run typecheck
npm test
npm run zip:store
npm run zip:store:firefox
npm run check:store
```

| File | Use |
| --- | --- |
| `.output-store/downlink-<version>-chrome.zip` | Chrome Web Store package. For local testing, extract it and choose **Load unpacked**. |
| `.output-store/downlink-<version>-firefox.zip` | Firefox Add-ons (AMO) package. Before signing, temporarily load it through `about:debugging#/runtime/this-firefox`. |
| `.output-store/downlink-<version>-sources.zip` | AMO source archive. Extract it, run `npm ci`, then `WXT_PUBLIC_STORE_BUILD=true npm run build:firefox`. The output is `.output-store/firefox-mv2`. |
| `src/public/icons/128.png` | Store icon. |
| `docs/demo.png` | English screenshot using fictional content. |

The default `npm run build` and `npm run build:firefox` commands produce the full build in `.output`. The store flag removes Garmin, Strava imports, daily Wikimedia lookups and the Google native helper. Outlook remains available. The Outlook Payments due source starts disabled and is marked Experimental.

## Listing and reviewer notes

**Name** — Downlink — AI Morning Brief

**Single purpose** — Show a daily brief of the user's chosen sources in a browser tab.

**Description** — Start the day with your calendar, inbox, Teams messages, weather, and reminders in one brief. Try the offline demo without keys or accounts. Choose what stays on your device and what the optional model can use.

**Chrome Web Store and AMO** — A fresh install opens the brief with a setup prompt. The example in the README uses fictional data. The toolbar button opens the brief later. For a live check without accounts, use **Set up Downlink**, add **Reminders & countdowns**, and choose **Save and generate now** with model sharing off. Try a public HTTPS RSS feed to check host permissions. New Tab stays under browser control. Set an upcoming time in **Brief** and check that the scheduled tab opens.

**Accounts** — Microsoft 365 requires a work or school account and a Microsoft Entra app registration with the redirect URI shown by the extension. Test Outlook Calendar, Inbox and Teams with a consenting tenant using the final browser IDs. GitHub requires an OAuth client ID with Device Flow enabled. The demo works without either account.

**Privacy** — Publish the [privacy policy](privacy.md) before submission. In Chrome declare the data handled by the store build, including authentication information, personally identifiable information, communications, location and financial information where applicable. In Firefox check the optional consent categories. The maintainer receives no user content or credentials. [Chrome privacy disclosures](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy) · [Firefox data consent](https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/).

| Permission | Review justification |
| --- | --- |
| `storage` | Persist settings, local tokens and the latest brief in the browser. |
| `alarms` | Run daily refreshes and retry temporary failures. |
| `identity` | Open Microsoft sign-in and derive the extension OAuth redirect URI. |
| Optional `https://*/*` | Users can add private ICS calendars, RSS feeds and OpenAI-compatible servers on domains unavailable at build time. Downlink asks for individual hosts when a source or model is configured. |
| Optional `http://localhost/*` and `http://127.0.0.1/*` | Connect to Ollama or another local OpenAI-compatible endpoint. |

Submit the Chrome ZIP in the developer dashboard. Submit the Firefox ZIP and its matching source archive in the AMO hub. Use the existing Gecko ID `downlink@hover024`. Install signed builds in fresh Chrome and Zen profiles and verify the permission prompts and OAuth redirects. [Chrome package and upload](https://developer.chrome.com/docs/webstore/prepare) · [Firefox source submission](https://extensionworkshop.com/documentation/publish/source-code-submission/) · [Zen add-ons](https://docs.zen-browser.app/user-manual/extensions).

## GitHub notification access

For builds with GitHub Notifications, use the `notifications` OAuth scope and GET requests only. GitHub lists `notifications` as sufficient for `GET /notifications` and reserves `repo` for separate issue and commit endpoints. The inbox endpoint has no documented public-only filter. The legacy `notifications` grant can also change notification state, so the extension must enforce GET and leave every notification untouched. [Notifications REST API](https://docs.github.com/en/rest/activity/notifications#list-notifications-for-the-authenticated-user) · [OAuth scope reference](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps)

Before releasing that integration, sign in with a grant using only `notifications` and confirm that a private-repository review request appears. Organization policy can restrict OAuth app access to private resources. GitHub excludes fine-grained personal access tokens and GitHub App user and installation tokens from this endpoint. [OAuth app access restrictions](https://docs.github.com/en/organizations/managing-oauth-access-to-your-organizations-data/about-oauth-app-access-restrictions) · [Supported notification tokens](https://docs.github.com/en/rest/activity/notifications#fine-grained-access-tokens-for-list-notifications-for-the-authenticated-user)
