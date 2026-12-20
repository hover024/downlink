# Downlink privacy policy

Downlink displays a daily brief in your browser. The bundled demo uses fictional content and works offline. Downlink has no server, accounts of its own, ads, or analytics. Its maintainer does not receive your brief or credentials. Downlink uses data for the features you enable and does not sell it, use it for advertising or use it to train models.

## Data stored on your device

The extension stores its settings, latest brief and collected items, model key, Microsoft account details, Microsoft and GitHub tokens, Garmin credentials and fitness cards in the browser's extension storage. GitHub sign-in device codes are held in browser session storage while a sign-in is pending. The optional macOS Google helper stores its Desktop OAuth credentials and Google refresh token in your login Keychain. It supplies short-lived access tokens to the extension over native messaging.

## Data sent to services you choose

| Feature | Destination and data used |
| --- | --- |
| Calendar via ICS | Downlink requests the feed URL you enter, which may contain a private token. Keep that URL private. |
| Weather | Open-Meteo receives the configured latitude and longitude and the local time zone for the forecast. |
| Microsoft 365 | Microsoft handles sign-in and token exchange. Downlink uses delegated read-only access for account identity, Calendar, Inbox and Teams chats. |
| Google on macOS | The local helper handles read-only Google sign-in. Downlink uses Google APIs to read Inbox metadata and snippets from the last seven days and today's events from the primary calendar. |
| Ждёт оплаты | If you add this source, Gmail or Microsoft 365 receives your configured payment search terms. Downlink reads matching message bodies, extracts payment fields on the device, and does not request attachments. With full model sharing, the sender, subject, payment fields and short excerpts can be sent to the chosen model. Paid marks and their display information stay in extension storage for up to 120 days. |
| GitHub Notifications | GitHub handles device sign-in, token exchange and refresh. Downlink only reads unread notifications for review requests and mentions. This source is excluded from the model by default. |
| RSS / Atom | Downlink requests the public feed URL you configure and reads recent headlines and summaries. The requests omit cookies and other browser credentials. |
| Garmin Connect | Garmin receives your Personal API credential and authorized requests for workout, sleep and Body Battery data. The resulting fitness card is stored locally. |
| Daily background | If enabled, Wikimedia Commons receives anonymous photo requests for a generic topic or the picture of the day. The selected photograph, its credit and recent photo history are cached in the extension. |
| Reminders and Strava export | Reminders stay on the device unless you allow them to be sent to a model. Imported Strava summaries stay on the device. Fitness cards are excluded from model requests. |
| AI model | If you enable model sharing, your browser sends its request to the chosen API (Anthropic, an OpenAI-compatible endpoint or your local model). It contains your configured model, key if required, profile text, language, local time zone and the enabled source fields allowed below. The chosen provider's own terms and privacy policy apply. |

For each source, choose **Send to the model** to share its collected data, **Send times only** to share item types, timing and temporary reference IDs, or **Keep local** to exclude that source from the model call. You can turn off model sharing for all sources from Settings. For cloud models, select sources and a provider whose policies allow processing that information for your brief.

The model key and sharing approval are bound to the selected provider and API address. After changing either, enter the key for the new destination and turn on sharing there if you want AI summaries. Older settings saved before this binding also require re-entry and fresh approval.

## Change or remove access

Remove a source and save to clear its previously cached brief. Disconnect an account to remove its local authorization, and use the provider's account settings if you also want to revoke the OAuth grant. Use **Disconnect and clear** for Garmin and **Clear Strava data** for imported activities. You can remove the extension to clear its browser storage. Follow the [Google helper uninstall instructions](setup-gmail.md#uninstall) to remove its separate Keychain entries, installed files, and native messaging registrations.

For privacy questions, [open a Downlink issue](https://github.com/hover024/downlink/issues). Leave private URLs, email contents, tokens and credentials out of your report.
