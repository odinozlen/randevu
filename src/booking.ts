// Availability, validation and booking.
import type { Config, Env } from './config.ts';
import { googleBusy, googleCreate, googleOwnEvents, type Interval } from './google.ts';
import { durationText, fmt, strings, type Strings } from './i18n.ts';
import { addDays, localDate, toHM, toMin, weekday, zonedToUtc } from './time.ts';

// ---------- free slots ----------

/**
 * A booking made here blocks its time from our own database only for this long. After that Google Calendar
 * is the source of truth, so a meeting deleted or cancelled in the calendar frees its time again.
 * (Google's free/busy can lag a few seconds behind a new event; this covers that gap.)
 */
export const FRESH_MINUTES = 15;

/**
 * Pure slot calculation: { duration: { 'YYYY-MM-DD' (host time zone): [start ISO, ...] } }
 * `perDay` holds how many meetings each host day already has (only used with MAX_PER_DAY).
 */
export function freeSlots(cfg: Config, busy: Interval[], now: number, perDay: Record<string, number> = {}): Record<string, Record<string, string[]>> {
  const today = localDate(now, cfg.timezone);
  const last = addDays(today, cfg.horizonDays);
  const earliest = now + cfg.minNoticeHours * 3_600_000;
  const pad = cfg.bufferMinutes * 60_000;
  const out: Record<string, Record<string, string[]>> = {};
  for (const dur of cfg.durations) {
    const days: Record<string, string[]> = {};
    for (let d = today; d <= last; d = addDays(d, 1)) {
      if (!cfg.workdays.includes(weekday(d))) continue;
      if (cfg.maxPerDay && (perDay[d] ?? 0) >= cfg.maxPerDay) continue;
      const slots: string[] = [];
      // A meeting must end by WORK_END, and keep BUFFER_MINUTES away from anything else.
      for (let m = toMin(cfg.workStart); m + dur <= toMin(cfg.workEnd); m += cfg.slotStep) {
        const s = zonedToUtc(d, toHM(m), cfg.timezone);
        const e = s + dur * 60_000;
        if (s < earliest) continue;
        if (busy.some((b) => s - pad < b.end && e + pad > b.start)) continue;
        slots.push(new Date(s).toISOString());
      }
      if (slots.length) days[d] = slots;
    }
    out[String(dur)] = days;
  }
  return out;
}

type Row = { start_utc: string; end_utc: string; event_id: string | null };

/** Bookings from our own database that still count: in demo mode all of them, otherwise only fresh ones. */
async function localBookings(env: Env, cfg: Config, from: number): Promise<Row[]> {
  try {
    const sql = cfg.demo
      ? `SELECT start_utc, end_utc, event_id FROM bookings WHERE end_utc > ?1`
      : `SELECT start_utc, end_utc, event_id FROM bookings WHERE end_utc > ?1 AND created_at > datetime('now', '-${FRESH_MINUTES} minutes')`;
    const rows = await env.DB.prepare(sql).bind(new Date(from).toISOString()).all<Row>();
    return rows.results ?? [];
  } catch (e) {
    console.warn('bookings table not readable (did you run the migration?):', String(e));
    return [];
  }
}

// Short per-isolate cache, so a burst of page views does not turn into a burst of Google API calls.
// Booking always re-checks with fresh data (fresh = true).
const CACHE_MS = 15_000;
let cache: { at: number; key: string; data: Awaited<ReturnType<typeof computeAvailability>> } | null = null;

export async function availability(env: Env, cfg: Config, fresh = false) {
  const key = JSON.stringify(cfg);
  if (!fresh && cache && cache.key === key && Date.now() - cache.at < CACHE_MS) return cache.data;
  const data = await computeAvailability(env, cfg, Date.now());
  cache = { at: Date.now(), key, data };
  return data;
}

async function computeAvailability(env: Env, cfg: Config, now: number) {
  const until = zonedToUtc(addDays(localDate(now, cfg.timezone), cfg.horizonDays + 1), '00:00', cfg.timezone);
  const dayStart = zonedToUtc(localDate(now, cfg.timezone), '00:00', cfg.timezone);
  const [googleBusyTimes, own, local] = await Promise.all([
    cfg.demo ? Promise.resolve([] as Interval[]) : googleBusy(env, cfg.calendarId, now, until),
    cfg.demo || !cfg.maxPerDay ? Promise.resolve([] as { id: string; start: number }[]) : googleOwnEvents(env, cfg.calendarId, dayStart, until),
    localBookings(env, cfg, now),
  ]);
  const busy = [...googleBusyTimes, ...local.map((r) => ({ start: Date.parse(r.start_utc), end: Date.parse(r.end_utc) }))];
  // Meetings per day: our events in Google, plus fresh bookings Google may not list yet
  const perDay: Record<string, number> = {};
  const seen = new Set(own.map((e) => e.id));
  const add = (ms: number) => {
    const d = localDate(ms, cfg.timezone);
    perDay[d] = (perDay[d] ?? 0) + 1;
  };
  own.forEach((e) => add(e.start));
  local.filter((r) => !r.event_id || !seen.has(r.event_id)).forEach((r) => add(Date.parse(r.start_utc)));
  return { demo: cfg.demo, timezone: cfg.timezone, durations: cfg.durations, byDuration: freeSlots(cfg, busy, now, perDay) };
}

