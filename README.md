# randevu

[![CI](https://github.com/odinozlen/randevu/actions/workflows/ci.yml/badge.svg)](https://github.com/odinozlen/randevu/actions/workflows/ci.yml)
[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/odinozlen/randevu)

**A self-hosted booking page for your Google Calendar. It runs on Cloudflare Workers' free plan, so there is no monthly fee.**

People pick a free time, enter their name and email, and get a Google Calendar invite with a Google Meet link. You get the event in your calendar, and optionally an email. Think of a small Calendly that lives on your own domain.

[Türkçe README](README.tr.md)

<p align="center">
  <img src="docs/images/desktop.jpg" alt="Booking page: calendar and free times" width="68%">
  <img src="docs/images/mobile.jpg" alt="Booking confirmed on a phone" width="26%">
</p>

## Features

- Reads your real availability from Google Calendar (free/busy only; with `MAX_PER_DAY` it also counts the events it created itself)
- Creates the event with a Google Meet link and sends the invite to the visitor
- Several meeting lengths (for example 30 min and 1 hour)
- Working hours, working days, minimum notice and how far ahead people can book
- Visitors see times in their own time zone (or the one in the link: `?tz=Europe/London`)
- Optional extra guests (they get the invite too)
- Buffer time around meetings and a maximum number of meetings per day
- Meetings deleted or cancelled in Google Calendar free their time again automatically
- Embed it on any website, inline or as a popup button; WordPress plugin included
- Optional email to you for every new booking (free, through Cloudflare Email Routing)
- Two people can never book the same time, even at the same second
- Spam protection: a hidden honeypot field, a per-IP rate limit and a daily limit per email or IP
- English and Turkish interface; adding another language takes one block of text
- No framework, no build step for the page, no tracking, no external fonts
- Demo mode: works without Google credentials, so you can try it first

## What you need

- A Cloudflare account (the free plan is enough)
- A Google account with Google Calendar
- Node.js 22.13 or newer

## Setup

### Quick: one click

Click **Deploy to Cloudflare** above. Cloudflare copies the project to your GitHub account, creates the database and publishes the page in demo mode. Then [connect Google Calendar](#4-connect-google-calendar) and change the settings in `wrangler.jsonc` in your new repository; every push deploys again.

### Manual

#### 1. Get the code and try it locally

```bash
git clone https://github.com/odinozlen/randevu.git
cd randevu
npm install
npm run db:init:local
npm run dev
```

Open http://localhost:8787. Without Google credentials the page runs in **demo mode**: everything works, but nothing is written to a calendar.

#### 2. Settings

Edit `vars` in `wrangler.jsonc`. The most important ones:

| Setting | Example | Meaning |
|---|---|---|
| `LANG` | `en` | Interface language: `en` or `tr` |
| `HOST_NAME` | `Jane Doe` | Shown before the title |
| `TIMEZONE` | `Europe/London` | Your working hours are in this time zone |
| `WORK_START`, `WORK_END` | `09:00`, `17:00` | Meetings start and end inside these hours |
| `WORKDAYS` | `1,2,3,4,5` | 0 = Sunday … 6 = Saturday |
| `DURATIONS` | `30,60` | Meeting lengths in minutes |
| `BUFFER_MINUTES` | `15` | Free time kept before and after other meetings |
| `MAX_PER_DAY` | `4` | Most meetings booked through the page per day (0 = no limit) |
| `MIN_NOTICE_HOURS` | `3` | How soon a meeting can start |
| `HORIZON_DAYS` | `14` | How many days ahead people can book |
| `CALENDAR_ID` | `primary` | Which calendar to use |
| `CONTACT_EMAIL` | `jane@example.com` | Shown on the page (optional) |
| `ACCENT_COLOR` | `#ff374a` | Button and highlight colour |
| `EMBED_ORIGINS` | `https://example.com` | Sites that may embed the page (see below) |
| `BASE_PATH` | `/book` | Set when the page lives under a path of your domain |

Every setting has a comment in `wrangler.jsonc`. A wrong value never breaks the page; it falls back to the default.

#### 3. Publish

```bash
npx wrangler login
npm run deploy
```

The first deploy creates the database and its tables. The page is now live at `https://randevu.<your-subdomain>.workers.dev`. To use your own domain, add a `routes` entry in `wrangler.jsonc` (an example is in the file) and set `BASE_PATH` if the page is under a path such as `/book`.

#### 4. Connect Google Calendar

Follow **[docs/google-setup.md](docs/google-setup.md)** (about 10 minutes). At the end you have three values. Save them as secrets (or in the Cloudflare dashboard: your Worker → Settings → Variables and Secrets):

```bash
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put GOOGLE_REFRESH_TOKEN
```

The demo banner disappears and free times now come from your calendar.

## Put it on your website

You can always just link to the page. To show it inside your own site:

1. Allow your site in `wrangler.jsonc`, then deploy again:
   ```jsonc
   "EMBED_ORIGINS": "https://example.com"
   ```
   (Several sites: separate them with commas. Until you set this, browsers refuse to show the page inside other sites.)
2. Add the script once, then use either form:
   ```html
   <script src="https://YOUR-BOOKING-PAGE/embed.js" async></script>

   <!-- the booking page inside your page; its height follows the content -->
   <div data-randevu-inline></div>

   <!-- or a button that opens it in a popup (any element works) -->
   <button data-randevu-popup>Book a call</button>
   ```
   Several booking pages on one site: add `data-randevu-url="https://other-page.example.com"` to an element.

The host page receives a `randevu:booked` event when someone books, for example for analytics:

```js
document.addEventListener('randevu:booked', (e) => console.log(e.detail.start, e.detail.duration));
```

### WordPress

**With the plugin** (easiest):

1. Download `randevu-embed.zip` from the [latest release](https://github.com/odinozlen/randevu/releases/latest) and upload it under **Plugins → Add New → Upload Plugin**.
2. **Settings → Randevu**: enter your booking page address.
3. Add your WordPress address to `EMBED_ORIGINS` (step 1 above) and deploy again.
4. In any post or page, add a **Shortcode** block:
   - `[randevu]`: the booking page inside the post
   - `[randevu type="button" text="Book a call"]`: a button that opens it in a popup

**Without a plugin:** add a **Custom HTML** block and paste the snippet from step 2 above.

## Booking notifications (optional)

Google does not email you about events you create yourself, so the page can send you a short email for each new booking, with who booked, when, the Meet link, guests and note. Replying to it writes to the visitor.

This uses Cloudflare Email Routing and is free on every plan, but it can only send to an address you have verified:

1. In the Cloudflare dashboard, open your domain → **Email** → **Email Routing** and enable it.
2. Under **Destination addresses**, add your own email and click the link in the verification email.
3. In `wrangler.jsonc`, uncomment `send_email` and put that address in `destination_address`.
4. Set `NOTIFY_TO` to the same address and `NOTIFY_FROM` to any address on your domain, for example `booking@example.com`.
5. `npm run deploy`

If the email cannot be sent, the booking still goes through; the error is written to the Worker logs.

## How it works

```
Browser ── GET  /                  → the page (src/page.ts, public/app.js, public/app.css)
        ── GET  /api/availability  → free times: working hours minus Google busy times minus bookings made here
        ── POST /api/book          → checks the time again, reserves it in D1, creates the Google event
```

- `src/booking.ts`: free times, validation, booking, owner email
- `public/embed.js`: embedding on other sites; `wordpress/`: the WordPress plugin
- `src/google.ts`: Google Calendar (free/busy and event creation)
- `src/config.ts`: settings and their defaults
- `src/i18n.ts`: all interface text
- `migrations/`: database tables

Each booking reserves every slot it covers in D1 before the Google event is created. The database's unique keys make a second, overlapping booking fail, even if both arrive at the same moment. If creating the Google event fails, the reservation is removed again.

Google Calendar is the source of truth: a booking blocks its time from the database only for its first 15 minutes (Google's free/busy can lag a few seconds behind a new event). After that only Google decides, so if you delete or cancel a meeting in your calendar, its time becomes bookable again on its own.

## Privacy

The visitor's name, email, note and guests go into the Google Calendar event. The database keeps the time, email and IP address of each booking, to block taken times and enforce the daily limit. Nothing else is stored, and the page loads nothing from third parties. If you publish the page, link your own privacy notice with `PRIVACY_URL`.

Security measures, known limits and how to report a problem: [SECURITY.md](SECURITY.md).

## Development

Setting it up with an AI coding agent? Point it to [AGENTS.md](AGENTS.md): it lists the steps in order and where the agent must stop for you (logins, Google consent, secrets).

```bash
npm test          # unit tests, plus live mode against a fake Google API (events, rollback, cancellations, notifications)
npm run test:e2e  # end-to-end: starts a local Worker and tests pages, booking, races, limits and security headers
npm run check     # TypeScript
```

To delete a test booking from the database:

```bash
npx wrangler d1 execute DB --remote --command "DELETE FROM booking_blocks WHERE booking_start = '2027-01-04T09:00:00.000Z'; DELETE FROM bookings WHERE start_utc = '2027-01-04T09:00:00.000Z';"
```

Delete the event in Google Calendar too, otherwise the time stays busy.

To release a new version of the WordPress plugin, push a tag such as `v1.1.0`: CI tests everything and attaches `randevu-embed.zip` to the GitHub release.

## License

[MIT](LICENSE)
