// End-to-end tests against a real local Worker (wrangler dev, demo mode, fresh database).
// Run: npm run test:e2e
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig, type Env } from '../src/config.ts';
import { localDate, toMin, weekday } from '../src/time.ts';

const PORT = 8700 + Math.floor(Math.random() * 200);
const BASE = `http://127.0.0.1:${PORT}`;
const VARS: Record<string, string> = {
  TIMEZONE: 'Europe/Istanbul',
  WORK_START: '09:00',
  WORK_END: '17:00',
  WORKDAYS: '1,2,3,4,5',
  DURATIONS: '30,60',
  MIN_NOTICE_HOURS: '3',
  HORIZON_DAYS: '14',
  DAILY_LIMIT: '3',
  MAX_GUESTS: '3',
  CONTACT_EMAIL: 'host@example.com',
  // Hostile values: must be escaped or dropped, never break the page
  INTRO: '<img src=x onerror=alert(1)>',
  PRIVACY_URL: 'javascript:alert(1)',
  ACCENT_COLOR: 'red;}</style><script>alert(1)</script>',
};
const cfg = loadConfig(VARS as unknown as Env);

let server: ChildProcess;
let dir: string;
let ipCounter = 0;
const freshIp = () => `10.0.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`;

async function waitForServer() {
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(BASE + '/app.css')).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('wrangler dev did not start');
}

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'randevu-e2e-'));
  execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', dir], { stdio: 'ignore' });
  const varArgs = Object.entries(VARS).flatMap(([k, v]) => ['--var', `${k}:${v}`]);
  server = spawn('npx', ['wrangler', 'dev', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', dir, ...varArgs], { stdio: 'ignore', detached: true });
  await waitForServer();
});

after(() => {
  if (server?.pid) {
    try {
      process.kill(-server.pid, 'SIGTERM'); // the whole process group (npx → wrangler → workerd)
    } catch {}
  }
  rmSync(dir, { recursive: true, force: true });
});

type Avail = { demo: boolean; timezone: string; durations: number[]; byDuration: Record<string, Record<string, string[]>> };
const getAvail = async (): Promise<Avail> => (await fetch(BASE + '/api/availability', { headers: { 'cf-connecting-ip': freshIp() } })).json() as Promise<Avail>;

function book(body: unknown, opts: { ip?: string; headers?: Record<string, string>; raw?: string } = {}) {
  return fetch(BASE + '/api/book', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': opts.ip ?? freshIp(), ...opts.headers },
    body: opts.raw ?? JSON.stringify(body),
  });
}
const visitor = (start: string, extra: Record<string, unknown> = {}) => ({ name: 'Test Person', email: `p${++ipCounter}@example.com`, start, duration: 30, ...extra });

/** Free 30-minute starts, flattened and sorted. */
async function freeStarts(duration = 30) {
  const a = await getAvail();
  return Object.values(a.byDuration[String(duration)]).flat().sort();
}

describe('page and static files', () => {
  test('booking page has strict security headers', async () => {
    const r = await fetch(BASE + '/');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type')!, /text\/html/);
    assert.equal(r.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    const csp = r.headers.get('content-security-policy')!;
    for (const part of ["default-src 'none'", "frame-ancestors 'self'", "connect-src 'self'", "form-action 'none'"]) assert.ok(csp.includes(part), part);
    const nonce = /'nonce-([a-f0-9]+)'/.exec(csp)?.[1];
    assert.ok(nonce && nonce.length >= 32);
    const html = await r.text();
    assert.ok(html.includes(`<script nonce="${nonce}">`), 'inline script carries the nonce');
    assert.equal((await fetch(BASE + '/')).headers.get('content-security-policy')!.includes(nonce!), false, 'nonce changes per response');
  });

  test('hostile settings are escaped or dropped', async () => {
    const html = await (await fetch(BASE + '/')).text();
    assert.ok(!html.includes('<img src=x'), 'INTRO is escaped');
    assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
    assert.ok(!html.includes('javascript:'), 'javascript: privacy link dropped');
    assert.ok(!html.includes('<script>alert(1)'), 'bad accent colour dropped');
    assert.ok(html.includes('--rv-accent:#ff374a'));
    // Only same-site resources are loaded
    const srcs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]).filter((u) => !u.startsWith('mailto:'));
    for (const u of srcs) assert.ok(u.startsWith('/'), `external resource: ${u}`);
  });

  test('embed mode hides the title', async () => {
    const html = await (await fetch(BASE + '/?embed=1')).text();
    assert.ok(html.includes('class="rv-embedded"'));
    assert.ok(!html.includes('<h1'));
  });

  test('static files and unknown paths', async () => {
    for (const [p, type] of [['/app.js', 'javascript'], ['/app.css', 'css'], ['/embed.js', 'javascript']]) {
      const r = await fetch(BASE + p);
      assert.equal(r.status, 200, p);
      assert.match(r.headers.get('content-type')!, new RegExp(type));
    }
    assert.equal((await fetch(BASE + '/nope')).status, 404);
    assert.equal((await fetch(BASE + '/api/book')).status, 404, 'GET on the booking endpoint');
    assert.equal((await fetch(BASE + '/../wrangler.jsonc')).status, 404);
    assert.equal((await fetch(BASE + '/src/index.ts')).status, 404);
  });
});