// ---------- validation ----------

// Deliberately simple, but without characters that never belong in a normal address (quotes, <>, commas)
export const EMAIL_RE = /^[^\s@<>"'(),;:\\]+@[^\s@<>"'(),;:\\]+\.[^\s@<>"'(),;:\\]+$/;

/**
 * Extra guests: an array, or text separated by commas, semicolons, spaces or new lines.
 * Lower-cased; duplicates and the visitor's / owner's own addresses are dropped.
 */
export function parseGuests(raw: unknown, skip: string[], max: number, t: Strings): { guests: string[]; error?: string } {
  let parts: string[];
  if (Array.isArray(raw)) parts = raw.map((x) => String(x ?? ''));
  else if (typeof raw === 'string') parts = [raw];
  else if (raw == null) parts = [];
  else return { guests: [], error: t.errGuestsList };
  const list = parts.join(' ').split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  const skipSet = new Set(skip.filter(Boolean).map((s) => s.toLowerCase()));
  const guests: string[] = [];
  for (const g of list) {
    if (g.length > 120 || !EMAIL_RE.test(g)) return { guests: [], error: fmt(t.errGuest, { g: g.slice(0, 60) }) };
    if (skipSet.has(g) || guests.includes(g)) continue;
    guests.push(g);
  }
  if (guests.length > max) return { guests: [], error: fmt(t.errGuestsMax, { max }) };
  return { guests };
}

const clean = (s: unknown, max: number) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

// ---------- owner notification ----------

const escHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function whenText(cfg: Config, t: Strings, start: number, end: number) {
  const day = new Intl.DateTimeFormat(t.locale, { timeZone: cfg.timezone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(start));
  const to = new Intl.DateTimeFormat(t.locale, { timeZone: cfg.timezone, hour: '2-digit', minute: '2-digit' }).format(new Date(end));
  return `${day} – ${to} (${cfg.timezone})`;
}

interface Booked { start: number; end: number; duration: number; name: string; email: string; note: string; guests: string[]; meet: string | null }

/** Emails the owner about a new booking. Never throws: a failed email must not fail the booking. */
export async function notifyOwner(env: Env, cfg: Config, b: Booked) {
  if (!env.NOTIFY_EMAIL || !cfg.notifyFrom || !cfg.notifyTo) return;
  const t = strings(cfg.lang);
  const when = whenText(cfg, t, b.start, b.end);
  const rows: [string, string][] = [
    [t.notifyWho, `${b.name} <${b.email}>`],
    [t.notifyWhen, when],
    [t.notifyDuration, durationText(t, b.duration)],
    [t.notifyMeet, b.meet ?? t.notifyNoMeet],
    ...(b.guests.length ? [[t.notifyGuests, b.guests.join(', ')] as [string, string]] : []),
    ...(b.note ? [[t.notifyNote, b.note] as [string, string]] : []),
  ];
  const text = t.notifyIntro + '\n\n' + rows.map(([k, v]) => `${k}: ${v}`).join('\n');
  const html =
    `<p>${escHtml(t.notifyIntro)}</p><table cellpadding="4" style="border-collapse:collapse;font-family:sans-serif">` +
    rows
      .map(([k, v]) => `<tr><td style="color:#666;vertical-align:top"><b>${escHtml(k)}</b></td><td>${k === t.notifyMeet && b.meet ? `<a href="${escHtml(b.meet)}">${escHtml(v)}</a>` : escHtml(v)}</td></tr>`)
      .join('') +
    '</table>';
  try {
    await env.NOTIFY_EMAIL.send({
      from: { email: cfg.notifyFrom, name: cfg.title },
      to: cfg.notifyTo,
      replyTo: b.email,
      subject: fmt(t.notifySubject, { name: b.name, when }),
      text,
      html,
    });
  } catch (e) {
    console.error('owner notification failed:', (e as { code?: string })?.code, String(e));
  }
}

// ---------- booking ----------

const MAX_BODY = 8_000; // bytes; a real booking is well under 2 KB

const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });

