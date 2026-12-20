# Brief features

## Inbox follow-ups

The seven-day inbox window reserves part of each source’s message limit for mail older than 48 hours when available, so newer mail leaves room for earlier requests. Gmail includes read mail by default. In Outlook, choose **All inbox messages** to include read mail. The brief shows received dates and preserves the provider’s read status.

For AI summaries of requests and deadlines in your mail, choose **Send to the model** for the inbox source. **Send times only** shares dates and times, and **Keep local** shows the messages directly in the brief.

## Payments due

Under **Settings → + Integration → Payments due**, choose a connected Gmail or Microsoft 365 account. The store build supports only Outlook here, labels the source Experimental, and leaves it disabled until you turn it on. The default search covers 45 days and reads up to 30 matching messages. Customize the lookback, message count, overdue grace period, or keywords in the source settings.

Downlink reads amounts and dates from the message text. It can show attachment names from Gmail and the attachment flag from Outlook. It never requests attachment content or changes a mailbox. **Paid** hides the matching payment from this source in the brief, its linked bullets, and future requests to the model. A different amount or due date in the same thread can appear as a new payment. Use **Show hidden** to restore a position. Paid marks are kept locally for 120 days.

With **Send to the model** and model sharing enabled, the model receives the subject, sender, detected payment details and short excerpts around the amount and due date. Use **Keep local** for the source list without model sharing. The separate Gmail and Outlook Inbox sources follow their own settings.

## Fitness cards

The Downlink tab can also show fitness data under **Settings → Fitness**. These cards are stored in the browser and stay outside the AI brief.

The Garmin card uses today’s sleep and Body Battery alongside recent sleep and workouts to suggest a comfortable training focus. Under **Settings → Fitness → Training history**, choose 1–7 days (3 by default). Save, then choose **Update Garmin** to apply the window immediately. The card explains which readings informed the suggestion and waits for fresh readings before suggesting an activity.

| Card | What it shows | Setup |
| --- | --- | --- |
| Garmin Connect | Latest workout, sleep duration and Body Battery | Connect your own Garmin account with a Personal API key. Refreshes on the daily schedule or when you click **Update Garmin**. |
| Strava export | Latest five workouts by activity date, with distance and time where available | Import your `activities.csv` from Strava's account archive. Reimport to update. |

**Garmin.** Create a [Personal API key](https://developer.garmin.com/gc-developer-program/personal/personal-api/) in Garmin Connect Web. Enter it in Downlink along with your device model for attribution, then click **Connect Garmin** and allow the Garmin host. The extension sends the key to Garmin's token endpoint, caches the short-lived token locally and uses GET to read the selected metrics. The key stays out of normal settings and version control. Replace the key when it expires, and sync your device in Garmin Connect to make fresh metrics available. **Disconnect and clear** removes the local key, token and card.

**Strava.** Request your [Strava account archive](https://support.strava.com/en-us/articles/15401919-how-do-i-export-my-strava-data), unzip it and select `activities.csv` under **Fitness**. The importer accepts the English activity headers and files up to 12 MB. It keeps only the displayed activity summaries and counts. This is a local file import. [Strava's API policy](https://www.strava.com/legal/api_policy) restricts use of API data in AI applications.

To try the fitness UI without connecting an account, click **Try example data** in the Strava section and open the Downlink brief. The card labels these workouts as examples.

## Daily background

Turn on the daily background under **Settings → Brief** to download a licensed photograph from Wikimedia Commons each day. The connected model can choose a broad photo theme in the same response as the brief, based on the weather or topics it already sees. Wikimedia receives only public category names. When there is no model suggestion, Downlink chooses a place and photograph at random.

**Change photo** looks for a different photo in a different place. Downlink shows the place, credits the photographer, and links to the source file and license. The demo has its own bundled photograph so it also works offline.
