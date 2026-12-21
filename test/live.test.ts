// Live mode (Google connected) against a fake Google API and an in-memory SQLite database.
// Covers what the e2e tests cannot reach without real credentials: token, free/busy, event creation,
// rollback when Google fails, cancelled meetings freeing their time, MAX_PER_DAY and the owner email.
import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { loadConfig, type Env } from '../src/config.ts';
import { availability, book } from '../src/booking.ts';
import { localDate } from '../src/time.ts';

// ---------- fake D1 on node:sqlite ----------

function fakeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8'));
  const stmt = (sql: string, args: unknown[] = []) => ({
    sql,
    args,
    bind: (...a: unknown[]) => stmt(sql, a),
    first: async <T>() => (db.prepare(sql).get(...(args as never[])) ?? null) as T | null,
    all: async <T>() => ({ results: db.prepare(sql).all(...(args as never[])) as T[] }),
    run: async () => {
      db.prepare(sql).run(...(args as never[]));
      return { success: true };
    },
  });
  return {
    sqlite: db,
    prepare: (sql: string) => stmt(sql),
    // D1 runs a batch as one transaction: all or nothing
    batch: async (list: ReturnType<typeof stmt>[]) => {
      db.exec('BEGIN');
      try {
        for (const s of list) db.prepare(s.sql).run(...(s.args as never[]));
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
      return [];
    },
  };
}

// ---------- fake Google ----------

type Ev = { id: string; start: string; end: string; body: Record<string, unknown> };
const google = {
  busy: [] as { start: string; end: string }[],
  events: [] as Ev[],
  failInsert: false,
  failFreeBusy: false,
  tokenCalls: 0,
  listCalls: [] as URL[],
  inserts: [] as { url: URL; body: Record<string, unknown> }[],
};

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input instanceof Request ? input.url : input));
  const ok = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
  if (url.href === 'https://oauth2.googleapis.com/token') {
    google.tokenCalls++;
    const p = new URLSearchParams(String(init?.body));
    assert.equal(p.get('grant_type'), 'refresh_token');
    assert.equal(p.get('refresh_token'), 'test-refresh');
    return ok({ access_token: 'test-access', expires_in: 3600 });
  }
  assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer test-access');
  if (url.pathname === '/calendar/v3/freeBusy') {
    if (google.failFreeBusy) return new Response('boom', { status: 500 });
    const b = JSON.parse(String(init?.body));
    return ok({ calendars: { [b.items[0].id]: { busy: google.busy } } });
  }
  if (url.pathname === '/calendar/v3/calendars/owner%40example.com/events' && init?.method === 'POST') {
    const body = JSON.parse(String(init.body));
    google.inserts.push({ url, body });
    if (google.failInsert) return new Response('quota', { status: 403 });
    const ev = { id: 'ev' + google.events.length, start: body.start.dateTime, end: body.end.dateTime, body };
    google.events.push(ev);
    google.busy.push({ start: ev.start, end: ev.end });
    return ok({ id: ev.id, hangoutLink: 'https://meet.google.com/abc-defg-hij' });
  }
  if (url.pathname === '/calendar/v3/calendars/owner%40example.com/events') {
    google.listCalls.push(url);
    // two pages, to check that paging is followed
    const items = google.events.map((e) => ({ id: e.id, start: { dateTime: e.start } }));
    const half = Math.ceil(items.length / 2);
    if (!url.searchParams.get('pageToken')) return ok({ items: items.slice(0, half), nextPageToken: items.length > half ? 'p2' : undefined });
    return ok({ items: items.slice(half) });
  }
  throw new Error('unexpected request: ' + url.href);
}) as typeof fetch;

// ---------- setup ----------

const VARS = {
  LANG: 'en',
  TIMEZONE: 'Europe/Istanbul',
  CALENDAR_ID: 'owner@example.com',
  WORK_START: '09:00',
  WORK_END: '17:00',
  WORKDAYS: '1,2,3,4,5',
  DURATIONS: '30,60',
  MIN_NOTICE_HOURS: '3',
  HORIZON_DAYS: '14',
  DAILY_LIMIT: '50',
  NOTIFY_FROM: 'booking@example.com',
  NOTIFY_TO: 'owner@example.com',
};
let db: ReturnType<typeof fakeD1>;
let sent: Record<string, unknown>[];
let pending: Promise<unknown>[];
let ipN = 0;