/** Handles POST /api/book. Origin, content type and the per-IP rate limit are checked by the caller. */
export async function book(env: Env, cfg: Config, req: Request, ip: string, waitUntil: (p: Promise<unknown>) => void): Promise<Response> {
  const t = strings(cfg.lang);

  let b: Record<string, unknown>;
  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY) return json({ ok: false, message: t.errBadRequest }, 413);
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
    b = parsed as Record<string, unknown>;
  } catch {
    return json({ ok: false, message: t.errBadRequest }, 400);
  }
  if (clean(b.website, 10)) return json({ ok: false, message: t.errBadRequest }, 400); // honeypot field
  const name = clean(b.name, 80);
  const email = clean(b.email, 120).toLowerCase();
  const note = clean(b.note, 500);
  if (name.length < 2) return json({ ok: false, message: t.errName }, 400);
  if (!EMAIL_RE.test(email)) return json({ ok: false, message: t.errEmail }, 400);
  const pg = parseGuests(b.guests, [email, cfg.calendarId, cfg.contactEmail, cfg.notifyTo], cfg.maxGuests, t);
  if (pg.error) return json({ ok: false, error: 'guests', message: pg.error }, 400);
  const guests = pg.guests;
  const start = Date.parse(clean(b.start, 40));
  if (!Number.isFinite(start)) return json({ ok: false, message: t.errBadTime }, 400);
  const duration = Number(b.duration ?? cfg.durations[0]);
  if (!cfg.durations.includes(duration)) return json({ ok: false, message: t.errBadDuration }, 400);
  const end = start + duration * 60_000;
  const startKey = new Date(start).toISOString();
  const endKey = new Date(end).toISOString();

  // Daily limit per email or IP
  try {
    const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM bookings WHERE (email = ?1 OR ip = ?2) AND created_at > datetime('now', '-1 day')`).bind(email, ip).first<{ n: number }>();
    if ((row?.n ?? 0) >= cfg.dailyLimit) return json({ ok: false, error: 'rate', message: t.errDaily }, 429);
  } catch (e) {
    console.error('daily limit check failed:', String(e));
    return json({ ok: false, message: t.errSave }, 500);
  }

  // Re-check right before saving: does the time still follow the rules and is it free?
  let fresh;
  try {
    fresh = await availability(env, cfg, true);
  } catch (e) {
    console.error(e);
    return json({ ok: false, message: t.errCalendar }, 503);
  }
  const day = localDate(start, cfg.timezone);
  if (!(fresh.byDuration[String(duration)]?.[day] ?? []).includes(startKey)) return json({ ok: false, error: 'taken', message: t.errTaken }, 409);

  // Claim every slot-step block the meeting covers; the primary keys reject overlaps atomically.
  const blocks: string[] = [];
  for (let x = start; x < end; x += cfg.slotStep * 60_000) blocks.push(new Date(x).toISOString());
  // Bookings older than FRESH_MINUTES are only kept as history. If the time is free again (checked just above,
  // against Google), their event was deleted or cancelled: drop them so they no longer hold the time.
  const marks = blocks.map((_, i) => `?${i + 1}`).join(',');
  const cleanup = cfg.demo
    ? []
    : [
        env.DB.prepare(
          `DELETE FROM bookings WHERE status IN ('booked', 'pending') AND created_at <= datetime('now', '-${FRESH_MINUTES} minutes') AND start_utc IN (SELECT booking_start FROM booking_blocks WHERE block_utc IN (${marks}))`,
        ).bind(...blocks),
        env.DB.prepare(`DELETE FROM booking_blocks WHERE booking_start NOT IN (SELECT start_utc FROM bookings)`),
      ];
  try {
    await env.DB.batch([
      ...cleanup,
      env.DB.prepare(`INSERT INTO bookings (start_utc, end_utc, duration_minutes, email, ip, status) VALUES (?1, ?2, ?3, ?4, ?5, 'pending')`).bind(startKey, endKey, duration, email, ip),
      ...blocks.map((bl) => env.DB.prepare(`INSERT INTO booking_blocks (block_utc, booking_start) VALUES (?1, ?2)`).bind(bl, startKey)),
    ]);
  } catch {
    return json({ ok: false, error: 'taken', message: t.errTaken }, 409);
  }

  if (cfg.demo) {
    await env.DB.prepare(`UPDATE bookings SET status = 'demo' WHERE start_utc = ?1`).bind(startKey).run();
    cache = null;
    return json({ ok: true, demo: true, start: startKey, end: endKey, duration, guests, meet: null });
  }

  let ev: { id: string; meet: string | null };
  try {
    ev = await googleCreate(env, cfg.calendarId, {
      start,
      end,
      timezone: cfg.timezone,
      summary: fmt(t.eventTitle, { name }),
      description: `${t.eventDescription}\n${t.name}: ${name}\n${t.email}: ${email}` + (note ? `\n${t.note}: ${note}` : ''),
      attendees: [{ email, displayName: name }, ...guests.map((g) => ({ email: g }))],
    });
  } catch (e) {
    console.error(e);
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM bookings WHERE start_utc = ?1 AND status = 'pending'`).bind(startKey),
      env.DB.prepare(`DELETE FROM booking_blocks WHERE booking_start = ?1`).bind(startKey),
    ]);
    return json({ ok: false, message: t.errSave }, 502);
  }
  // The meeting exists now; a failed status update must not turn it into an error for the visitor.
  try {
    await env.DB.prepare(`UPDATE bookings SET status = 'booked', event_id = ?2 WHERE start_utc = ?1`).bind(startKey, ev.id).run();
  } catch (e) {
    console.error('booking status update failed:', String(e));
  }
  cache = null;
  waitUntil(notifyOwner(env, cfg, { start, end, duration, name, email, note, guests, meet: ev.meet }));
  return json({ ok: true, demo: false, start: startKey, end: endKey, duration, guests, meet: ev.meet });
}
