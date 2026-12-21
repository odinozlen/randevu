// The booking page. Plain HTML; behaviour lives in public/app.js, styles in public/app.css.
import type { Config } from './config.ts';
import { durationText, fmt, strings } from './i18n.ts';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

// Small inline icons (no icon font, no external requests)
const icon = (d: string) => `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const I = {
  clock: icon('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  video: icon('<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3"/>'),
  cal: icon('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
  mail: icon('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>'),
  globe: icon('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>'),
  left: icon('<path d="m15 18-6-6 6-6"/>'),
  right: icon('<path d="m9 18 6-6-6-6"/>'),
  back: icon('<path d="M19 12H5M11 18l-6-6 6-6"/>'),
  check: icon('<path d="M5 12.5 10 17 19 7"/>'),
};

// Bump when public/app.js or app.css change, so browsers never mix old and new files.
export const ASSET_VERSION = '1.2.1';

function daysLabel(cfg: Config) {
  const t = strings(cfg.lang);
  const w = cfg.workdays.join(',');
  if (w === '0,1,2,3,4,5,6') return t.everyDay;
  if (w === '1,2,3,4,5') return t.daysText;
  // e.g. "Mon, Wed, Fri"
  const f = new Intl.DateTimeFormat(t.locale, { weekday: 'short', timeZone: 'UTC' });
  return cfg.workdays.map((d) => f.format(new Date(Date.UTC(2024, 0, 7 + d)))).join(', ');
}

/** `embedded`: shown inside an iframe on another site (?embed=1): no page title, transparent background. */
export function bookingPage(cfg: Config, embedded: boolean, nonce: string): string {
  const t = strings(cfg.lang);
  const base = cfg.basePath;
  const first = cfg.durations[0];
  // Data for app.js. "<" is escaped so no value can close the <script> tag.
  const client = {
    base,
    timezone: cfg.timezone,
    durations: cfg.durations,
    maxGuests: cfg.maxGuests,
    skip: [cfg.calendarId, cfg.contactEmail, cfg.notifyTo].filter((x) => x.includes('@')),
    demo: cfg.demo,
    t,
  };
  const clientJson = JSON.stringify(client).replace(/</g, '\\u003c');
  const durButtons = cfg.durations
    .map((d, i) => `<button type="button" class="rv-dur${i === 0 ? ' is-active' : ''}" data-dur="${d}" role="radio" aria-checked="${i === 0}">${esc(durationText(t, d))}</button>`)
    .join('');
  const heading = cfg.hostName ? `${esc(cfg.hostName)} · ${esc(cfg.title)}` : esc(cfg.title);

  return `<!DOCTYPE html>
