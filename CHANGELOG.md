# Changelog

## 1.0.0 (2026-12-21)

First public release.

- Booking page on Cloudflare Workers with Google Calendar free/busy and Google Meet invitations
- Several meeting lengths, buffer time, daily maximum, minimum notice, booking horizon, extra guests
- Times shown in the visitor's time zone (or `?tz=` from the link)
- Cancelled or deleted meetings free their time again
- Optional email to the owner for every booking (Cloudflare Email Routing)
- Embed on any site (inline or popup) and a WordPress plugin
- English and Turkish interface, demo mode without Google credentials
- Strict CSP, origin and content-type checks, honeypot, rate and daily limits
- Deploy to Cloudflare button, unit, live-mode and end-to-end tests in CI
