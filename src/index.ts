// Worker entry: the page, two small JSON endpoints and the static files in /public.
//   GET  {BASE_PATH}/                  booking page
//   GET  {BASE_PATH}/api/availability  free times
//   POST {BASE_PATH}/api/book          make a booking
import { availability, book } from './booking.ts';
import { loadConfig, type Env } from './config.ts';
import { strings } from './i18n.ts';
import { bookingPage } from './page.ts';

const JSON_HEADERS = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };

function pageHeaders(embedOrigins: string[], nonce: string): Record<string, string> {
  // Which sites may show the page in an iframe (EMBED_ORIGINS). Default: only this site itself.
  const ancestors = embedOrigins.includes('*') ? '*' : ["'self'", ...embedOrigins].join(' ');
  const h: Record<string, string> = {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    // The page only talks to itself; the one inline script carries a per-response nonce.
    'content-security-policy': [
      "default-src 'none'",
      `script-src 'self' 'nonce-${nonce}'`,
      "style-src 'self' 'unsafe-inline'",
      "connect-src 'self'",
      "img-src 'self' data:",
      "form-action 'none'",
      "base-uri 'none'",
      `frame-ancestors ${ancestors}`,
    ].join('; '),
  };
  if (!embedOrigins.length) h['x-frame-options'] = 'SAMEORIGIN';
  return h;
}

function sameOrigin(req: Request, url: URL): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true; // not a browser cross-site request (browsers always send Origin on POST)
  try {
    return new URL(origin).host === url.host;
  } catch {
    return false; // e.g. "null" from sandboxed frames
  }
}

async function allowed(limiter: RateLimit | undefined, key: string): Promise<boolean> {
  if (!limiter) return true;
  return (await limiter.limit({ key })).success;
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const cfg = loadConfig(env);
    const url = new URL(req.url);
    const base = cfg.basePath;
    if (base && url.pathname === base) return Response.redirect(url.origin + base + '/' + url.search, 301);
    if (base && !url.pathname.startsWith(base + '/')) return new Response('Not found', { status: 404 });
    const path = url.pathname.slice(base.length) || '/';

    if (path === '/' && (req.method === 'GET' || req.method === 'HEAD')) {
      const nonce = crypto.randomUUID().replace(/-/g, '');
      return new Response(bookingPage(cfg, url.searchParams.has('embed'), nonce), { headers: pageHeaders(cfg.embedOrigins, nonce) });
    }

    const t = strings(cfg.lang);
    const ip = req.headers.get('cf-connecting-ip') ?? 'local';

    if (path === '/api/availability' && req.method === 'GET') {
      // Each uncached call reaches Google; keep one visitor from using up the API quota.
      if (!(await allowed(env.AVAILABILITY_LIMITER, `avail:${ip}`))) return Response.json({ error: 'rate', message: t.errRate }, { status: 429, headers: JSON_HEADERS });
      try {
        return Response.json(await availability(env, cfg), { headers: JSON_HEADERS });
      } catch (e) {
        console.error(e);
        return Response.json({ error: 'calendar', message: t.errCalendar }, { status: 503, headers: JSON_HEADERS });
      }
    }

    if (path === '/api/book' && req.method === 'POST') {
      // Only this site's own page may book: same origin and a JSON body (which a plain HTML form cannot send)
      const type = req.headers.get('content-type') ?? '';
      if (!sameOrigin(req, url) || !type.toLowerCase().startsWith('application/json')) {
        return Response.json({ ok: false, message: t.errBadRequest }, { status: 403, headers: JSON_HEADERS });
      }
      if (!(await allowed(env.BOOKING_LIMITER, `book:${ip}`))) return Response.json({ ok: false, error: 'rate', message: t.errRate }, { status: 429, headers: JSON_HEADERS });
      return book(env, cfg, req, ip, (p) => ctx.waitUntil(p));
    }

    // Static files (app.js, app.css, ...) live at the root of /public, served under BASE_PATH.
    if (req.method === 'GET' || req.method === 'HEAD') {
      const assetUrl = new URL(path + url.search, url.origin);
      const res = await env.ASSETS.fetch(new Request(assetUrl, req));
      if (res.status !== 404) return res;
    }
    return new Response('Not found', { status: 404 });
  },
} satisfies ExportedHandler<Env>;
