/* MIXER relay: an optional helper server (a Cloudflare Worker) for catalog look-ups.
   The page sends Deezer look-ups made close together as one request; the relay asks Deezer for all of them at once and keeps
   search answers for a few hours. The page decides everything else, and goes to Deezer itself whenever the relay can't answer,
   so the site never depends on it.

   POST /dz  body {"p": ["/search?q=...&limit=25", "/track/3135556", ...]}  (at most MAX_BATCH paths, as text/plain)
   →  [{"s": status, "at": when Deezer answered (ms), "b": Deezer's answer as it came, or null}, ...] in the same order
   POST /catalog, /recordings  →  bounded lookups by digest, with no playlist or OAuth data
   GET /health  →  {"ok": true, "v": VERSION}

   Only Deezer's public catalog paths the page uses are relayed (PATH below); D1 holds a separate public ListenBrainz index.
   Deezer's preview links stop working about 15 minutes after Deezer hands them out, so answers that list songs (and so carry
   links) are kept 10 minutes, answers without songs (artists, genres, playlists found) 6 hours, and a song's own page
   (/track/<id>) never: the page asks for it when it needs a fresh link. Each answer says when Deezer gave it ("at"). */

import { lookup, hints, status, validQuery, ORDER } from "./catalog.js";
import { refresh } from "./recordings.js";
const VERSION = 3;
export const MAX_BATCH = 16;            /* free plan: 50 fetches and cache calls per request, so 16 × (look, fetch, keep) = 48 */
const KEEP_S = 6 * 3600, KEEP_SONGS_S = 600; /* how long an answer is kept: without songs, and with songs (their links end) */
const UPSTREAM_MS = 8000;
/* kept answers are filed under the relay's version, so a new version never serves what an older one kept */
export const cacheKey = p => `https://relay.cache/v${VERSION}/dz${p}`;

/* the Deezer paths the page asks for (app/catalog.js, Deezer), with nothing else in them */
const Q = "q=[^&#\\s]{1,200}", LIM = "limit=\\d{1,3}";
export const PATH = new RegExp("^/(?:" + [
  `search(?:/artist|/playlist)?\\?${Q}&${LIM}`,
  "track/\\d{1,15}", "track/isrc:[A-Za-z0-9]{12}",
  "artist/\\d{1,15}", `artist/\\d{1,15}/(?:top|related|radio)\\?${LIM}`,
  "genre", `chart/\\d{1,9}/tracks\\?${LIM}`, `playlist/\\d{1,15}/tracks\\?${LIM}`
].join("|") + ")$");
/* seconds an answer is kept: 0 for a song's page; 10 minutes for anything that lists songs; 6 hours for the rest */
export const keepFor = p => (/^\/track\/\d/.test(p) ? 0 : /^\/(?:search\?|track\/isrc:|artist\/\d+\/(?:top|radio)|chart\/|playlist\/\d+\/tracks)/.test(p) ? KEEP_SONGS_S : KEEP_S);

function allowedOrigin(origin, env) {
  if (!origin) return null;
  const list = String((env && env.ALLOW_ORIGINS) || "").split(",").map(s => s.trim()).filter(Boolean);
  for (const a of list) {
    if (a === origin) return origin;
    /* "http://localhost:*" style entries: any port on a local address, for running the page from a checkout */
    if (a.endsWith(":*") && origin.startsWith(a.slice(0, -1)) && /^\d{1,5}$/.test(origin.slice(a.length - 1))) return origin;
  }
  return null;
}
const cors = origin => ({ "access-control-allow-origin": origin, "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type", "access-control-max-age": "86400", vary: "Origin" });
const reply = (body, status, origin, extra) => new Response(body, { status, headers: Object.assign({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }, origin ? cors(origin) : {}, extra || {}) });

