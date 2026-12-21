// All settings come from wrangler.jsonc "vars" (and secrets). Everything has a safe default,
// so a missing or broken value never stops the page from loading.
import { strings, type Lang } from './i18n.ts';

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  // Optional bindings
  BOOKING_LIMITER?: RateLimit;
  AVAILABILITY_LIMITER?: RateLimit;
  NOTIFY_EMAIL?: SendEmail;
  // Secrets (wrangler secret put ...). Without all three the page runs in demo mode.
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REFRESH_TOKEN?: string;
  // Plain settings (vars)
  [key: string]: unknown;
}

export interface Config {
  lang: Lang;
  basePath: string; // '' or '/book' (no trailing slash)
  title: string;
  hostName: string;
  meetingName: string;
  intro: string;
  contactEmail: string;
  calendarId: string;
  timezone: string;
  workStart: string; // HH:MM
  workEnd: string; // HH:MM
  workdays: number[]; // 0 = Sunday ... 6 = Saturday
  durations: number[]; // minutes
  slotStep: number; // minutes between possible start times
  minNoticeHours: number;
  horizonDays: number;
  maxGuests: number;
  dailyLimit: number;
  bufferMinutes: number; // free time kept before and after every busy time
  maxPerDay: number; // 0 = no limit; meetings booked through this page per day
  embedOrigins: string[]; // sites allowed to show the page in an iframe; ['*'] = any
  accentColor: string;
  notifyFrom: string;
  notifyTo: string;
  privacyUrl: string;
  demo: boolean;
}

const str = (v: unknown, d: string) => (typeof v === 'string' && v.trim() ? v.trim() : d);
const int = (v: unknown, d: number, min: number, max: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= min && n <= max ? n : d;
};
const list = (v: unknown, d: number[], min: number, max: number) => {
  const xs = String(v ?? '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number)
    .filter((n) => Number.isInteger(n) && n >= min && n <= max);
  return xs.length ? [...new Set(xs)].sort((a, b) => a - b) : d;
};
const hhmm = (v: unknown, d: string) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v ?? '').trim());
  if (!m || +m[1] > 24 || +m[2] > 59) return d;
  return m[1].padStart(2, '0') + ':' + m[2];
};
function validTz(tz: string) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function isDemo(env: Env): boolean {
  return !(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REFRESH_TOKEN);
}

export function loadConfig(env: Env): Config {
  const lang: Lang = env.LANG === 'tr' ? 'tr' : 'en';
  const tz = str(env.TIMEZONE, 'UTC');
  let base = str(env.BASE_PATH, '').replace(/\/+$/, '');
  if (base && !base.startsWith('/')) base = '/' + base;
  const workStart = hhmm(env.WORK_START, '09:00');
  let workEnd = hhmm(env.WORK_END, '17:00');
  if (workEnd <= workStart) workEnd = '17:00' > workStart ? '17:00' : '24:00';
  const accent = str(env.ACCENT_COLOR, '#ff374a');
  const t = strings(lang);
  return {
    lang,
    basePath: base,
    title: str(env.TITLE, t.defaultTitle),
    hostName: str(env.HOST_NAME, ''),
    meetingName: str(env.MEETING_NAME, t.defaultMeeting),
    intro: str(env.INTRO, t.defaultIntro),
    contactEmail: /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(str(env.CONTACT_EMAIL, '')) ? str(env.CONTACT_EMAIL, '') : '',
    calendarId: str(env.CALENDAR_ID, 'primary'),
    timezone: validTz(tz) ? tz : 'UTC',
    workStart,
    workEnd,
    workdays: list(env.WORKDAYS, [1, 2, 3, 4, 5], 0, 6),
    durations: list(env.DURATIONS, [30, 60], 5, 480),
    slotStep: int(env.SLOT_STEP, 30, 5, 240),
    minNoticeHours: int(env.MIN_NOTICE_HOURS, 3, 0, 24 * 30),
    horizonDays: int(env.HORIZON_DAYS, 14, 1, 90),
    maxGuests: int(env.MAX_GUESTS, 10, 0, 49),
    dailyLimit: int(env.DAILY_LIMIT, 3, 1, 100),
    bufferMinutes: int(env.BUFFER_MINUTES, 0, 0, 240),
    maxPerDay: int(env.MAX_PER_DAY, 0, 0, 100),
    embedOrigins: String(env.EMBED_ORIGINS ?? '')
      .split(/[\s,]+/)
      .map((o) => o.trim().replace(/\/+$/, ''))
      .filter((o) => o === '*' || /^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(o)),
    accentColor: /^#[0-9a-fA-F]{3,8}$/.test(accent) ? accent : '#ff374a',
    notifyFrom: str(env.NOTIFY_FROM, ''),
    notifyTo: str(env.NOTIFY_TO, ''),
    privacyUrl: /^(https?:\/\/|\/)/i.test(str(env.PRIVACY_URL, '')) ? str(env.PRIVACY_URL, '') : '', // no javascript: links
    demo: isDemo(env),
  };
}
