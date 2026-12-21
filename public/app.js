// Booking page behaviour. Plain JS, no build step. Settings and text come from window.RV (see src/page.ts).
(function () {
  'use strict';
  var C = window.RV;
  if (!C || !document.getElementById('rv_days')) return;
  var T = C.t, LOCALE = T.locale, HOST = C.timezone || 'UTC';
  var $ = function (id) { return document.getElementById(id); };
  function on(id, ev, fn) { var el = $(id); if (el) el.addEventListener(ev, fn); }
  function setText(id, s) { var el = $(id); if (el) el.textContent = s; }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function fmt(s, v) { return s.replace(/\{(\w+)\}/g, function (m, k) { return k in v ? String(v[k]) : m; }); }
  var EMAIL_RE = /^[^\s@<>"'(),;:\\]+@[^\s@<>"'(),;:\\]+\.[^\s@<>"'(),;:\\]+$/; // same rule as the server
  function durText(d) {
    if (d === 60) return T.hour;
    if (d > 60 && d % 30 === 0) return fmt(T.hours, { n: String(d / 60).replace('.', LOCALE.indexOf('tr') === 0 ? ',' : '.') });
    return fmt(T.minutes, { n: d });
  }

  // Times are shown in the visitor's own time zone (falls back to the host's).
  // A link can also pick the time zone: ?tz=Europe/London
  var displayTz = HOST;
  function validTz(tz) { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch (e) { return false; } }
  var askedTz = new URLSearchParams(location.search).get('tz'), browserTz = null;
  try { browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) {}
  if (askedTz && /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(askedTz) && validTz(askedTz)) displayTz = askedTz;
  else if (browserTz && validTz(browserTz)) displayTz = browserTz;

  var WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  function zp(ms, tz) {
    var f = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' });
    var o = {}; f.formatToParts(new Date(ms)).forEach(function (p) { o[p.type] = p.value; });
    return { y: +o.year, m: +o.month, d: +o.day, hh: +o.hour, mm: +o.minute, wd: WD[o.weekday] };
  }
  function offsetLabel(tz) {
    var now = Date.now(), p = zp(now, tz);
    var o = Math.round((Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm) - Math.floor(now / 60000) * 60000) / 60000), a = Math.abs(o);
    return 'UTC' + (o < 0 ? '−' : '+') + Math.floor(a / 60) + (a % 60 ? ':' + pad(a % 60) : '');
  }
  function tzName(tz) { return tz.split('/').pop().replace(/_/g, ' '); }
  function tzFull(tz) { return tzName(tz) + ' (' + offsetLabel(tz) + ')'; }
  function hm(ms) { var p = zp(ms, displayTz); return pad(p.hh) + ':' + pad(p.mm); }
  function dayKeyOf(ms) { var p = zp(ms, displayTz); return p.y + '-' + pad(p.m) + '-' + pad(p.d); }
  function keyOf(y, m, d) { return y + '-' + pad(m + 1) + '-' + pad(d); }
  var monthFmt = new Intl.DateTimeFormat(LOCALE, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  var longFmt = new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  function longDateKey(k) { return longFmt.format(new Date(Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10)))); }

  // Weekday header, Monday first
  (function () {
    var f = new Intl.DateTimeFormat(LOCALE, { weekday: 'short', timeZone: 'UTC' }), html = '';
    for (var i = 0; i < 7; i++) html += '<span>' + esc(f.format(new Date(Date.UTC(2024, 0, 1 + i)))) + '</span>';
    $('rv_dow').innerHTML = html;
  })();

  var duration = C.durations[0];
  var daysByKey = {}, lastData = null, loaded = false, loadError = false;
  var view = null, viewFromData = false, selKey = null, selSlot = null;

  function parseGuests(text, mainEmail) {
    var list = String(text || '').split(/[\s,;]+/).map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean);
    var skip = [String(mainEmail || '').toLowerCase()].concat((C.skip || []).map(function (s) { return s.toLowerCase(); })), guests = [];
    for (var i = 0; i < list.length; i++) {
      var g = list[i];
      if (g.length > 120 || !EMAIL_RE.test(g)) return { error: fmt(T.errGuest, { g: g.slice(0, 60) }) };
      if (skip.indexOf(g) >= 0 || guests.indexOf(g) >= 0) continue;
      guests.push(g);
    }
    if (guests.length > C.maxGuests) return { error: fmt(T.errGuestsMax, { max: C.maxGuests }) };
    return { guests: guests };
  }

  function group(data) {
    daysByKey = {};
    var src = (data.byDuration && data.byDuration[String(duration)]) || {};
    Object.keys(src).forEach(function (d) {
      src[d].forEach(function (iso) {
        var s = Date.parse(iso), k = dayKeyOf(s);
        (daysByKey[k] = daysByKey[k] || []).push({ start: s, end: s + duration * 60000 });
      });
    });
    Object.keys(daysByKey).forEach(function (k) { daysByKey[k].sort(function (a, b) { return a.start - b.start; }); });
  }

  function load() {
    return fetch(C.base + '/api/availability', { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (data) {
        lastData = data; loaded = true; loadError = false; group(data);
        if (selKey && !daysByKey[selKey]) { selKey = null; selSlot = null; }
        if (selSlot && !(daysByKey[selKey] || []).some(function (x) { return x.start === selSlot.start; })) selSlot = null;
        if (!viewFromData) {
          viewFromData = true;
          // Open on the first month that has a free day
          var keys = Object.keys(daysByKey).sort(), t = keys.length ? null : zp(Date.now(), displayTz);
          view = keys.length ? { y: +keys[0].slice(0, 4), m: +keys[0].slice(5, 7) - 1 } : { y: t.y, m: t.m - 1 };
        }
        renderAll();
      })
      .catch(function () { loadError = true; renderAll(); });
  }

  function renderCal() {
    if (!view) { var t = zp(Date.now(), displayTz); view = { y: t.y, m: t.m - 1 }; }
    setText('rv_month', monthFmt.format(new Date(Date.UTC(view.y, view.m, 1))));
    var lead = (new Date(Date.UTC(view.y, view.m, 1)).getUTCDay() + 6) % 7;
    var n = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();
    var todayKey = dayKeyOf(Date.now()), html = '';
    for (var i = 0; i < lead; i++) html += '<span></span>';
    for (var d = 1; d <= n; d++) {
      var k = keyOf(view.y, view.m, d), ok = !!(daysByKey[k] && daysByKey[k].length);
      html += '<button type="button" class="rv-day' + (ok ? ' is-available' : '') + (selKey === k ? ' is-selected' : '') + (todayKey === k ? ' is-today' : '') +
        '" data-k="' + k + '"' + (ok ? '' : ' disabled') + ' aria-pressed="' + (selKey === k) + '" aria-label="' + esc(longDateKey(k)) + '">' + d + '</button>';
    }
    $('rv_days').innerHTML = html;
    var keys = Object.keys(daysByKey).sort(), cur = view.y * 12 + view.m;
    var firstM = keys.length ? +keys[0].slice(0, 4) * 12 + +keys[0].slice(5, 7) - 1 : cur;
    var lastM = keys.length ? +keys[keys.length - 1].slice(0, 4) * 12 + +keys[keys.length - 1].slice(5, 7) - 1 : cur;
    $('rv_prev').disabled = cur <= firstM;
    $('rv_next').disabled = cur >= lastM;
  }

  function renderSlots() {
    var box = $('rv_slots');
    if (loadError) { setText('rv_slots_title', T.pickTime); box.innerHTML = '<p class="rv-hint">' + esc(T.loadError) + '</p>'; return; }
    if (!loaded) { box.innerHTML = '<p class="rv-hint">' + esc(T.loading) + '</p>'; return; }
    if (!selKey) { setText('rv_slots_title', T.pickTime); box.innerHTML = '<p class="rv-hint">' + esc(T.pickDayFirst) + '</p>'; return; }
    setText('rv_slots_title', longDateKey(selKey));
    var slots = daysByKey[selKey] || [];
    if (!slots.length) { box.innerHTML = '<p class="rv-hint">' + esc(T.noSlots) + '</p>'; return; }
    box.innerHTML = slots.map(function (s) {
      var picked = selSlot && selSlot.start === s.start;
      return '<div class="rv-slot-row' + (picked ? ' is-picked' : '') + '"><button type="button" class="rv-slot' + (picked ? ' is-selected' : '') + '" data-s="' + s.start + '">' + hm(s.start) + '</button>' +
        (picked ? '<button type="button" class="rv-confirm" data-confirm="1">' + esc(T.next) + '</button>' : '') + '</div>';
    }).join('');
  }

  function renderChosen() {
    var el = $('rv_chosen');
    if (!selKey || !selSlot) { el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = '<div class="rv-chosen-label">' + esc(T.yourTime) + '</div><div>' + esc(longDateKey(selKey)) + '</div><div>' + hm(selSlot.start) + ' – ' + hm(selSlot.end) + '<br><small>' + esc(tzFull(displayTz)) + '</small></div>';
  }

  function renderAll() { renderCal(); renderSlots(); renderChosen(); setText('rv_tz_name', tzFull(displayTz)); }

  function show(step) {
    ['pick', 'form', 'done'].forEach(function (s) { $('rv_step_' + s).hidden = s !== step; });
    if (window.innerWidth < 768 && window.parent === window) $('rv').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  on('rv_days', 'click', function (e) {
    var b = e.target.closest('.rv-day'); if (!b || b.disabled) return;
    selKey = b.dataset.k; selSlot = null;
    if ($('rv_taken')) $('rv_taken').hidden = true;
    renderCal(); renderSlots(); renderChosen();
    if (window.innerWidth < 768 && window.parent === window) setTimeout(function () { $('rv_slots_wrap').scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 50);
  });
  on('rv_slots', 'click', function (e) {
    if (e.target.closest('[data-confirm]')) { show('form'); var n = $('rv_form').name; if (n) n.focus({ preventScroll: true }); return; }
    var b = e.target.closest('.rv-slot'); if (!b) return;
    var st = +b.dataset.s;
    selSlot = (daysByKey[selKey] || []).filter(function (x) { return x.start === st; })[0] || null;
    renderSlots(); renderChosen();
  });
  on('rv_prev', 'click', function () { view.m--; if (view.m < 0) { view.m = 11; view.y--; } renderCal(); });
  on('rv_next', 'click', function () { view.m++; if (view.m > 11) { view.m = 0; view.y++; } renderCal(); });
  on('rv_back', 'click', function () { show('pick'); });

  document.querySelectorAll('.rv-dur').forEach(function (b) {
    b.addEventListener('click', function () {
      var d = +b.dataset.dur; if (d === duration) return;
      duration = d;
      document.querySelectorAll('.rv-dur').forEach(function (x) { var a = +x.dataset.dur === duration; x.classList.toggle('is-active', a); x.setAttribute('aria-checked', String(a)); });
      setText('rv_dur_label', durText(duration));
      selSlot = null;
      if (lastData) group(lastData);
      if (selKey && !daysByKey[selKey]) selKey = null;
      renderAll();
    });
  });

  function summary(s) { return longDateKey(dayKeyOf(s.start)) + ', ' + hm(s.start) + '–' + hm(s.end) + ', ' + tzFull(displayTz); }

  on('rv_form', 'submit', function (e) {
    e.preventDefault();
    var f = e.target, err = $('rv_error'), btn = f.querySelector('button[type=submit]');
    var name = f.name.value.trim(), email = f.email.value.trim(), msg = '';
    if (!selSlot) msg = T.errSlot;
    else if (name.length < 2) msg = T.errName;
    else if (!EMAIL_RE.test(email)) msg = T.errEmail;
    var pg = parseGuests(f.guests ? f.guests.value : '', email);
    if (!msg && pg.error) msg = pg.error;
    if (msg) { err.textContent = msg; err.hidden = false; return; }
    var guests = pg.guests || [], chosen = selSlot;
    err.hidden = true; btn.disabled = true; btn.textContent = T.saving;
    fetch(C.base + '/api/book', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ start: new Date(chosen.start).toISOString(), duration: duration, name: name, email: email, note: f.note.value.trim(), guests: guests, website: f.website.value }),
    })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        btn.disabled = false; btn.textContent = T.confirm;
        if (j.ok) {
          var gs = Array.isArray(j.guests) ? j.guests : guests;
          setText('rv_done_text', fmt(gs.length ? T.doneTextGuests : T.doneText, { name: name, when: summary(chosen), duration: durText(duration), email: email }));
          var gd = $('rv_done_guests');
          if (gs.length) {
            gd.hidden = false;
            gd.innerHTML = '<div class="rv-done-guests-title">' + esc(fmt(T.doneGuests, { n: gs.length })) + '</div><ul>' + gs.map(function (g) { return '<li>' + esc(g) + '</li>'; }).join('') + '</ul><small>' + esc(T.doneGuestsHint) + '</small>';
          } else { gd.hidden = true; gd.innerHTML = ''; }
          var mt = $('rv_done_meet');
          if (j.meet && /^https:\/\/meet\.google\.com\//.test(j.meet)) { mt.hidden = false; mt.innerHTML = '<a class="rv-btn" href="' + esc(j.meet) + '" target="_blank" rel="noopener">' + esc(T.joinMeet) + '</a>'; }
          else { mt.hidden = true; mt.innerHTML = ''; }
          $('rv_done_note').hidden = !j.demo;
          show('done');
          window.RV_onBooked(j);
          return;
        }
        err.textContent = j.message || T.errGeneric; err.hidden = false;
        if (j.error === 'taken') { selSlot = null; load(); show('pick'); $('rv_taken').textContent = err.textContent; $('rv_taken').hidden = false; }
      })
      .catch(function () { btn.disabled = false; btn.textContent = T.confirm; err.textContent = T.errNetwork; err.hidden = false; });
  });

  on('rv_again', 'click', function () { selKey = null; selSlot = null; $('rv_form').reset(); load(); show('pick'); });

  // Inside an iframe (embed.js): tell the parent page how tall we are, and when a booking is made.
  var embedded = window.parent !== window;
  // Only the page that embeds us gets the messages (ancestorOrigins is missing in Firefox: fall back to '*',
  // which only reveals the page height and the visitor's own booking time to the site they are on).
  var parentOrigin = (location.ancestorOrigins && location.ancestorOrigins[0]) || '*';
  function tellParent(msg) { try { window.parent.postMessage(msg, parentOrigin); } catch (e) {} }
  if (embedded && window.ResizeObserver) {
    new ResizeObserver(function () { tellParent({ type: 'randevu:height', height: document.body.offsetHeight }); }).observe(document.body);
  }
  if (embedded) document.addEventListener('keydown', function (e) { if (e.key === 'Escape') tellParent({ type: 'randevu:close' }); });
  window.RV_onBooked = function (j) { if (embedded) tellParent({ type: 'randevu:booked', start: j.start, duration: j.duration }); };

  renderAll();
  load();
})();