describe('availability', () => {
  test('every free time follows the rules', async () => {
    const a = await getAvail();
    assert.equal(a.demo, true);
    assert.deepEqual(a.durations, [30, 60]);
    const now = Date.now();
    const lastDay = localDate(now + (cfg.horizonDays + 1) * 86400000, cfg.timezone);
    let count = 0;
    for (const dur of [30, 60]) {
      for (const [day, starts] of Object.entries(a.byDuration[String(dur)])) {
        assert.ok(cfg.workdays.includes(weekday(day)), `${day} is a workday`);
        assert.ok(day <= lastDay, `${day} inside the horizon`);
        for (const iso of starts) {
          const s = Date.parse(iso);
          count++;
          assert.equal(localDate(s, cfg.timezone), day);
          assert.ok(s >= now + cfg.minNoticeHours * 3600000 - 60000, 'minimum notice');
          const hm = new Intl.DateTimeFormat('en-GB', { timeZone: cfg.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(s);
          assert.ok(toMin(hm) >= toMin(cfg.workStart) && toMin(hm) + dur <= toMin(cfg.workEnd), `${iso} (${hm}) inside working hours for ${dur} min`);
          assert.equal(toMin(hm) % cfg.slotStep, 0);
        }
      }
    }
    assert.ok(count > 50, 'plenty of free times');
  });
});

describe('booking: rejected requests', () => {
  let slot: string;
  before(async () => {
    slot = (await freeStarts())[0];
  });

  test('only same-origin JSON is accepted', async () => {
    assert.equal((await book(visitor(slot), { headers: { 'content-type': 'text/plain' } })).status, 403);
    assert.equal((await book(visitor(slot), { headers: { origin: 'https://evil.example' } })).status, 403);
    assert.equal((await book(visitor(slot), { headers: { origin: 'null' } })).status, 403);
    assert.notEqual((await book(visitor('x'), { headers: { origin: BASE } })).status, 403, 'own origin is fine');
  });

  test('malformed bodies', async () => {
    for (const raw of ['not json', 'null', '[]', '"text"', '42']) assert.equal((await book(null, { raw })).status, 400, raw);
    assert.equal((await book(null, { raw: JSON.stringify({ ...visitor(slot), note: 'x'.repeat(9000) }) })).status, 413);
  });

  test('field validation', async () => {
    const cases: [Record<string, unknown>, number, RegExp?][] = [
      [{ website: 'http://spam' }, 400], // honeypot
      [{ name: 'A' }, 400, /name/i],
      [{ email: 'no-at-sign' }, 400, /email/i],
      [{ email: 'a"b@example.com' }, 400, /email/i],
      [{ email: 'a@b@c.com' }, 400, /email/i],
      [{ guests: 'ok@example.com, broken' }, 400, /broken/],
      [{ guests: ['a@x.com', 'b@x.com', 'c@x.com', 'd@x.com'] }, 400, /3/],
      [{ guests: { a: 1 } }, 400],
      [{ duration: 45 }, 400],
      [{ duration: '30; DROP TABLE bookings' }, 400],
      [{ start: 'yesterday' }, 400],
    ];
    for (const [extra, status, msg] of cases) {
      const r = await book(visitor(slot, extra));
      assert.equal(r.status, status, JSON.stringify(extra));
      if (msg) assert.match(((await r.json()) as { message: string }).message, msg);
    }
  });

  test('times outside the rules are refused', async () => {
    const s = Date.parse(slot);
    const off = [
      new Date(s + 10 * 60000).toISOString(), // not on the 30-minute grid
      new Date(Date.now() + 60 * 60000).toISOString(), // inside minimum notice
      new Date(Date.now() - 86400000).toISOString(), // past
      new Date(Date.now() + 60 * 86400000).toISOString(), // beyond the horizon
      '2030-01-05T10:00:00.000Z', // a Saturday
    ];
    for (const start of off) assert.equal((await book(visitor(start))).status, 409, start);
  });
});

describe('booking: success, overlap and races', () => {
  test('a booking blocks its time for every duration, guests are cleaned', async () => {
    const starts = await freeStarts();
    // pick a start that also allows a 60-minute meeting
    const free60 = new Set(await freeStarts(60));
    const slot = starts.find((s) => free60.has(s))!;
    const email = 'Owner.Case@Example.com';
    const r = await book(visitor(slot, { email, duration: 60, guests: 'g1@example.com\nG1@example.com; owner.case@example.com host@example.com', note: '<b>hi</b>' }));
    assert.equal(r.status, 200);
    const j = (await r.json()) as { ok: boolean; demo: boolean; start: string; end: string; guests: string[] };
    assert.equal(j.ok, true);
    assert.equal(j.demo, true);
    assert.equal(j.start, slot);
    assert.equal(Date.parse(j.end) - Date.parse(j.start), 3600000);
    assert.deepEqual(j.guests, ['g1@example.com'], 'duplicates, the visitor and the host are removed');

    const half = new Date(Date.parse(slot) + 30 * 60000).toISOString();
    const before30 = new Date(Date.parse(slot) - 30 * 60000).toISOString();
    const after30 = await freeStarts(30);
    const after60 = await freeStarts(60);
    assert.ok(!after30.includes(slot) && !after30.includes(half), 'both half hours are taken');
    assert.ok(!after60.includes(before30) && !after60.includes(half), 'overlapping hours are taken');

    assert.equal((await book(visitor(slot))).status, 409, 'same start');
    assert.equal((await book(visitor(half))).status, 409, 'second half');
    assert.equal((await book(visitor(before30, { duration: 60 }))).status, 409, 'overlapping hour');
  });

  test('ten simultaneous requests for one time: exactly one wins', async () => {
    const slot = (await freeStarts())[3];
    const results = await Promise.all(Array.from({ length: 10 }, () => book(visitor(slot)).then((r) => r.status)));
    assert.equal(results.filter((s) => s === 200).length, 1, `statuses: ${results}`);
    assert.equal(results.filter((s) => s === 409).length, 9);
  });

  test('overlapping 30 and 60 minute requests at the same moment: one wins', async () => {
    const free60 = await freeStarts(60);
    const slot = free60[free60.length - 3];
    const half = new Date(Date.parse(slot) + 30 * 60000).toISOString();
    const results = await Promise.all([book(visitor(slot, { duration: 60 })), book(visitor(half)), book(visitor(half)), book(visitor(slot, { duration: 60 }))].map((p) => p.then((r) => r.status)));
    assert.equal(results.filter((s) => s === 200).length, 1, `statuses: ${results}`);
  });
});

describe('limits', () => {
  test('daily limit per email (and per IP)', async () => {
    const starts = await freeStarts();
    const email = 'busy@example.com';
    const picks = [starts[10], starts[20], starts[30], starts[40]];
    const statuses = [];
    for (const s of picks) statuses.push((await book(visitor(s, { email }))).status);
    assert.deepEqual(statuses, [200, 200, 200, 429]);
    const ip = freshIp();
    const byIp = [];
    for (const s of [starts[50], starts[60], starts[70], starts[80]]) byIp.push((await book(visitor(s), { ip })).status);
    assert.deepEqual(byIp, [200, 200, 200, 429]);
  });

  test('per-IP rate limit on booking attempts', async () => {
    const ip = freshIp();
    const statuses = [];
    for (let i = 0; i < 6; i++) statuses.push((await book({}, { ip })).status);
    assert.deepEqual(statuses, [400, 400, 400, 400, 400, 429]);
  });

  test('per-IP rate limit on availability', async () => {
    const ip = '10.9.9.9';
    const statuses = await Promise.all(Array.from({ length: 65 }, () => fetch(BASE + '/api/availability', { headers: { 'cf-connecting-ip': ip } }).then((r) => r.status)));
    assert.ok(statuses.filter((s) => s === 200).length <= 60);
    assert.ok(statuses.includes(429));
  });
});