/* Deezer's answer as text, without reading it (the relay's time limit is a few milliseconds of work per request) */
const looksJSON = b => { const s = b.trimStart(), e = b.trimEnd(); return (s[0] === "{" && e[e.length - 1] === "}") || (s[0] === "[" && e[e.length - 1] === "]"); };
const isError = b => /^\s*\{\s*"error"\s*:/.test(b);

async function one(path, cache, now) {
  if (typeof path !== "string" || path.length > 320 || !PATH.test(path)) return { s: 400, at: now(), b: null };
  const key = cacheKey(path), ttl = keepFor(path), keep = ttl > 0 && cache;
  if (keep) {
    try { const hit = await cache.match(key); if (hit) { const b = await hit.text(); if (looksJSON(b)) return { s: 200, at: +hit.headers.get("x-at") || now(), b, hit: true }; } } catch {}
  }
  let r, b, at;
  try {
    r = await fetch("https://api.deezer.com" + path, { signal: AbortSignal.timeout(UPSTREAM_MS), headers: { accept: "application/json" } });
    b = await r.text(); at = now();
  } catch { return { s: 0, at: now(), b: null }; }
  if (!r.ok || !looksJSON(b)) return { s: r.ok ? 502 : r.status, at, b: null };
  if (keep && !isError(b)) {
    try { await cache.put(key, new Response(b, { headers: { "content-type": "application/json", "cache-control": `public, max-age=${ttl}`, "x-at": String(at) } })); } catch {}
  }
  return { s: 200, at, b };
}

export async function batch(paths, cache, now = Date.now) {
  const out = await Promise.all(paths.map(p => one(p, cache, now)));
  /* Deezer's answers go out as they came (already JSON): only the small wrapper is written here */
  return "[" + out.map(x => `{"s":${x.s | 0},"at":${Math.round(+x.at || 0)},"b":${x.b === null ? "null" : x.b}${x.hit ? ',"hit":1' : ""}}`).join(",") + "]";
}

async function readBody(request, max) {
  if (Number(request.headers.get("content-length")) > max || !request.body) throw Error("Body size");
  const reader = request.body.getReader(), decoder = new TextDecoder();
  let size = 0, text = "";
  for (;;) {
    const {done,value} = await reader.read();
    if (done) return JSON.parse(text + decoder.decode());
    if ((size += value.byteLength) > max) { reader.cancel().catch(() => {}); throw Error("Body size"); }
    text += decoder.decode(value,{stream:true});
  }
}
export default {
  async scheduled(controller, env) { await refresh(env, controller.scheduledTime); },
  async fetch(request, env, ctx) {
    const url = new URL(request.url), origin = allowedOrigin(request.headers.get("origin"), env);
    if (request.method === "OPTIONS") return origin ? new Response(null, { status: 204, headers: cors(origin) }) : new Response(null, { status: 403 });
    if (url.pathname === "/health") return reply(JSON.stringify({ ok: true, v: VERSION }), 200, origin);
    if (url.pathname === "/catalog/status" && request.method === "GET") {
      try { return reply(JSON.stringify(await status(env.CATALOG)), 200, origin); }
      catch { return reply('{"error":"catalog unavailable"}', 503, origin); }
    }
    if ((url.pathname === "/catalog" || url.pathname === "/recordings") && request.method === "POST") {
      if (!origin) return reply('{"error":"origin"}', 403, null);
      let data;
      try { data = await readBody(request,1024); } catch {}
      if (!validQuery(data)) return reply('{"error":"invalid query"}', 400, origin);
      try {
        const keys = data.keys;
        const rows = url.pathname === "/catalog" ? await lookup(env.CATALOG,keys) : await hints(env.CATALOG,keys);
        return reply(JSON.stringify({v:data.v, order:ORDER, keys, rows}), 200, origin);
      } catch { return reply('{"error":"catalog unavailable"}', 503, origin); }
    }
    if (url.pathname !== "/dz" || request.method !== "POST") return reply('{"error":"not found"}', 404, origin);
    if (!origin) return reply('{"error":"origin"}', 403, null);
    let paths;
    try { paths = (await readBody(request,8000)).p; } catch { return reply('{"error":"body"}', 400, origin); }
    if (!Array.isArray(paths) || !paths.length || paths.length > MAX_BATCH) return reply(`{"error":"1 to ${MAX_BATCH} paths"}`, 400, origin);
    const cache = typeof caches !== "undefined" ? caches.default : null;
    return reply(await batch(paths, cache), 200, origin);
  }
};