function makeEnv(extra: Record<string, string> = {}) {
  return {
    ...VARS,
    ...extra,
    DB: db,
    GOOGLE_CLIENT_ID: 'id',
    GOOGLE_CLIENT_SECRET: 'secret',
    GOOGLE_REFRESH_TOKEN: 'test-refresh',
    NOTIFY_EMAIL: { send: async (m: Record<string, unknown>) => void sent.push(m) },
  } as unknown as Env;
}

async function post(env: Env, body: Record<string, unknown>) {
  const req = new Request('https://book.example.com/api/book', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const res = await book(env, loadConfig(env), req, `10.1.0.${++ipN}`, (p) => void pending.push(p));
  await Promise.all(pending);
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}
const visitor = (start: string, extra: Record<string, unknown> = {}) => ({ name: 'Ada Lovelace', email: 'ada@example.com', start, duration: 30, ...extra });
const starts = (a: Awaited<ReturnType<typeof availability>>, dur = 30) => Object.values(a.byDuration[String(dur)]).flat().sort();

beforeEach(() => {
  db = fakeD1();
  sent = [];
  pending = [];
  Object.assign(google, { busy: [], events: [], failInsert: false, failFreeBusy: false, listCalls: [], inserts: [] });
});

// ---------- tests ----------

describe('live mode with Google', () => {
  test('busy times from Google are not offered; the access token is reused', async () => {
    const env = makeEnv();
    const cfg = loadConfig(env);
    assert.equal(cfg.demo, false);
    const free = starts(await availability(env, cfg, true));
    const target = free[5];
    google.busy.push({ start: target, end: new Date(Date.parse(target) + 60 * 60000).toISOString() });
    const after = starts(await availability(env, cfg, true));
    assert.ok(!after.includes(target));
    assert.ok(!after.includes(new Date(Date.parse(target) + 30 * 60000).toISOString()));
    assert.equal(after.length, free.length - 2);
    assert.equal(google.tokenCalls, 1, 'token cached between calls');
    assert.equal(google.listCalls.length, 0, 'events are only listed when MAX_PER_DAY is set');
  });

  test('a booking creates a Meet event with invitations and emails the owner', async () => {
    const env = makeEnv();
    const slot = starts(await availability(env, loadConfig(env), true))[0];
    const r = await post(env, visitor(slot, { guests: 'grace@example.com', note: 'Line 1\n<b>bold</b>' }));
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.demo, false);
    assert.equal(r.json.meet, 'https://meet.google.com/abc-defg-hij');

    const { url, body } = google.inserts[0];
    assert.equal(url.searchParams.get('sendUpdates'), 'all', 'Google emails the invitations');
    assert.equal(url.searchParams.get('conferenceDataVersion'), '1');
    assert.deepEqual(body.attendees, [{ email: 'ada@example.com', displayName: 'Ada Lovelace' }, { email: 'grace@example.com' }]);
    assert.deepEqual((body.extendedProperties as { private: unknown }).private, { randevu: '1' });
    assert.equal((body.start as { timeZone: string }).timeZone, 'Europe/Istanbul');
    assert.match(String(body.description), /<b>bold<\/b>/, 'plain text in Google; the calendar shows it as text');

    const row = db.sqlite.prepare('SELECT status, event_id FROM bookings').get() as { status: string; event_id: string };
    assert.deepEqual({ ...row }, { status: 'booked', event_id: 'ev0' });

    assert.equal(sent.length, 1);
    const m = sent[0] as { to: string; replyTo: string; subject: string; html: string; text: string };
    assert.equal(m.to, 'owner@example.com');
    assert.equal(m.replyTo, 'ada@example.com');
    assert.match(m.subject, /Ada Lovelace/);
    assert.ok(!m.subject.includes('\n'));
    assert.ok(m.html.includes('&lt;b&gt;bold&lt;/b&gt;') && !m.html.includes('<b>bold'), 'visitor text is escaped in the email');
    assert.ok(m.text.includes('https://meet.google.com/abc-defg-hij'));
  });

  test('when Google refuses the event, nothing is kept and the time stays free', async () => {
    const env = makeEnv();
    const slot = starts(await availability(env, loadConfig(env), true))[0];
    google.failInsert = true;
    const r = await post(env, visitor(slot));
    assert.equal(r.status, 502);
    assert.equal(sent.length, 0);
    assert.equal((db.sqlite.prepare('SELECT COUNT(*) n FROM bookings').get() as { n: number }).n, 0);
    assert.equal((db.sqlite.prepare('SELECT COUNT(*) n FROM booking_blocks').get() as { n: number }).n, 0);
    google.failInsert = false;
    assert.equal((await post(env, visitor(slot))).status, 200);
  });

  test('when Google cannot be read, booking is refused', async () => {
    const env = makeEnv();
    const slot = starts(await availability(env, loadConfig(env), true))[0];
    google.failFreeBusy = true;
    assert.equal((await post(env, visitor(slot))).status, 503);
    await assert.rejects(availability(env, loadConfig(env), true));
  });

  test('a fresh booking blocks its time even before Google lists it', async () => {
    const env = makeEnv();
    const slot = starts(await availability(env, loadConfig(env), true))[0];
    assert.equal((await post(env, visitor(slot))).status, 200);
    google.busy = []; // Google has not caught up yet
    assert.ok(!starts(await availability(env, loadConfig(env), true)).includes(slot));
    assert.equal((await post(env, visitor(slot, { email: 'other@example.com' }))).status, 409);
  });

  test('a cancelled meeting frees its time and can be booked again', async () => {
    const env = makeEnv();
    const slot = starts(await availability(env, loadConfig(env), true))[0];
    assert.equal((await post(env, visitor(slot))).status, 200);
    // 20 minutes later the owner deletes the event in Google
    db.sqlite.exec(`UPDATE bookings SET created_at = datetime('now', '-20 minutes')`);
    google.busy = [];
    google.events = [];
    assert.ok(starts(await availability(env, loadConfig(env), true)).includes(slot), 'time is free again');
    const r = await post(env, visitor(slot, { email: 'second@example.com' }));
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const rows = db.sqlite.prepare('SELECT email FROM bookings').all() as { email: string }[];
    assert.deepEqual(rows.map((x) => x.email), ['second@example.com'], 'the old row was cleaned up');
  });

  test('an old booking whose event still exists keeps blocking (Google is the source)', async () => {
    const env = makeEnv();
    const slot = starts(await availability(env, loadConfig(env), true))[0];
    assert.equal((await post(env, visitor(slot))).status, 200);
    db.sqlite.exec(`UPDATE bookings SET created_at = datetime('now', '-20 minutes')`);
    assert.equal((await post(env, visitor(slot, { email: 'second@example.com' }))).status, 409);
    assert.equal((db.sqlite.prepare('SELECT COUNT(*) n FROM bookings').get() as { n: number }).n, 1);
  });

  test('MAX_PER_DAY counts this page\'s events in Google, across pages', async () => {
    const env = makeEnv({ MAX_PER_DAY: '2' });
    const cfg = loadConfig(env);
    const a = await availability(env, cfg, true);
    const [day] = Object.keys(a.byDuration['30']);
    const daySlots = a.byDuration['30'][day];
    assert.equal((await post(env, visitor(daySlots[0]))).status, 200);
    assert.equal((await post(env, visitor(daySlots[4], { email: 'b@example.com' }))).status, 200);
    const list = google.listCalls.at(-1)!;
    assert.equal(list.searchParams.get('privateExtendedProperty'), 'randevu=1', 'only events made by this page are read');
    assert.equal(list.searchParams.get('fields'), 'items(id,start),nextPageToken', 'no titles or attendees are read');
    // the day is full now
    const after = await availability(env, cfg, true);
    assert.equal(after.byDuration['30'][day], undefined);
    assert.equal((await post(env, visitor(daySlots[8], { email: 'c@example.com' }))).status, 409);
    // and it also holds after the D1 rows stop counting (only Google knows about them then)
    db.sqlite.exec(`UPDATE bookings SET created_at = datetime('now', '-20 minutes')`);
    assert.equal((await availability(env, cfg, true)).byDuration['30'][day], undefined);
    assert.ok(google.listCalls.some((u) => u.searchParams.get('pageToken') === 'p2'), 'second page was read');
    assert.equal(localDate(Date.parse(daySlots[0]), cfg.timezone), day);
  });

  test('no owner email when notifications are not set up', async () => {
    const env = makeEnv({ NOTIFY_TO: '' });
    const slot = starts(await availability(env, loadConfig(env), true))[0];
    assert.equal((await post(env, visitor(slot))).status, 200);
    assert.equal(sent.length, 0);
  });
});