<html lang="${cfg.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${heading}</title>
<meta name="robots" content="noindex">
<link rel="stylesheet" href="${base}/app.css?v=${ASSET_VERSION}">
<style>:root{--rv-accent:${cfg.accentColor}}</style>
</head>
<body${embedded ? ' class="rv-embedded"' : ''}>
${cfg.demo ? `<div class="rv-demo">${esc(t.demoBanner)}</div>` : ''}
<main class="rv-page">
  ${embedded ? '' : `<h1 class="rv-title">${heading}</h1>`}
  ${cfg.intro && !embedded ? `<p class="rv-intro">${esc(cfg.intro)}</p>` : ''}
  <div class="rv-box" id="rv">
    <aside class="rv-side">
      <h2 class="rv-side-title">${esc(cfg.meetingName)}</h2>
      <ul class="rv-meta">
        <li>${I.clock}<span id="rv_dur_label">${esc(durationText(t, first))}</span></li>
        <li>${I.video}<span>${esc(t.googleMeet)}</span></li>
        <li>${I.cal}<span>${esc(daysLabel(cfg))}</span></li>
        ${cfg.contactEmail ? `<li>${I.mail}<span><a href="mailto:${esc(cfg.contactEmail)}" class="rv-mail">${esc(cfg.contactEmail)}</a><br><small>${esc(t.questions)}</small></span></li>` : ''}
      </ul>
      <div class="rv-chosen" id="rv_chosen" hidden></div>
    </aside>
    <div class="rv-main">
      <div class="rv-step" id="rv_step_pick">
        <div class="rv-cols">
          <div class="rv-cal-wrap">
            ${cfg.durations.length > 1 ? `<div class="rv-durations" role="radiogroup" aria-label="${esc(t.duration)}"><span class="rv-durations-label">${esc(t.duration)}</span>${durButtons}</div>` : ''}
            <div class="rv-step-title">${esc(t.pickDay)}</div>
            <div class="rv-cal-head">
              <button type="button" class="rv-nav" id="rv_prev" aria-label="${esc(t.prevMonth)}">${I.left}</button>
              <div class="rv-month" id="rv_month"></div>
              <button type="button" class="rv-nav" id="rv_next" aria-label="${esc(t.nextMonth)}">${I.right}</button>
            </div>
            <div class="rv-grid rv-dow" id="rv_dow"></div>
            <div class="rv-grid" id="rv_days"></div>
            <p class="rv-tz">${I.globe} ${esc(t.timezone)}: <span id="rv_tz_name"></span></p>
          </div>
          <div class="rv-slots-wrap" id="rv_slots_wrap">
            <div class="rv-step-title" id="rv_slots_title">${esc(t.pickTime)}</div>
            <p class="rv-error" id="rv_taken" hidden></p>
            <div class="rv-slots" id="rv_slots"><p class="rv-hint">${esc(t.loading)}</p></div>
          </div>
        </div>
      </div>
      <div class="rv-step" id="rv_step_form" hidden>
        <button type="button" class="rv-back" id="rv_back">${I.back} ${esc(t.back)}</button>
        <div class="rv-step-title">${esc(t.yourDetails)}</div>
        <form id="rv_form" novalidate>
          <input type="text" name="website" class="rv-hp" tabindex="-1" autocomplete="off" aria-hidden="true">
          <label>${esc(t.name)} *<input type="text" name="name" autocomplete="name" required maxlength="80"></label>
          <label>${esc(t.email)} *<input type="email" name="email" autocomplete="email" required maxlength="120"></label>
          ${cfg.maxGuests > 0 ? `<label>${esc(t.guests)} <span class="rv-optional">${esc(t.optional)}</span><textarea name="guests" rows="2" maxlength="1500" inputmode="email" autocapitalize="off" spellcheck="false" placeholder="${esc(t.guestsPlaceholder)}" aria-describedby="rv_guests_hint"></textarea><small class="rv-field-hint" id="rv_guests_hint">${esc(fmt(t.guestsHint, { max: cfg.maxGuests }))}</small></label>` : ''}
          <label>${esc(t.note)} <span class="rv-optional">${esc(t.optional)}</span><textarea name="note" rows="3" maxlength="500" placeholder="${esc(t.notePlaceholder)}"></textarea></label>
          <p class="rv-error" id="rv_error" hidden></p>
          <button type="submit" class="rv-btn">${esc(t.confirm)}</button>
        </form>
      </div>
      <div class="rv-step rv-done" id="rv_step_done" hidden>
        <div class="rv-done-icon">${I.check}</div>
        <h2>${esc(t.done)}</h2>
        <p id="rv_done_text"></p>
        <p id="rv_done_meet" hidden></p>
        <div class="rv-done-guests" id="rv_done_guests" hidden></div>
        <p class="rv-done-note" id="rv_done_note" hidden>${esc(t.demoDone)}</p>
        <button type="button" class="rv-btn rv-btn-outline" id="rv_again">${esc(t.again)}</button>
      </div>
    </div>
  </div>
  ${cfg.privacyUrl ? `<footer class="rv-footer"><a href="${esc(cfg.privacyUrl)}">${esc(t.privacy)}</a></footer>` : ''}
</main>
<script nonce="${nonce}">window.RV=${clientJson};</script>
<script src="${base}/app.js?v=${ASSET_VERSION}"></script>
</body>
</html>`;
}
