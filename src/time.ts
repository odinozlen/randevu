// Time zone helpers built only on Intl, so they run anywhere (Workers, Node, browsers).

function parts(ms: number, tz: string) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const o: Record<string, string> = {};
  for (const p of f.formatToParts(new Date(ms))) o[p.type] = p.value;
  return o;
}

/** Local date + time in a time zone → UTC milliseconds. Handles DST shifts. */
export function zonedToUtc(date: string, time: string, tz: string): number {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let ms = guess;
  // Two passes settle the offset even right next to a DST change.
  for (let i = 0; i < 2; i++) {
    const p = parts(ms, tz);
    const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
    ms += guess - asUtc;
  }
  return ms;
}

/** YYYY-MM-DD of a moment in a time zone. */
export function localDate(ms: number, tz: string): string {
  const p = parts(ms, tz);
  return `${p.year}-${p.month}-${p.day}`;
}

export const weekday = (date: string) => new Date(date + 'T12:00:00Z').getUTCDay();
export const addDays = (date: string, n: number) => new Date(Date.parse(date + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
export const toMin = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
export const toHM = (m: number) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
