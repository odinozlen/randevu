// Google Calendar: read busy times (freeBusy) and create events with a Meet link.
// Needs an OAuth refresh token with the calendar.events and calendar.freebusy scopes (see docs/google-setup.md).
import type { Env } from './config.ts';

export type Interval = { start: number; end: number }; // ms

let cachedToken: { token: string; exp: number } | null = null;

async function accessToken(env: Env): Promise<string> {
  if (cachedToken && cachedToken.exp > Date.now() + 60_000) return cachedToken.token;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID!,
      client_secret: env.GOOGLE_CLIENT_SECRET!,
      refresh_token: env.GOOGLE_REFRESH_TOKEN!,
      grant_type: 'refresh_token',
    }),
  });
  if (!res.ok) {
    console.error('google token error:', res.status, (await res.text()).slice(0, 500));
    throw new Error('Google token request failed: ' + res.status);
  }
  const j = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = { token: j.access_token, exp: Date.now() + j.expires_in * 1000 };
  return j.access_token;
}

export async function googleBusy(env: Env, calendarId: string, from: number, to: number): Promise<Interval[]> {
  const token = await accessToken(env);
  const res = await fetch('https://www.googleapis.com/calendar/v3/freeBusy', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString(), items: [{ id: calendarId }] }),
  });
  if (!res.ok) {
    console.error('google freeBusy error:', res.status, (await res.text()).slice(0, 500));
    throw new Error('Google freeBusy failed: ' + res.status);
  }
  const j = (await res.json()) as { calendars: Record<string, { busy?: { start: string; end: string }[]; errors?: unknown[] }> };
  const cal = j.calendars[calendarId] ?? Object.values(j.calendars)[0];
  if (!cal || cal.errors?.length) {
    console.error('google calendar error:', JSON.stringify(j).slice(0, 500));
    throw new Error('Google calendar could not be read');
  }
  return (cal.busy ?? []).map((b) => ({ start: Date.parse(b.start), end: Date.parse(b.end) }));
}

export interface NewEvent {
  start: number;
  end: number;
  timezone: string;
  summary: string;
  description: string;
  attendees: { email: string; displayName?: string }[];
}

export async function googleCreate(env: Env, calendarId: string, e: NewEvent): Promise<{ id: string; meet: string | null }> {
  const token = await accessToken(env);
  const body = {
    summary: e.summary,
    description: e.description,
    start: { dateTime: new Date(e.start).toISOString(), timeZone: e.timezone },
    end: { dateTime: new Date(e.end).toISOString(), timeZone: e.timezone },
    attendees: e.attendees,
    conferenceData: { createRequest: { requestId: crypto.randomUUID(), conferenceSolutionKey: { type: 'hangoutsMeet' } } },
    reminders: { useDefault: true },
    // Marks events made by this page, so they can be counted (MAX_PER_DAY) without reading other events
    extendedProperties: { private: { randevu: '1' } },
  };
  const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?conferenceDataVersion=1&sendUpdates=all`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error('Google event insert failed: ' + res.status + ' ' + (await res.text()).slice(0, 300));
  const j = (await res.json()) as { id: string; hangoutLink?: string; conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] } };
  const meet = j.hangoutLink ?? j.conferenceData?.entryPoints?.find((x) => x.entryPointType === 'video')?.uri ?? null;
  return { id: j.id, meet };
}

/** Events this page created (tagged in googleCreate) between two moments. Only ids and times are requested. */
export async function googleOwnEvents(env: Env, calendarId: string, from: number, to: number): Promise<{ id: string; start: number }[]> {
  const token = await accessToken(env);
  const out: { id: string; start: number }[] = [];
  let page = '';
  do {
    const q = new URLSearchParams({
      privateExtendedProperty: 'randevu=1',
      singleEvents: 'true',
      timeMin: new Date(from).toISOString(),
      timeMax: new Date(to).toISOString(),
      maxResults: '250',
      fields: 'items(id,start),nextPageToken',
    });
    if (page) q.set('pageToken', page);
    const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?${q}`, { headers: { authorization: `Bearer ${token}` } });
    if (!res.ok) {
      console.error('google events.list error:', res.status, (await res.text()).slice(0, 500));
      throw new Error('Google events.list failed: ' + res.status);
    }
    const j = (await res.json()) as { items?: { id: string; start?: { dateTime?: string; date?: string } }[]; nextPageToken?: string };
    for (const e of j.items ?? []) {
      const s = Date.parse(e.start?.dateTime ?? e.start?.date ?? '');
      if (Number.isFinite(s)) out.push({ id: e.id, start: s });
    }
    page = j.nextPageToken ?? '';
  } while (page);
  return out;
}
