# Instructions for AI agents

This file is for coding agents (Claude Code, Codex, Cursor, Copilot and others) that are asked to
**set up randevu for someone** or **change its code**. People can read it too: it is the setup in
the order an agent should do it.

## What you can and cannot do alone

You can: install, run the tests, fill in the settings, run the page locally in demo mode, deploy to
Cloudflare once the user is logged in, add the embed code or the WordPress plugin to their site.

Only the user can do these, so stop and ask them:

| Step | Why |
| --- | --- |
| `npx wrangler login` | Opens a browser; the user approves with their own Cloudflare account. |
| Google Cloud setup (`docs/google-setup.md`, steps 1-4) | Needs the user's Google account and their consent in the browser. |
| Typing the three Google secrets | Secrets must never pass through the chat. The user types them into `wrangler secret put` in their own terminal. |
| Verifying the notification address | Cloudflare sends a confirmation link to that inbox. |

Never ask the user to paste a client secret, refresh token, API token or password into the chat,
never write them into a file other than the git-ignored `.dev.vars`, and never commit `.dev.vars`.
If the user pastes one anyway, do not repeat it; tell them to revoke it and create a new one.

## Setup, step by step

### 1. Ask first (one short message)

- Language of the page: `en` or `tr`.
- Their name (`HOST_NAME`), the meeting name, and a contact email shown on the page (optional).
- Time zone (IANA name such as `Europe/Istanbul`), working days and hours.
- Meeting lengths (`DURATIONS`, e.g. `30,60`).
- Where it will live: a `*.workers.dev` address (simplest), a path on their own domain
  (`example.com/book`) or embedded in an existing site / WordPress.
- Whether they want an email for every new booking.

Use the defaults in `wrangler.jsonc` for everything they do not care about.

### 2. Install and check

```bash
npm ci
npm run check
npm test
```

Node 22.13 or newer is required. `npm run test:e2e` starts a local Worker and runs the end-to-end
tests (about 10 seconds); run it after any code change.

### 3. Fill in the settings

Edit only the `vars` block of `wrangler.jsonc`; every setting has a comment there, and the README has
a table. Rules:

- Leave `TITLE`, `MEETING_NAME` and `INTRO` empty to get the default text in the chosen language.
- `ACCENT_COLOR` must be a hex colour, `EMBED_ORIGINS` full origins (`https://example.com`), and
  `PRIVACY_URL` an `https://` or `/` link; invalid values are ignored silently.
- For a path on their own domain: uncomment `routes` and set `BASE_PATH` to the same path
  (route `example.com/book*` ↔ `BASE_PATH: "/book"`). The domain must already be on their Cloudflare account.
- Do not add `database_id`: wrangler creates the D1 database named `randevu` on the first deploy.

### 4. Show it in demo mode

```bash
npm run db:init:local
npm run dev
```

Without Google secrets the page runs in **demo mode**: a banner says so, bookings are saved only
locally and no email is sent. Open http://localhost:8787 (plus `BASE_PATH`), or show a screenshot,
and let the user confirm the look and times before going further.

### 5. Deploy

Ask the user to run `npx wrangler login` (or confirm they are logged in: `npx wrangler whoami`).
Then ask before publishing, and on their yes:

```bash
npm run deploy
```

This deploys the Worker and then creates the tables. Open the address it prints and check that the
page loads (still in demo mode).

### 6. Connect Google Calendar (the user does this)

Send the user to `docs/google-setup.md` (`docs/google-setup.tr.md` in Turkish) and walk them
through it one step at a time. Two things are easy to miss; point them out:

- Step 2: the OAuth app must be **published** ("In production"). In "Testing", Google expires the
  refresh token after 7 days and the page stops working.
- Step 4: the scopes must be exactly
  `https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.freebusy`.

Then the user runs these in **their own terminal** and pastes each value when asked:

```bash
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put GOOGLE_REFRESH_TOKEN
```

You can run the commands for them only if your terminal lets the user type the value directly
into the prompt without it entering the conversation.

### 7. Check the live page

- Reload the page: the demo banner is gone.
- `curl -s https://<their address>/api/availability` returns JSON with `"demo":false` and free times
  that match their calendar.
- Ask before making a real test booking: it creates a real event and sends a real invitation.
  If they agree, use their own email address and ask them to delete the event afterwards (that
  frees the time again).
- If times do not load, run `npx wrangler tail` while opening the page. `invalid_grant` means the
  refresh token expired or the app is still in "Testing": repeat setup step 4.

### 8. Optional: email for every booking

Needs a domain on their Cloudflare account with Email Routing on.

1. The user adds and verifies the destination address in Cloudflare → Email → Email Routing →
   Destination addresses.
2. Uncomment `send_email` in `wrangler.jsonc` with that address, and set `NOTIFY_FROM`
   (any address on the domain, e.g. `booking@example.com`) and `NOTIFY_TO` (the verified address).
3. Deploy again (ask first).

### 9. Optional: put it on their website

See "Put it on your website" in the README. In short: set `EMBED_ORIGINS` to the site's origin,
deploy, then add

```html
<script src="https://<their address>/embed.js" async></script>
<div data-randevu-inline></div>          <!-- the page inline -->
<button data-randevu-popup>Book a call</button>  <!-- or a popup button -->
```

For WordPress, zip the `wordpress/randevu-embed` folder (or take the zip from a GitHub release), let
the user upload it under Plugins → Add New → Upload, and use the shortcode
`[randevu url="https://<their address>/"]`.

## Changing the code

- `src/` is the Worker (TypeScript), `public/` the browser files (plain JS and CSS, no build step),
  `test/` the tests. Read `README.md` → "How it works" before touching booking logic.
- Keep the overlap guarantee: a booking claims rows in `booking_blocks`, whose primary key makes a
  second booking of the same time fail inside one D1 batch. Do not replace this with a check-then-insert.
- Every user-visible text lives in `src/i18n.ts` in both languages; add both.
- All HTML is built with `esc()`; never insert settings or visitor input without it.
- The page CSP allows no inline scripts except the one carrying the nonce, and no third-party
  resources. Keep it that way: no CDNs, fonts or analytics.
- After changing a file in `public/`, bump `ASSET_VERSION` in `src/page.ts`.
- Before you finish: `npm run check && npm test && npm run test:e2e`.
- Ask before deploying, and never deploy to someone else's account.
