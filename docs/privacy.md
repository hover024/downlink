# Downlink privacy policy

Downlink displays a daily brief in your browser. The bundled demo uses fictional content and works offline. Downlink has no server, accounts of its own, ads, or analytics. Its maintainer does not receive your brief or credentials. Downlink uses data for the features you enable and does not sell it, use it for advertising or use it to train models.

## Data stored on your device

The extension stores its settings, latest brief and collected items, model key, Microsoft account details, Microsoft and GitHub tokens, Garmin credentials and fitness cards in the browser's extension storage. GitHub sign-in device codes are held in browser session storage while a sign-in is pending. The optional macOS Google helper stores its Desktop OAuth credentials and Google refresh token in your login Keychain. It supplies short-lived access tokens to the extension over native messaging.

## Data sent to services you choose

| Source or feature | Data | Destination | Sharing default |
| --- | --- | --- | --- |
| Calendar via ICS | Configured private feed URL, events and available event links | Calendar feed host. Event details reach the chosen model if sharing is enabled. | Send to the model |
| Weather | Configured coordinates, time zone and weather forecast | Open-Meteo gets the coordinates and time zone. The chosen model can receive the forecast. | Send to the model |
| Microsoft Calendar, Inbox and Teams | Account identity, events, received mail fields and chat messages | Microsoft for delegated read-only access. The chosen model receives only event or message types and timing by default. | Send times only |
| Gmail Inbox and Google Calendar on macOS | Gmail message metadata and short snippets from the last seven days, today's primary calendar events | Google APIs through read-only user authorization. The native helper handles OAuth locally. | Send times only |
| Payments due | Search terms, matched messages, extracted sums and due dates; attachments are not downloaded | Gmail or Microsoft 365 for search and matched bodies. Full sharing can send the sender, subject, payment fields and short excerpts to the chosen model. Paid marks stay local for up to 120 days. | Send times only |
| GitHub Notifications | Device authorization and review or mention notifications | GitHub API | Keep local |
| RSS / Atom | Configured feed URLs, recent headlines and summaries | Public feed hosts without browser credentials. The chosen model can receive headlines and summaries. | Send to the model |
| Reminders | User-entered reminder text and schedules | Stored on the device. The chosen model can receive reminder text and timing when model sharing is on. | Send to the model |
| Garmin and Strava export | Garmin credentials, workouts, sleep and Body Battery, or imported workout summaries | Garmin receives the token exchange and data requests. Strava exports and fitness cards stay on the device. | Local fitness cards |
| Daily background | A public photo category, credited photo and recent photo history | Wikimedia Commons receives anonymous photo requests for public categories. The chosen model can suggest a generic theme in the existing brief response; otherwise Downlink picks randomly. | Off until enabled |
| AI model | Provider key if required, configured model, profile text, language, local time zone and permitted source fields | The chosen cloud API or local model endpoint | Off until enabled |

For each source, choose **Send to the model** to share its collected data, **Send times only** to share item types, timing and temporary reference IDs, or **Keep local** to exclude that source from the model call. You can turn off model sharing for all sources from Settings. For cloud models, select sources and a provider whose policies allow processing that information for your brief.

The model key and sharing approval are bound to the selected provider and API address. After changing either, enter the key for the new destination and turn on sharing there if you want AI summaries. Migration keeps the saved key. If the saved settings cannot confirm its destination, generation asks you to approve the address before it sends a request.

## Chrome Web Store Limited Use

Downlink uses information from Google APIs in accordance with the Chrome Web Store User Data Policy and its Limited Use requirements. The store package excludes the Google native-helper integration. The separately built macOS helper requests readonly Google access for your brief. Downlink does not sell Google data, use it for ads, or give the maintainer access to it. Source settings and an explicit model-sharing choice control whether content is sent to your selected endpoint. [Limited Use policy](https://developer.chrome.com/docs/webstore/program-policies/limited-use).

To host this policy on GitHub Pages, copy it into a Pages site as `privacy.md` with front matter and update any relative links. Publish the site from its Pages source and verify the resulting public URL without signing in. Use that URL in the store dashboards and link to it from the project home page. [Publishing source for GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).

## Change or remove access

Remove a source and save to clear its previously cached brief. Disconnect an account to remove its local authorization, and use the provider's account settings if you also want to revoke the OAuth grant. Use **Disconnect and clear** for Garmin and **Clear Strava data** for imported activities. You can remove the extension to clear its browser storage. Follow the [Google helper uninstall instructions](setup-gmail.md#uninstall) to remove its separate Keychain entries, installed files, and native messaging registrations.

For privacy questions, [open a Downlink issue](https://github.com/hover024/downlink/issues). Leave private URLs, email contents, tokens and credentials out of your report.
