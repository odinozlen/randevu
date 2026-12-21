=== Randevu Embed ===
Contributors: odinozlen
Tags: booking, appointments, calendar, google calendar, google meet
Requires at least: 5.0
Tested up to: 7.2
Requires PHP: 7.2
Stable tag: 1.0.1
License: MIT
License URI: https://opensource.org/licenses/MIT

Show your randevu booking page (Google Calendar + Google Meet) in posts and pages.

== Description ==

randevu is a free, self-hosted booking page that runs on Cloudflare Workers and books meetings straight into your Google Calendar with a Google Meet link: https://github.com/odinozlen/randevu

This plugin only embeds your deployed booking page. Set it up first, then:

1. Settings → Randevu → enter your booking page address.
2. Add `EMBED_ORIGINS` with your WordPress address to the booking page's wrangler.jsonc and deploy it again.
3. Add a Shortcode block with `[randevu]` (inline) or `[randevu type="button" text="Book a call"]` (popup button).

Other options: `url="https://…"` for another booking page than the saved one (several can be mixed on one page), `height="800"` for the starting height of the inline version, `class="…"` for extra CSS classes on the button.

The plugin stores one setting (the address). It loads one script from your own booking page and nothing else.

== Changelog ==

= 1.0.1 =
* Fix: several booking pages (`url="…"`) on one page each open their own page.
* An invalid address in Settings → Randevu now shows an error instead of being dropped silently, and the address can be cleared.
* Only valid class names are kept from `class="…"`.

= 1.0.0 =
* First version.
