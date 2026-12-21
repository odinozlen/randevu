import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freeSlots, parseGuests } from '../src/booking.ts';
import { loadConfig, type Env } from '../src/config.ts';
import { strings } from '../src/i18n.ts';
import { localDate, zonedToUtc } from '../src/time.ts';

const env = (vars: Record<string, string>) => vars as unknown as Env;
const t = strings('en');

test('zonedToUtc handles time zones and DST', () => {
  assert.equal(new Date(zonedToUtc('2027-01-04', '10:00', 'Asia/Jakarta')).toISOString(), '2027-01-04T03:00:00.000Z');
  // London: winter UTC+0, summer UTC+1 (DST starts 28 March 2027)
  assert.equal(new Date(zonedToUtc('2027-03-27', '09:00', 'Europe/London')).toISOString(), '2027-03-27T09:00:00.000Z');
  assert.equal(new Date(zonedToUtc('2027-03-29', '09:00', 'Europe/London')).toISOString(), '2027-03-29T08:00:00.000Z');
  assert.equal(localDate(Date.parse('2027-01-04T20:00:00Z'), 'Asia/Jakarta'), '2027-01-05');
});

test('config falls back to safe defaults', () => {
  const c = loadConfig(env({ TIMEZONE: 'Not/AZone', WORK_START: '25:99', DURATIONS: 'abc', WORKDAYS: '9', ACCENT_COLOR: 'red;}', BASE_PATH: 'book/' }));
  assert.equal(c.timezone, 'UTC');
  assert.equal(c.workStart, '09:00');
  assert.deepEqual(c.durations, [30, 60]);
  assert.deepEqual(c.workdays, [1, 2, 3, 4, 5]);
  assert.equal(c.accentColor, '#ff374a');
  assert.equal(c.basePath, '/book');
  assert.equal(c.demo, true);
});

test('free slots follow hours, notice, duration and busy times', () => {
  const cfg = loadConfig(env({ TIMEZONE: 'Asia/Jakarta', WORK_START: '10:00', WORK_END: '17:00', WORKDAYS: '0,1,2,3,4,5,6', DURATIONS: '30,60', HORIZON_DAYS: '2', MIN_NOTICE_HOURS: '3' }));
  const now = Date.parse('2027-01-04T05:00:00Z'); // 12:00 Jakarta → earliest 15:00
  const busy = [{ start: Date.parse('2027-01-05T03:30:00Z'), end: Date.parse('2027-01-05T04:00:00Z') }]; // 10:30–11:00 on the 5th
  const s = freeSlots(cfg, busy, now);
  assert.deepEqual(s['30']['2027-01-04'], ['2027-01-04T08:00:00.000Z', '2027-01-04T08:30:00.000Z', '2027-01-04T09:00:00.000Z', '2027-01-04T09:30:00.000Z']);
  assert.equal(s['60']['2027-01-04'].at(-1), '2027-01-04T09:00:00.000Z'); // 16:00–17:00 is the last hour
  assert.equal(s['30']['2027-01-05'].length, 13); // 14 half hours minus the busy one
  assert.ok(!s['60']['2027-01-05'].includes('2027-01-05T03:00:00.000Z')); // 10:00–11:00 overlaps 10:30
  assert.ok(!s['30']['2027-01-05'].includes('2027-01-05T03:30:00.000Z'));
});

test('workdays are respected', () => {
  const cfg = loadConfig(env({ TIMEZONE: 'UTC', WORKDAYS: '1,2,3,4,5', HORIZON_DAYS: '7', MIN_NOTICE_HOURS: '0' }));
  const s = freeSlots(cfg, [], Date.parse('2027-01-01T00:00:00Z')); // a Friday
  assert.deepEqual(Object.keys(s['30']), ['2027-01-01', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08']);
});

test('guest parsing', () => {
  assert.deepEqual(parseGuests('A@x.com, b@y.com;\na@x.com me@me.com', ['me@me.com'], 10, t), { guests: ['a@x.com', 'b@y.com'] });
  assert.match(parseGuests('ok@x.com bad', [], 10, t).error!, /bad/);
  assert.match(parseGuests(['a@x.com', 'b@x.com', 'c@x.com'], [], 2, t).error!, /2/);
  assert.equal(parseGuests({}, [], 10, t).error, t.errGuestsList);
  assert.deepEqual(parseGuests(undefined, [], 10, t), { guests: [] });
});

test('buffer keeps free time around busy times', () => {
  const cfg = loadConfig(env({ TIMEZONE: 'UTC', WORK_START: '09:00', WORK_END: '12:00', WORKDAYS: '0,1,2,3,4,5,6', DURATIONS: '30', HORIZON_DAYS: '1', MIN_NOTICE_HOURS: '0', BUFFER_MINUTES: '15' }));
  const busy = [{ start: Date.parse('2027-01-05T10:00:00Z'), end: Date.parse('2027-01-05T10:30:00Z') }];
  const s = freeSlots(cfg, busy, Date.parse('2027-01-04T12:00:00Z'))['30']['2027-01-05'].map((x) => x.slice(11, 16));
  assert.deepEqual(s, ['09:00', '11:00', '11:30']); // 09:30 ends too close, 10:30 starts too close
});

test('max per day hides full days', () => {
  const cfg = loadConfig(env({ TIMEZONE: 'UTC', WORKDAYS: '0,1,2,3,4,5,6', HORIZON_DAYS: '2', MIN_NOTICE_HOURS: '0', MAX_PER_DAY: '2' }));
  const s = freeSlots(cfg, [], Date.parse('2027-01-04T00:00:00Z'), { '2027-01-05': 2, '2027-01-06': 1 });
  assert.deepEqual(Object.keys(s['30']), ['2027-01-04', '2027-01-06']);
});

test('embed origins are validated', () => {
  assert.deepEqual(loadConfig(env({ EMBED_ORIGINS: 'https://a.com/, http://localhost:8080 javascript:x *' })).embedOrigins, ['https://a.com', 'http://localhost:8080', '*']);
});
