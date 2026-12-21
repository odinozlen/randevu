/*!
 * randevu embed: show your booking page on any website.
 *
 *   <script src="https://YOUR-BOOKING-PAGE/embed.js" async></script>
 *
 *   Inline:  <div data-randevu-inline></div>
 *   Button:  <button data-randevu-popup>Book a call</button>   (any element works, e.g. <a>)
 *
 * The booking page must allow the site in EMBED_ORIGINS (wrangler.jsonc).
 */
(function () {
  'use strict';
  if (window.__randevuEmbed) return;
  window.__randevuEmbed = true;

  var script = document.currentScript || document.querySelector('script[src*="embed.js"]');
  if (!script) return;
  var base = script.src.replace(/\/embed\.js(\?.*)?$/, '');
  var origin = new URL(base).origin;
  var pageUrl = base + '/?embed=1';
  var frames = [];

  function makeFrame(minHeight) {
    var f = document.createElement('iframe');
    f.src = pageUrl;
    f.title = 'Booking';
    f.loading = 'lazy';
    f.setAttribute('allow', 'clipboard-write');
    f.style.cssText = 'display:block;width:100%;border:0;background:transparent;min-height:' + minHeight + 'px;height:' + minHeight + 'px;';
    frames.push(f);
    return f;
  }

  // The page reports its height and finished bookings with postMessage.
  window.addEventListener('message', function (e) {
    if (e.origin !== origin || !e.data || typeof e.data.type !== 'string') return;
    for (var i = 0; i < frames.length; i++) {
      if (frames[i].contentWindow !== e.source) continue;
      if (e.data.type === 'randevu:height' && !frames[i].__popup) {
        frames[i].style.height = Math.max(300, Math.ceil(+e.data.height || 0)) + 'px';
      }
      if (e.data.type === 'randevu:close' && frames[i].__popup) close();
      if (e.data.type === 'randevu:booked') {
        frames[i].dispatchEvent(new CustomEvent('randevu:booked', { bubbles: true, detail: { start: e.data.start, duration: e.data.duration } }));
      }
    }
  });

  function inline(el) {
    if (el.__randevu) return;
    el.__randevu = true;
    el.appendChild(makeFrame(+el.getAttribute('data-height') || 700));
  }

  var overlay = null, lastFocus = null;
  function close() {
    if (!overlay) return;
    overlay.remove();
    overlay = null;
    document.documentElement.style.overflow = '';
    if (lastFocus) lastFocus.focus();
  }
  function popup() {
    if (overlay) return;
    lastFocus = document.activeElement;
    overlay = document.createElement('div');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px;';
    var box = document.createElement('div');
    box.style.cssText = 'position:relative;width:100%;max-width:1040px;height:min(860px,100%);background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.3);';
    var x = document.createElement('button');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close');
    x.innerHTML = '&times;';
    x.style.cssText = 'position:absolute;top:6px;right:8px;z-index:1;width:36px;height:36px;border:0;border-radius:50%;background:rgba(255,255,255,.9);font:24px/1 sans-serif;color:#333;cursor:pointer;';
    x.onclick = close;
    var f = makeFrame(0);
    f.__popup = true;
    f.loading = 'eager';
    f.style.height = '100%';
    f.style.overflow = 'auto';
    box.appendChild(x);
    box.appendChild(f);
    overlay.appendChild(box);
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
    document.body.appendChild(overlay);
    document.documentElement.style.overflow = 'hidden';
    x.focus();
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('[data-randevu-popup]');
    if (!t) return;
    e.preventDefault();
    popup();
  });

  function scan() { document.querySelectorAll('[data-randevu-inline]').forEach(inline); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scan);
  else scan();
  window.Randevu = { open: popup, close: close, scan: scan };
})();
