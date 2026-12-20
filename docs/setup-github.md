# Connect GitHub Notifications

Downlink reads unread review requests, mentions and team mentions for one GitHub account per browser profile. It scans up to five pages of unread notifications, at most 250 entries, and displays up to 10 matches. GitHub's `notifications` scope also permits changing notification state. Downlink only makes GET requests to the notifications API. By default the resulting list stays local and is excluded from model prompts.

## Set up the OAuth App

Use the project’s public Client ID if your Downlink build already provides it. For a development build with a blank Client ID field, open **GitHub → Settings → Developer settings → OAuth Apps → New OAuth App**. Register an OAuth App with **Enable Device Flow** selected. GitHub's registration form asks for a callback URL. You can use the project homepage because Device Flow does not redirect back to Downlink. Copy the public **Client ID**. Downlink never needs the client secret or a personal access token. [GitHub OAuth App registration](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app)

To package a build that opens sign-in directly, set `WXT_PUBLIC_GITHUB_CLIENT_ID` to the project’s public Client ID before running the build or ZIP command. WXT embeds that value in the package. Record the same public build input in the reviewer instructions if you use it for an AMO submission. [WXT environment variables](https://wxt.dev/guide/essentials/config/environment-variables)

## Sign in

1. In Downlink use **Settings → + Integration → GitHub**. Paste the Client ID if the field is shown, then select **Sign in with GitHub** and allow access to GitHub.
2. Select **Open GitHub** and enter the displayed code while signed in to the intended account. Keep the Downlink dialog open or reopen it before the code expires.
3. Back in Downlink, choose **Add GitHub Notifications**, then **Save and generate now**.

Use **Check for reviews** in the Downlink brief to refresh unread review requests during the day. The card stays local and the check leaves the daily brief and model untouched.

To switch accounts or clear access on this device, use **Disconnect GitHub** in the integration dialog. To revoke consent at GitHub, remove the app under **Settings → Applications → Authorized OAuth Apps**. Some organizations restrict access by third-party OAuth Apps. A missing organization notification may require that organization to approve the app. [GitHub Device Flow and token renewal](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps#device-flow) · [Organization OAuth restrictions](https://docs.github.com/en/organizations/managing-oauth-access-to-your-organizations-data/about-oauth-app-access-restrictions)

If you removed Downlink's GitHub site or data permissions in the browser, open **+ Integration → GitHub** and select **Restore GitHub access**. Your existing GitHub connection stays available.
