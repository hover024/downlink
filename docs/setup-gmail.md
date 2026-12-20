# Connect Google on macOS

## Requirements

- macOS with Firefox, Zen, or Chrome
- Xcode Command Line Tools to build the native helper (`xcode-select --install`)
- Node.js 22 or later for the install script

Downlink connects one Google account per Mac. The native helper handles Google OAuth locally and keeps the Desktop app credential and refresh token in your login keychain. The extension uses short-lived access tokens to read Gmail Inbox messages from the last seven days and today's events from your primary Google Calendar. It fetches message metadata and an optional snippet, including for already-read mail. Select **Unread inbox messages** in Gmail Inbox settings to narrow the feed. Both Google sources default to **Send times only (redact titles)**.

## Set up the Google project

1. In your own Google Cloud project, enable the [Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com) and [Google Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com).
2. Set up [Google Auth Platform](https://developers.google.com/workspace/guides/configure-oauth-consent). For a personal account, leave the app in **Testing** and add your Gmail address under **Audience → Test users**.
3. Configure `openid`, `https://www.googleapis.com/auth/userinfo.email`, `https://www.googleapis.com/auth/gmail.readonly`, and `https://www.googleapis.com/auth/calendar.readonly` under **Data Access**. The first two identify the Google account. Gmail read-only access is a restricted scope. [Gmail API scopes](https://developers.google.com/workspace/gmail/api/auth/scopes).
4. Create an OAuth client of type **Desktop app** and download its JSON from the creation dialog. Google only shows a new secret once. The helper uses PKCE and a temporary loopback redirect, so there is no redirect URI to enter. [Google Desktop app flow](https://developers.google.com/identity/protocols/oauth2/native-app).

## Install and connect

Run the following from the Downlink checkout, with the path to your Google JSON file outside the repository.

```bash
bash native/gmail/install.sh '/path/to/google-desktop-client.json'
```

The installer registers the helper for Zen and Firefox. To register Chrome on the same Mac, pass the Downlink ID shown at `chrome://extensions` as a second argument. Keep the unpacked extension path or manifest key stable so Chrome keeps the same ID.

After import, store your Google JSON securely or remove your downloaded copy. In Downlink use **Settings → + Integration → Google → Sign in with Google**. Confirm read-only access in the browser, return to Downlink, and click **Save** to enable the two sources. **Disconnect** removes the local refresh token. You can revoke the grant in your [Google Account connections](https://myaccount.google.com/connections).

For an external Google app in **Testing**, Google expires the Gmail refresh token after seven days. Downlink marks the account **Needs reconnect** when Google rejects the expired grant. [Google OAuth token expiration](https://developers.google.com/identity/protocols/oauth2#expiration).

## Local trust boundary

The Firefox and Zen native messaging registrations authorize the extension ID `downlink@hover024`. Any extension installed with that ID can ask the registered helper for a short-lived access token for the connected Google account. Use builds from a checkout you trust. Chrome uses the extension ID supplied to the installer.

The installer ad-hoc signs the local helper. Rebuilding it can change which executable macOS recognizes and trigger a Keychain access prompt. Grant access only for your expected Downlink helper. After a refresh, the helper checks the returned read-only scopes. If Google omits them, it retries once and then requests reconnection if the scopes are still unverified.

## Uninstall

Disconnect Google in Downlink first to clear the browser's saved account and source data. Quit any browsers using the helper, then run:

```bash
bash native/gmail/install.sh --uninstall
```

For manual removal, delete the following files if present:

- `~/Library/Application Support/Downlink/gmail-helper`, `gmail-helper.next`, and `gmail.lock` in the same directory
- Firefox: `~/Library/Application Support/Mozilla/NativeMessagingHosts/io.downlink.gmail.json`
- Zen: `~/Library/Application Support/zen/NativeMessagingHosts/io.downlink.gmail.json`
- Chrome: `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/io.downlink.gmail.json`

In Keychain Access, remove the `account` and `desktop-client` entries for the `io.downlink.gmail` service. Uninstall clears the local credentials. To revoke access at Google, remove the app from [Google Account connections](https://myaccount.google.com/connections).
