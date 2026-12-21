# Security

## Reporting a problem

Please do not open a public issue for security problems. Use GitHub's private reporting instead:
[Report a vulnerability](https://github.com/odinozlen/randevu/security/advisories/new).
You will get an answer within a week.

## What randevu does to protect you

- **Secrets** (Google client ID, client secret, refresh token) are stored as Cloudflare secrets,
  never in the repository or the page. The page never sees them.
- **Least access to your calendar.** The token only needs `calendar.freebusy` (busy times, no event
  details) and `calendar.events` (to create the meeting). To count meetings for `MAX_PER_DAY`, only
  the id and start time of events this page created are read.
- **Visitor data** is kept to the minimum: the database stores the time, the visitor's email and IP
  for the daily limit. Names, notes and guests go only to your Google Calendar and email.
- **Double bookings** are prevented inside the database (unique time blocks in one transaction),
  not by a check that a second request could slip past.
- **Booking requests** must come from the page itself (same origin, JSON body, at most 8 KB), pass
  a honeypot field and stay under a per-IP rate limit and a daily limit per email and IP.
- **The page** sends a strict Content Security Policy (no third-party scripts, styles, fonts or
  trackers; the one inline script has a per-response nonce), `nosniff`, a referrer policy and
  `frame-ancestors` limited to the sites in `EMBED_ORIGINS`. All text from settings and visitors is
  escaped.

## Limits you should know about

- **Invitations go out from your Google account.** Anyone can enter any email address as the
  visitor or a guest, so a stranger could make your calendar send an invitation to someone else.
  This is the same for every public booking page. It is limited by `MAX_GUESTS`, `DAILY_LIMIT`,
  the per-IP rate limit and, if you want, `MAX_PER_DAY`. Set `MAX_GUESTS` to `0` if you do not need
  extra guests.
- The rate limits are per Cloudflare location and approximate; they slow abuse down but are not a
  hard quota. For stronger protection, add a WAF or Turnstile rule in front of `/api/book`.
- If your refresh token leaks, revoke it at <https://myaccount.google.com/permissions> and create
  a new one (see `docs/google-setup.md`).
