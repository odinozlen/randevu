# Changelog

## 1.0.1 (2026-12-21)

- Embedding: each element can name its own booking page (`data-randevu-url`), so several pages work on one site; the WordPress `url="…"` option now really opens that page
- Embedding: when the page gets shorter (next step), the host page scrolls back to its top
- WordPress plugin 1.0.1: an invalid address in Settings shows an error instead of being dropped, the address can be cleared, only valid class names are kept; tested on WordPress 7.2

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
