// gOviedo live-times relay for a computer on a home connection.
// TUA's bot protection (Imperva) now answers data-centre IPs, Cloudflare Workers included,
// with a JavaScript challenge page instead of data, but still answers home connections with
// JSON. Run this on an always-on machine at home (a Raspberry Pi, a NAS, an old laptop) and
// publish it with a tunnel (see README.md). No dependencies; needs Node 18 or newer.
//
//   node relay/home-relay.mjs            (PORT defaults to 8787)
//
// Same API as the Worker: GET /estimaciones/<stop number>. Answers carry "fetchedAt" (ms);
// when TUA fails, the last good answer for that stop is returned with "stale": true for up to
// STALE_SECONDS.
import { createServer } from 'node:http';

const PORT = Number(process.env.PORT || 8787);
const TUA = process.env.TUA_BASE || 'https://www.tua.es/rest/estimaciones/';
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || 'https://nfmohit.github.io,http://localhost:8080').split(',');
const FRESH_SECONDS = 15;
const STALE_SECONDS = 120;
const MAX_CACHED_STOPS = 2000;

const cache = new Map(); // stop -> body (with fetchedAt)
const inflight = new Map(); // stop -> Promise, so a burst of requests makes one call to TUA

async function fromTua(stop) {
  let lastStatus = 0;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await new Promise(r => setTimeout(r, 400));
    try {
      const r = await fetch(TUA + stop, {
        headers: { accept: 'application/json', 'user-agent': 'gOviedo/0.1 (trip planner; https://github.com/nfmohit/goviedo)' },
        signal: AbortSignal.timeout(8000),
      });
      lastStatus = r.status;
      const text = await r.text();
      if (text.includes('_Incapsula_Resource')) { lastStatus = 'challenge'; continue; }
      const body = JSON.parse(text);
      body.fetchedAt = Date.now();
      if (cache.size >= MAX_CACHED_STOPS) cache.delete(cache.keys().next().value);
      cache.set(stop, body);
      return body;
    } catch { /* not JSON, timeout or network error: retry */ }
  }
  const err = new Error('TUA did not return live data');
  err.status = lastStatus;
  throw err;
}

createServer(async (req, res) => {
  const origin = req.headers.origin || '';
  const headers = {
    'access-control-allow-origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'access-control-allow-methods': 'GET, OPTIONS',
    vary: 'origin',
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  };
  const send = (status, obj) => { res.writeHead(status, headers); res.end(JSON.stringify(obj)); };
  if (req.method === 'OPTIONS') { res.writeHead(204, headers); return res.end(); }

  const path = new URL(req.url, 'http://x').pathname;
  if (path === '/health') return send(200, { ok: true });
  const m = path.match(/^\/estimaciones\/(\d{1,6})$/);
  if (req.method !== 'GET' || !m) return send(404, { error: 'use /estimaciones/<stop number>' });
  const stop = m[1];

  const cached = cache.get(stop);
  const age = cached ? (Date.now() - cached.fetchedAt) / 1000 : Infinity;
  if (age < FRESH_SECONDS) return send(200, cached);

  if (!inflight.has(stop)) inflight.set(stop, fromTua(stop).finally(() => inflight.delete(stop)));
  try {
    send(200, await inflight.get(stop));
  } catch (e) {
    if (age < STALE_SECONDS) return send(200, { ...cached, stale: true });
    console.warn(new Date().toISOString(), `stop ${stop}: TUA failed (${e.status})`);
    send(502, { error: e.message, status: e.status });
  }
}).listen(PORT, () => console.log(`gOviedo home relay on http://localhost:${PORT}/estimaciones/5019`));
