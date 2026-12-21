# Connecting Google Calendar

You do this once. It takes about 10 minutes, and no password is shared with anyone: you create your own small Google "app" that only your Worker uses.

At the end you have three values: a **client ID**, a **client secret** and a **refresh token**.

[Türkçe](google-setup.tr.md)

## 1. Create a Google Cloud project

1. Open https://console.cloud.google.com and sign in with the Google account whose calendar you want to use.
2. Click the project picker at the top → **New project**. Any name works, for example `booking-page`. Click **Create** and select the new project.
3. Open **APIs & Services → Library**, search for `Google Calendar API`, open it and click **Enable**.

## 2. Set up the consent screen

1. Open **Google Auth Platform** (formerly "OAuth consent screen") and click **Get started**.
   - App name: for example `Booking page`. Support email: your email.
   - Audience: **External**. Contact email: your email. Click **Create**.
2. Under **Data access**, click **Add or remove scopes** and add these two:
   - `https://www.googleapis.com/auth/calendar.events`
   - `https://www.googleapis.com/auth/calendar.freebusy`

   Click **Update**, then **Save**.
3. Under **Audience**, click **Publish app** and confirm.
   This matters: while the app is in "Testing", Google expires the refresh token after 7 days and the page stops working. Publishing does not make anything public; it only removes that limit. (Google may show an "unverified app" warning to you in step 4; that is expected for a personal app.)

## 3. Create the client

1. Under **Clients**, click **Create client**. Application type: **Web application**. Name: anything.
2. Under **Authorized redirect URIs**, add `https://developers.google.com/oauthplayground`
3. Click **Create** and copy the **Client ID** and **Client secret** somewhere safe.

## 4. Get the refresh token

1. Open https://developers.google.com/oauthplayground in a new tab.
2. Click the gear icon (top right), tick **Use your own OAuth credentials** and paste your client ID and client secret.
3. In the box at the bottom left (**Input your own scopes**), paste:

   ```
   https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.freebusy
   ```

   Click **Authorize APIs** and choose your Google account. If you see "Google hasn't verified this app", click **Advanced → Go to (your app name)** and allow access.
4. Click **Exchange authorization code for tokens** and copy the **Refresh token**.

## 5. Save the three values in Cloudflare

Never put them in `wrangler.jsonc` or in the repository. Save them as secrets:

```bash
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put GOOGLE_REFRESH_TOKEN
```

For local testing with your real calendar, put them in a `.dev.vars` file instead (it is git-ignored):

```
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
GOOGLE_REFRESH_TOKEN=...
```

Done. Reload the page: the demo banner disappears and the free times now come from your calendar.

## Troubleshooting

- **"Available times cannot be loaded"**: check the Worker logs (`npx wrangler tail`). `invalid_grant` means the refresh token expired or was revoked: make sure the app is published (step 2.3) and repeat step 4.
- **Using another calendar**: set `CALENDAR_ID` to that calendar's ID (Google Calendar → calendar settings → *Integrate calendar*). Your account needs permission to edit it.
