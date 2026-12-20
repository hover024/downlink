# Downlink 0.2.0 store release

## Build and review

From the release commit on a clean checkout, use Node 22.13+ in the Node 22 line or Node 24 LTS. The extension build runs without model credentials, OAuth client files or the macOS helper. Build on a standard Node environment with access to the npm registry.

```sh
npm ci
npm run typecheck
npm test
npm run zip
npm run zip:firefox
```

| File | Use |
| --- | --- |
| `.output/downlink-0.2.0-chrome.zip` | Upload to Chrome Web Store. For local testing, extract it and select the directory containing `manifest.json` under **Load unpacked**. |
| `.output/downlink-0.2.0-firefox.zip` | Upload to Firefox Add-ons for signing. Zen uses the same signed package through Firefox Add-ons. Before signing, temporarily load the build using `about:debugging#/runtime/this-firefox`. |
| `.output/downlink-0.2.0-sources.zip` | Attach in the Firefox Add-ons source-code field. To reproduce the extension from this archive, extract it, run `npm ci` and then `npm run build:firefox`. The result is `.output/firefox-mv2`. |
| `src/public/icons/128.png` | Store icon. |
| `docs/demo.png` | 1280 × 800 store screenshot of the bundled demo with fictional data. |

Test the actual New Tab command and the toolbar action in a clean browser profile. Check the first run with **Try demo**, exit it, and verify a local reminder works with model sharing off. In Zen, follow the [legacy New Tab setting](https://docs.zen-browser.app/user-manual/urlbar#enable-legacy-new-tab-mechanism) if the default command opens the search bar.

[Chrome package and upload](https://developer.chrome.com/docs/webstore/prepare) · [Chrome listing images](https://developer.chrome.com/docs/webstore/images) · [Firefox source submission](https://extensionworkshop.com/documentation/publish/source-code-submission/) · [Zen add-ons](https://docs.zen-browser.app/user-manual/extensions)

## Listing draft

**Name** — Downlink — AI Morning Brief

**Single purpose** — Show a daily brief of the user's chosen sources on the browser's new tab.

**Description** — Start the day with your calendar, inbox, Teams messages, weather and reminders in one brief. Try the offline demo without keys or accounts. Choose what stays on your device and what the optional model can use. Microsoft 365 requires a work or school account and a Microsoft Entra app registration. Gmail and Google Calendar require the optional macOS helper and a Google Desktop OAuth client. Garmin Connect and Strava imports are optional fitness cards.

**Reviewer notes** — Install, open a new tab and click **Try demo**. This mode uses only fictional data. To check collection without accounts or keys, add **Reminders & countdowns** or an **RSS / Atom feed** with a final public HTTPS URL and generate with model sharing off. OAuth and fitness setup are documented in the README and the provider setup guides. The native helper's source and manual install script are included in the AMO source archive.

**Privacy** — Use `https://github.com/hover024/downlink/blob/main/docs/privacy.md` once that URL is public. Declare authentication information, identifying information, communications and location where applicable to the enabled services. In Chrome's dashboard describe the Garmin fitness data read for local display and any user content sent to a configured model. Firefox declares the optional data types transmitted outside the browser, and a fresh install and demo require no data transmission. The models are selected by users and the Downlink maintainer receives no personal data. [Chrome privacy disclosures](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy) · [Firefox data consent](https://extensionworkshop.com/documentation/develop/firefox-builtin-data-consent/).

| Permission | Review justification |
| --- | --- |
| `storage` | Persist settings, local tokens and the latest brief in the browser. |
| `alarms` | Run the scheduled daily refresh at the selected local time. |
| `identity` | Start Microsoft sign-in and derive this extension's OAuth redirect URI. |
| Optional HTTPS host access | Request only the particular origins the user configures or connects. ICS and OpenAI-compatible servers may be hosted on user-chosen domains. |
| Optional HTTP loopback | Support Ollama and other locally hosted OpenAI-compatible endpoints via `localhost` and `127.0.0.1`. |
| Optional `nativeMessaging` | Talk to the user-installed Google OAuth helper on macOS only when connecting Google. |
| New Tab override | Display the bundled brief UI and offline demo. The toolbar action provides another way to open the brief. |

## Submit and verify the signed builds

1. In Chrome Web Store's developer dashboard, create the item and upload its ZIP. Complete the privacy disclosures and add the listing assets. Record the assigned extension ID. Use the store's **public** key to reproduce that ID in an unpacked Chrome build when testing OAuth; keep private keys outside the repository. [Chrome extension ID guide](https://developer.chrome.com/docs/extensions/reference/manifest/key).
2. In Firefox Add-ons' developer hub, make a desktop listed submission with the Firefox ZIP, source ZIP, build instructions and reviewer notes. Keep the existing Gecko ID `downlink@hover024`. This build targets Firefox 140 and later for native data consent and current versions of desktop Zen. [Firefox Add-ons submission guide](https://extensionworkshop.com/documentation/publish/submitting-an-add-on/).
3. Install the store builds on fresh profiles. Test the Chrome ID and Gecko ID with the actual redirect URIs, and the optional data consent and permission prompts. Verify Microsoft against a work or school tenant and confirm read-only access to Calendar, Inbox and Teams. For Google, use the actual Chrome ID when registering the native host and test Zen separately. The offline demo works independently of these accounts.
4. A future shared sign-in still requires a production Entra registration with both browser redirects and tenant consent. A Google setup using a shared OAuth application must account for Google's restricted Gmail scope review and requires a separate distribution decision for the macOS helper. This release uses the documented setup for each account owner. [Microsoft browser OAuth redirects](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow#redirect-uris-for-single-page-apps-spas) · [Google restricted scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification).

## GitHub notification access

For builds with GitHub Notifications, use the `notifications` OAuth scope and GET requests only. GitHub lists `notifications` as sufficient for `GET /notifications` and reserves `repo` for separate issue and commit endpoints. The inbox endpoint has no documented public-only filter. The legacy `notifications` grant can also change notification state, so the extension must enforce GET and leave every notification untouched. [Notifications REST API](https://docs.github.com/en/rest/activity/notifications#list-notifications-for-the-authenticated-user) · [OAuth scope reference](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps)

Before releasing that integration, sign in with a grant using only `notifications` and confirm that a private-repository review request appears. Organization policy can restrict OAuth app access to private resources. GitHub excludes fine-grained personal access tokens and GitHub App user and installation tokens from this endpoint. [OAuth app access restrictions](https://docs.github.com/en/organizations/managing-oauth-access-to-your-organizations-data/about-oauth-app-access-restrictions) · [Supported notification tokens](https://docs.github.com/en/rest/activity/notifications#fine-grained-access-tokens-for-list-notifications-for-the-authenticated-user)
