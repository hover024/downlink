# Connect Google on macOS

Downlink connects one Google account per Mac. The native helper handles Google OAuth locally and keeps the Desktop app credential and refresh token in your login keychain. The extension uses short-lived access tokens to read today's messages in Gmail Inbox, including messages you've already read, and events from your primary Google Calendar. For mail it fetches metadata and an optional snippet. Select **Unread inbox messages received today** in Gmail Inbox settings to narrow the feed. Both Google sources default to **Send times only (redact titles)**.

## Set up the Google project

1. In your own Google Cloud project, enable the [Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com) and [Google Calendar API](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com).
2. Set up [Google Auth Platform](https://developers.google.com/workspace/guides/configure-oauth-consent). For a personal account, leave the app in **Testing** and add your Gmail address under **Audience → Test users**.
3. Configure `openid`, `https://www.googleapis.com/auth/userinfo.email`, `https://www.googleapis.com/auth/gmail.readonly`, and `https://www.googleapis.com/auth/calendar.readonly` under **Data Access**. The first two identify the Google account. Gmail read-only access is a restricted scope. [Gmail API scopes](https://developers.google.com/workspace/gmail/api/auth/scopes).
4. Create an OAuth client of type **Desktop app** and download its JSON from the creation dialog. Google only shows a new secret once. The helper uses PKCE and a temporary loopback redirect, so there is no redirect URI to enter. [Google Desktop app flow](https://developers.google.com/identity/protocols/oauth2/native-app).

## Install and connect

Install the Xcode Command Line Tools and Node.js 22 or later. Run the following from the Downlink checkout, with the path to your Google JSON file outside the repository.

```bash
bash native/gmail/install.sh '/path/to/google-desktop-client.json'
```

The installer registers the helper for Zen and Firefox. To register Chrome on the same Mac, pass the Downlink ID shown at `chrome://extensions` as a second argument. Keep the unpacked extension path or manifest key stable so Chrome keeps the same ID.

After import, store your Google JSON securely or remove your downloaded copy. In Downlink use **Settings → + Integration → Google → Sign in with Google**. Confirm read-only access in the browser, return to Downlink, and click **Save** to enable the two sources. **Disconnect** removes the local refresh token. You can revoke the grant in your [Google Account connections](https://myaccount.google.com/connections).

For an external Google app in **Testing**, Google expires the Gmail refresh token after seven days. Downlink marks the account **Needs reconnect** when Google rejects the expired grant. [Google OAuth token expiration](https://developers.google.com/identity/protocols/oauth2#expiration).
