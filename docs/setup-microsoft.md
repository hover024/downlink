# Connect Microsoft 365

Use one Microsoft Entra app registration for the work or school accounts you want to connect. Each tenant can apply its own consent and sign-in policies.

## 1. Copy your redirect URI

Open Downlink **Settings → + Integration → Microsoft 365** and click **Copy redirect URI** on the sign-in screen. If you already have an account, choose **Connect another account** to open that screen. Copy the URI from each browser build you use. Firefox and Zen use a URI under `extensions.allizom.org`. Chrome uses a URI under `chromiumapp.org`. Register the exact values, including the trailing slash.

The Firefox extension ID is pinned in the manifest. For an unpacked Chrome build, set the manifest's `key` to the **public** extension key. In WXT this can be set as `key` in the Chrome manifest returned by `wxt.config.ts`. If you already have a Chrome Web Store item, use the public key for that item. Reload the extension and copy the redirect URI again after setting the key. See [Chrome's manifest key guide](https://developer.chrome.com/docs/extensions/reference/manifest/key).

## 2. Register the app in Microsoft Entra

1. Open [Microsoft Entra admin center](https://entra.microsoft.com/) and go to **App registrations → New registration**.
2. Name the app and choose **Accounts in any organizational directory (Any Microsoft Entra ID tenant – Multitenant)**. The extension uses the `organizations` authority for the first sign-in.
3. Go to **Authentication → Add a platform → Single-page application**. Add each redirect URI from step 1 as a **SPA** redirect. Entra requires this platform for a browser-origin code exchange. A **Web** or **Mobile and desktop applications** redirect can produce `AADSTS9002326` when the request includes an Origin header.
4. Copy the **Application (client) ID** from **Overview**. Authorization code + PKCE requires no client secret and no implicit grant.

See [Microsoft's authorization code flow and SPA redirect requirements](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow#redirect-uris-for-single-page-apps-spas).

## 3. Add delegated permissions

Go to **API permissions → Add a permission → Microsoft Graph → Delegated permissions** and add `User.Read`, `Calendars.Read`, `Mail.Read`, and `Chat.Read`. Downlink also requests the OpenID Connect scopes `openid`, `profile`, and `offline_access` for account identity, sign-in hints, and token renewal. Keep the permissions delegated and read-only.

If you see **Need admin approval**, ask the administrator of the tenant you are signing into to review the application ID and grant consent for these scopes. Each tenant decides independently. After approval, open Downlink settings and reconnect that account. If the tenant blocks third-party application consent, you can still use the ICS source for a calendar whose owner can publish a feed.

## 4. Connect and test

1. Paste the client ID in the Microsoft sign-in screen and click **Sign in with Microsoft**. Allow the Microsoft login and Graph origins requested by the extension.
2. Select **Teams chats**, **Outlook Inbox**, or **Outlook Calendar** for that account and click **Add selected services**. Review the settings for each under **Sources**.
3. Use **Connect another account** to add another account in the same or a different tenant. Each entry displays its tenant ID. Use **Add services** next to an account to add a service later. Click **Save and generate now** when ready.
4. For a live smoke test, leave an inbox email and a Teams chat unread before generating. Confirm they remain unread in Outlook and Teams after collection.

Entra SPA refresh tokens have a 24-hour lifetime from their original issuance. Downlink tries the refresh token first. If it has expired or sign-in is required, Downlink tries silent sign-in using the existing browser session. If the tenant requires interaction or that session is unavailable, the brief and Settings show **Needs reconnect**. Reconnect from Settings. Scheduled collection never opens an interactive login window. [Microsoft token lifetime and renewal](https://learn.microsoft.com/en-us/entra/identity-platform/scenario-spa-acquire-token).

Disconnect removes the locally stored tokens. To revoke consent for the application, use your Microsoft account or tenant's own app management.

### Outlook Inbox

Outlook Inbox uses a seven-day lookback by default. Set **Messages** to **All inbox messages** to include read mail. The source also exposes the inbox's total unread count and lets you adjust the lookback and message limit.

### Teams unread status

Graph v1.0 documents `viewpoint.lastMessageReadDateTime` on [List chats](https://learn.microsoft.com/en-us/graph/api/chat-list?view=graph-rest-1.0). Downlink skips a chat when this timestamp is unavailable and reports an error if Graph shows messages but provides no read timestamps at all. It reads chat previews and at most five recent messages per selected unread chat. Teams channels are outside this integration.
