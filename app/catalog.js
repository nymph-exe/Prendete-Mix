/* MIXER — catalog sources (Lucida-style: each source has its own transport and parser,
   all produce one Track shape). Works in the browser (Deezer via JSONP) and in Node (fetch) for tests.
   Track: {id, dz?, it?, t, a ('A; B'), aid[], al, y, isrc, ex, exp ('explicit'|'clean'|''), dur, rank, cov, prev, prevAt, link, sp, f?} */
(function (G) {
"use strict";
const Core = G.Core || (typeof require !== "undefined" ? require("./core.js") : null);
const BROWSER = typeof document !== "undefined";
/* lookups worth remembering between visits (song languages, first-release years, ListenBrainz song IDs): kept in this
   browser's storage, newest first, so a second run on the same kind of music skips most of the waiting */
function memo(key, max = 6000) {
  const ls = BROWSER && G.localStorage; let m = null, tm = null;
  const load = () => { if (m) return m; m = new Map(); try { const j = ls && JSON.parse(ls.getItem(key) || "null"); if (Array.isArray(j)) for (const [k, v] of j) m.set(k, v); } catch {} return m; };
  const save = () => { if (!ls || tm) return; tm = setTimeout(() => { tm = null; try { ls.setItem(key, JSON.stringify([...m].slice(-max))); } catch {} }, 2500); };
  return { get: k => load().get(k), set: (k, v) => { load().delete(k); load().set(k, v); save(); } };
}
/* "-2": languages found by franc; the word-list answers stored before it are dropped */
/* recording IDs by the song's own catalog ID ("dz:…"); the first version also cached throwaway batch keys ("s0"), so it's left behind */
const LANGS = memo("mixer-langs-2"), YEARS = memo("mixer-years"), MBIDS = memo("mixer-mbids-2");
const realId = id => typeof id === "string" && /^[a-z]+:./.test(id);
try { if (BROWSER && G.localStorage) G.localStorage.removeItem("mixer-mbids"); } catch {}
/* lyric themes per song (app/themes.js): 9 numbers 0–99 in Themes.KEYS order, then how the song treats them (graphic level 0–3,
   or -1 unknown; seven tone markers and "you"/"me" per 100 words, ×10); 0 = looked up, nothing to read */
const THEMES = memo("mixer-themes-2", 5000);
const TRK = ["laugh", "tease", "insult", "threat", "boast", "tender", "vulnerable"];
const Th = () => G.Themes || (typeof require !== "undefined" ? (() => { try { return require("./themes.js"); } catch { return null; } })() : null);
const packTh = (v, r) => (v ? [...Th().KEYS.map(k => Math.round(100 * (v[k] || 0))), r ? r.graphic : -1, ...TRK.map(k => (r ? Math.round(10 * (r.marks[k] || 0)) : 0)), r ? Math.round(10 * r.you) : 0, r ? Math.round(10 * r.me) : 0] : 0);
const unpackTh = a => (Array.isArray(a) ? Object.fromEntries(Th().KEYS.map((k, i) => [k, (a[i] || 0) / 100])) : null);
const unpackTr = a => (Array.isArray(a) && a.length >= 19 && a[9] >= 0 ? { graphic: a[9], marks: Object.fromEntries(TRK.map((k, i) => [k, (a[10 + i] || 0) / 10])), you: (a[17] || 0) / 10, me: (a[18] || 0) / 10 } : null);
const sleep = Core.sleep;
const https = u => (typeof u === "string" && /^https:\/\//.test(u) ? u : null);
function pacer(perSec) { let next = 0; const gap = 1000 / perSec; return async fn => { const now = Date.now(); const at = Math.max(now, next); next = at + gap; if (at > now) await sleep(at - now); return fn(); }; }
function limiter(perSec) { let q = Promise.resolve(), last = 0; const gap = 1000 / perSec; return fn => { const p = q.then(async () => { const w = last + gap - Date.now(); if (w > 0) await sleep(w); last = Date.now(); return fn(); }); q = p.catch(() => {}); return p; }; }
async function getJSON(url, opt = {}, timeout = 15000) {
  const ac = typeof AbortController !== "undefined" ? new AbortController() : null; const t = ac && setTimeout(() => ac.abort(), timeout);
  try { const r = await fetch(url, Object.assign({ signal: ac && ac.signal }, opt)); if (!r.ok) { const e = new Error(url.split("?")[0] + " " + r.status); e.status = r.status; e.retryAfter = +(r.headers.get("retry-after") || 0); throw e; } return await r.json(); }
  finally { if (t) clearTimeout(t); }
}
const SETTINGS = { country: "us" };
/* Apple Music stores to search: the US first (the default), then A to Z. A saved store that isn't one of them (Puerto Rico was offered
   before, but Apple answers 400 for it) searches the US store */
const STORES = [["us", "United States"], ["ar", "Argentina"], ["au", "Australia"], ["bo", "Bolivia"], ["br", "Brazil"], ["ca", "Canada"], ["cl", "Chile"], ["co", "Colombia"], ["cr", "Costa Rica"], ["do", "Dominican Republic"], ["ec", "Ecuador"], ["sv", "El Salvador"], ["fr", "France"], ["de", "Germany"], ["gt", "Guatemala"], ["hn", "Honduras"], ["in", "India"], ["it", "Italy"], ["jp", "Japan"], ["mx", "Mexico"], ["nl", "Netherlands"], ["ni", "Nicaragua"], ["ng", "Nigeria"], ["pa", "Panama"], ["py", "Paraguay"], ["pe", "Peru"], ["ph", "Philippines"], ["pt", "Portugal"], ["za", "South Africa"], ["kr", "South Korea"], ["es", "Spain"], ["se", "Sweden"], ["gb", "United Kingdom"], ["uy", "Uruguay"], ["ve", "Venezuela"]];
const store = () => (STORES.some(([k]) => k === SETTINGS.country) ? SETTINGS.country : "us");

/* ---------- matching ---------- */
const mnorm = s => Core.fold(s).replace(/\((feat|ft|with)[^)]*\)|\[[^\]]*\]/g, " ").replace(/\s(feat|ft)\.?\s.*$/, "").replace(/&/g, " and ").replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim(); /* any script, as Core.norm */
function lev(a, b) { if (Math.abs(a.length - b.length) > 2) return 9; const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) { let prev = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; } } return d[b.length]; }
/* Same song: title equal after normalizing (spacing/punctuation ignored), or a one-letter typo (two for long titles)
   when the artist matches exactly. The result is always a real catalog track, never a made-up one. */
function match(title, artist, x) {
  const nt = mnorm(title), ng = mnorm(x.t); if (!nt || !ng) return false;
  const want = String(artist || "").split(/;|,|&| x | feat\.? | ft\.? | and | y /i).map(mnorm).filter(Boolean);
  const got = String(x.a || "").split(/;\s*/).map(mnorm).filter(Boolean);
  const exactA = want.some(w => got.includes(w));
  const aOk = exactA || want.some(w => got.some(g => (g.includes(w) || w.includes(g)) && Math.min(g.length, w.length) >= 3));
  if (!aOk) return false;
  const sq = s => s.replace(/\s+/g, ""), bt = s => sq(mnorm(Core.baseTitle(s)));
  if (nt === ng || sq(nt) === sq(ng) || ng.startsWith(nt + " ") || nt.startsWith(ng + " ") || (Core.baseTitle(title) && Core.baseTitle(title) === Core.baseTitle(x.t)) || (bt(title) && bt(title) === bt(x.t))) return true;
  if (exactA) { const a = sq(nt), b = sq(ng); const L = Math.min(a.length, b.length); if (L >= 5 && lev(a, b) <= (L >= 11 ? 2 : 1)) return true; }
  return false;
}
const expOf = Core.expOf;

/* ---------- Deezer ---------- */
let jpN = 0; const dzLimit = pacer(8); /* Deezer allows 50 requests per 5 s */
function jsonp(url, timeout = 12000) {
  return new Promise((res, rej) => {
    const cb = "__pj" + (++jpN) + "_" + Math.random().toString(36).slice(2, 7); const s = document.createElement("script"); let t = 0;
    const fin = () => { clearTimeout(t); try { delete window[cb]; } catch { window[cb] = undefined; } s.remove(); };
    t = setTimeout(() => { fin(); rej(new Error("timeout")); }, timeout); window[cb] = d => { fin(); res(d); }; s.onerror = () => { fin(); rej(new Error("network")); };
    s.src = url + (url.includes("?") ? "&" : "?") + "output=jsonp&callback=" + cb; document.head.append(s);
  });
}
/* requests made and requests that failed, so a run that finds few songs can say whether failures were part of the reason */
/* request counts: overall, and for each run going on (a run started while another was going is marked shared, since a
   request can't tell which run asked for it) */
const NET = { asked: 0, failed: 0 }, RUNS = new Set();
const netAsk = () => { NET.asked++; for (const r of RUNS) r.asked++; }, netFail = () => { NET.failed++; for (const r of RUNS) r.failed++; };
function netRun() { const r = { asked: 0, failed: 0, shared: RUNS.size > 0 }; for (const o of RUNS) o.shared = true; RUNS.add(r); return { get: () => Object.assign({}, r), end: () => RUNS.delete(r) }; }
/* ---------- relay (optional): Deezer look-ups in batches, through a small server of the site's own (worker/) ---------- */
/* When the page names one (<meta name="mixer-relay">), Deezer look-ups made close together go out as one request that the relay
   answers all at once, instead of one at a time at Deezer's pace for a single visitor. Whatever it can't answer goes the usual
   way, and a relay that fails is left alone for a few minutes, so the site never depends on it. */
const RELAY = { url: undefined, q: [], timer: 0, out: 0, down: 0, busy: 0, sent: 0, fell: 0, over: 0 }, RELAY_MAX = 16, RELAY_OUT = 3, RELAY_REST = 5 * 60e3, RELAY_BUSY = 2000;
function relayBase() {
  if (RELAY.url === undefined) { let u = null; try { const m = BROWSER && document.querySelector && document.querySelector('meta[name="mixer-relay"]'); u = m ? https(String(m.content || "").trim().replace(/\/+$/, "")) : null; } catch {} RELAY.url = u; }
  return RELAY.url && Date.now() >= RELAY.down && Date.now() >= RELAY.busy ? RELAY.url : null;
}
function setRelay(u) { RELAY.url = u ? https(String(u).trim().replace(/\/+$/, "")) : null; RELAY.down = RELAY.busy = 0; }
const relayStats = () => ({ url: RELAY.url || null, resting: RELAY.down > Date.now(), busy: RELAY.busy > Date.now(), sent: RELAY.sent, fell: RELAY.fell, over: RELAY.over });
/* preview links in an answer the relay kept are as old as the answer: songs parsed from it keep that age (Deezer.parse) */
function stampAt(d, at) {
  const s = t => { if (t && typeof t === "object" && t.preview) Object.defineProperty(t, "_at", { value: at, enumerable: false, configurable: true }); };
  if (d && at) { s(d); if (Array.isArray(d.data)) d.data.forEach(s); if (d.tracks && Array.isArray(d.tracks.data)) d.tracks.data.forEach(s); } return d;
}
const relayErr = m => Object.assign(new Error(m), { relay: true });
function viaRelay(path) {
  return new Promise((res, rej) => { RELAY.q.push({ path, res, rej }); if (RELAY.q.length >= RELAY_MAX) relayFlush(); else if (!RELAY.timer) RELAY.timer = setTimeout(relayFlush, 25); });
}
function relayFlush() {
  clearTimeout(RELAY.timer); RELAY.timer = 0;
  while (RELAY.q.length && RELAY.out < RELAY_OUT) {
    const b = RELAY.q.splice(0, RELAY_MAX), base = relayBase(); RELAY.out++;
    (async () => {
      if (!base) return b.forEach(x => x.rej(relayErr("relay resting")));
      let r; try { r = await getJSON(base + "/dz", { method: "POST", headers: { "content-type": "text/plain" }, body: JSON.stringify({ p: b.map(x => x.path) }) }, 15000);
        if (!Array.isArray(r) || r.length !== b.length) throw new Error("relay answer"); }
      catch { RELAY.down = Date.now() + RELAY_REST; return b.forEach(x => x.rej(relayErr("relay failed"))); }
      let bad = 0;
      b.forEach((x, i) => { const it = r[i]; if (it && it.s === 200 && it.b && typeof it.b === "object") { RELAY.sent++; x.res(stampAt(it.b, +it.at || 0)); } else { bad++; x.rej(relayErr("relay item " + (it && it.s))); } });
      /* Deezer turning the relay away (most of a batch unanswered) rests it, as a failure of its own does */
      if (bad * 2 > b.length) RELAY.down = Date.now() + RELAY_REST;
    })().catch(() => b.forEach(x => x.rej(relayErr("relay")))).finally(() => { RELAY.out--; if (RELAY.q.length) relayFlush(); }); /* nothing waits forever */
  }
}
/* Deezer unreachable (compendium O01, owner 14 Dec 2026: no single catalog should stop MIXER): after two hard failures in a row (the
   relay and the direct way both failed: network, time-out, busy) or a failed health check, Deezer requests fail at once for 3 minutes
   instead of each waiting out its retries, and Classic finds songs on Apple Music and ListenBrainz meanwhile. Any answer clears it */
const DZH = { down: 0, fails: 0, okAt: 0, revision: 0, probe: null }, DZ_REST = 3 * 60e3;
const deezerDown = () => Date.now() < DZH.down;
const hardFail = e => !!e && (/network|timeout|busy|failed to fetch|abort|relay/i.test(e.message || "") || e.status >= 500);
function dzHealthy() { DZH.revision++; DZH.fails = 0; DZH.down = 0; DZH.okAt = Date.now(); }
async function dz(path) {
  /* (a request skipped while Deezer is down isn't counted as made or failed: the run says Deezer wasn't answering instead) */
  if (deezerDown()) throw Object.assign(new Error("Deezer unavailable"), { code: "DZDOWN" }); netAsk();
  try { const d = await dz0(path); dzHealthy(); return d; }
  catch (e) { netFail(); if (hardFail(e) && ++DZH.fails >= 2) { DZH.revision++; DZH.down = Date.now() + DZ_REST; } throw e; }
}
/* a quick check before a run: answered in the last minute, or one small request answered within 6 seconds */
async function deezerReachable() {
  if (deezerDown()) return false; if (Date.now() - DZH.okAt < 60e3) return true;
  if (DZH.probe) return DZH.probe;
  // Only /genre is accepted by the relay. A timeout releases the current run,
  // but a late answer can recover the next one unless a newer result superseded it.
  const revision = ++DZH.revision;
  const answer = dz0("/genre").then(d => {
    if (d && revision === DZH.revision) dzHealthy();
    return !!d;
  }, () => false);
  DZH.probe = Promise.race([answer, sleep(6000)]).then(ok => {
    if (!ok && revision === DZH.revision) DZH.down = Date.now() + DZ_REST;
    return !deezerDown();
  }).finally(() => { DZH.probe = null; });
  return DZH.probe;
}
async function dz0(path) {
  let relay = true;
  for (let i = 0; i < 3; i++) {
    const url = "https://api.deezer.com" + path, direct = () => dzLimit(() => (BROWSER ? jsonp(url) : getJSON(url)));
    /* Deezer briefly refuses (403/429) or drops a request when it's busy: wait and try again, as for its own "quota" answer */
    let d, via = "direct";
    try { d = relay && relayBase() ? await viaRelay(path).then(x => { via = "relay"; return x; }, e => { if (!e.relay) throw e; RELAY.fell++; return direct(); }) : await direct(); }
    catch (e) { if (i < 2 && (e.status === 403 || e.status === 429 || /network|timeout/.test(e.message || ""))) { await sleep(1500 * (i + 1)); continue; } throw e; }
    /* Deezer's "too many requests" for the relay's address: this look-up is made the direct way at once (the visitor's own address
       has its own allowance), and so are the look-ups of the next two seconds */
    if (d && d.error && d.error.code === 4 && via === "relay") { RELAY.over++; RELAY.busy = Date.now() + RELAY_BUSY; relay = false; i--; continue; }
    if (d && d.error) { if (d.error.code === 4) { await sleep(1500 * (i + 1)); continue; } if (d.error.code === 800) return null; throw new Error(d.error.message || "deezer"); }
    return d;
  }
  throw new Error("Deezer is busy");
}
/* ---------- preview links ---------- */
/* Deezer's preview links stop working about 15 minutes after Deezer hands them out (13 Dec 2026: a link asked for again after 16
   minutes answered 403); each link says when it ends (exp=, in seconds). Apple's don't end. */
const PREV_LIFE = 15 * 60e3;
function prevLeft(t) {
  const u = t && t.prev; if (!u) return 0;
  const m = /[?&~=]exp=(\d{9,11})(?!\d)/.exec(u); if (m) return +m[1] * 1000 - Date.now();
  if (!/\.dzcdn\.net\//.test(u)) return Infinity;
  return t.prevAt ? t.prevAt + PREV_LIFE - Date.now() : 0;
}
/* the song's preview link, asked of Deezer again first when it ends within `need` ms (Deezer songs only: t.dz, or an id "dz:<n>") */
async function freshPrev(t, need = 90e3) {
  if (!t) return null; if (prevLeft(t) > need) return t.prev;
  const id = t.dz || (/^dz:(\d+)$/.exec(String(t.id || "")) || [])[1]; if (!id) return t.prev || null;
  const n = await Deezer.track(id).catch(() => null); if (n && n.prev) { t.prev = n.prev; t.prevAt = n.prevAt; }
  return t.prev || null;
}
const Deezer = {
  id: "deezer", label: "Deezer",
  parse(t) {
    const al = t.album || {}; const cs0 = t.contributors && t.contributors.length ? t.contributors : [t.artist].filter(Boolean);
    const cs = cs0.filter((c, i) => c && c.name && cs0.findIndex(x => x && (x.id && c.id ? x.id === c.id : mnorm(x.name) === mnorm(c.name))) === i);
    const y1 = +(t.release_date || al.release_date || "").slice(0, 4) || null, y2 = Core.isrcYear(t.isrc);
    const y = y1 && y2 ? Math.min(y1, y2) : y1 || y2 || null;
    return { id: "dz:" + t.id, dz: t.id, t: t.title, a: cs.map(c => c.name).filter(Boolean).join("; "), aid: cs.map(c => c.id).filter(Boolean),
      al: al.title || "", y, isrc: typeof t.isrc === "string" ? t.isrc : null, ex: t.explicit_content_lyrics, exp: expOf(t.explicit_content_lyrics),
      dur: t.duration || 0, rank: t.rank || 0, cov: https(al.cover_medium) || null, prev: https(t.preview), prevAt: t._at || Date.now(), link: https(t.link), full: !!t.isrc };
  },
  async search(q, limit = 20) { const d = await dz("/search?q=" + encodeURIComponent(q) + "&limit=" + limit); return ((d && d.data) || []).filter(t => t && t.readable !== false).map(t => this.parse(t)); },
  async artists(q, limit = 6) { const d = await dz("/search/artist?q=" + encodeURIComponent(q) + "&limit=" + limit); return ((d && d.data) || []).map(a => ({ id: a.id, name: a.name, pic: https(a.picture_medium), fans: a.nb_fan || 0, albums: a.nb_album || 0 })); },
  async artist(id) { const a = await dz("/artist/" + id); return a && a.id ? { id: a.id, name: a.name, pic: https(a.picture_medium), fans: a.nb_fan || 0, albums: a.nb_album || 0 } : null; },
  async track(id) { const t = await dz("/track/" + id); return t && t.id ? this.parse(t) : null; },
  async byIsrc(isrc) { try { const t = await dz("/track/isrc:" + encodeURIComponent(isrc)); return t && t.id ? this.parse(t) : null; } catch { return null; } },
  async related(id, limit = 20) { const d = await dz(`/artist/${id}/related?limit=${limit}`); return ((d && d.data) || []).map(a => ({ id: a.id, name: a.name, fans: a.nb_fan || 0 })); },
  async radio(id, limit = 25) { const d = await dz(`/artist/${id}/radio?limit=${limit}`); return ((d && d.data) || []).filter(t => t && t.readable !== false).map(t => this.parse(t)); },
  async top(id, limit = 10) { const d = await dz(`/artist/${id}/top?limit=${limit}`); return ((d && d.data) || []).filter(t => t && t.readable !== false).map(t => this.parse(t)); },
  async genres() { const d = await dz("/genre"); return ((d && d.data) || []).filter(g => g.id).map(g => ({ id: g.id, name: g.name })); },
  async chart(gid, limit = 50) { const d = await dz(`/chart/${gid}/tracks?limit=${limit}`); return ((d && d.data) || []).map(t => this.parse(t)); },
  async artistByName(name, minFans = 0) { const r = await this.artists(name, 6); const ex = r.filter(a => mnorm(a.name) === mnorm(name) && a.fans >= minFans).sort((a, b) => b.fans - a.fans); return ex[0] || null; },
  async playlists(q, limit = 4) { const d = await dz("/search/playlist?q=" + encodeURIComponent(q) + "&limit=" + limit); return ((d && d.data) || []).map(p => ({ id: p.id, title: p.title, n: p.nb_tracks || 0, editor: /deezer/i.test((p.user && p.user.name) || "") })); },
  async playlistTracks(id, limit = 100) { const d = await dz(`/playlist/${id}/tracks?limit=${limit}`); return ((d && d.data) || []).filter(t => t && t.readable !== false).map(t => this.parse(t)); },
  async find(title, artist) {
    const core = String(title).split(/\s[\(\[]/)[0], fa = Core.firstArtist(artist);
    const extra = t => /[\[(]|\s-\s/.test(String(t).replace(/\((feat|ft|with)[^)]*\)/ig, ""));
    const ek = t => Core.norm(String(t).replace(/\s*[\(\[](feat|ft|with)\.?\s[^\)\]]*[\)\]]/ig, ""));
    const score = x => (ek(x.t) === ek(title) ? 3 : 0) + (Core.versionTags(x.t).join() === Core.versionTags(title).join() ? 2 : -3) + (extra(x.t) && !extra(title) ? -1 : 0) + Math.min(1, (x.rank || 0) / 1e6);
    const pick = list => { const c = list.filter(x => match(title, artist, x)); return c.length ? c.sort((a, b) => score(b) - score(a))[0] : null; };
    const good = x => x && score(x) >= 4;
    let best = null;
    for (const q of [`${core} ${fa}`, `${fa} ${core}`]) { const hit = pick(await this.search(q, 25)); if (good(hit)) return hit; if (hit && (!best || score(hit) > score(best))) best = hit; }
    try { const a = await this.artistByName(fa); if (a) { const hit = pick(await this.top(a.id, 100)); if (hit && (!best || score(hit) > score(best))) best = hit; } } catch {}
    return best;
  }
};

/* ---------- Apple Music (iTunes Search) ---------- */
/* Apple answers about 90 quick requests and then 429 for a while (measured 14 Dec 2026): 3 a second, and after a 429 every request
   waits 20 seconds (or as long as Apple says) */
const itLimit0 = limiter(3), IT = { rest: 0 };
const itLimit = fn => itLimit0(async () => { const w = IT.rest - Date.now(); if (w > 0) await sleep(Math.min(w, 20000));
  try { return await fn(); } catch (e) { if (e.status === 429) IT.rest = Date.now() + (e.retryAfter ? e.retryAfter * 1000 : 20000); throw e; } });
const IT_ART = memo("mixer-itartists", 4000); /* artist name → Apple's artist ID (0: Apple has no artist by that exact name) */
const IT_FIND = memo("mixer-itfind", 1500), IT_TOP = new Map(); /* songs found by title and artist (0: not on Apple); an artist's best-known songs, this visit */
const ITunes = {
  id: "itunes", label: "Apple Music",
  parse(r) {
    return { id: "it:" + r.trackId, it: r.trackId, t: r.trackName, a: r.artistName, aid: [], itA: r.artistId || null, al: r.collectionName || "", y: +(r.releaseDate || "").slice(0, 4) || null,
      isrc: null, exp: r.trackExplicitness === "explicit" ? "explicit" : r.trackExplicitness === "cleaned" ? "clean" : "", dur: Math.round((r.trackTimeMillis || 0) / 1000),
      rank: 0, cov: https((r.artworkUrl100 || "").replace("100x100bb", "300x300bb")), prev: https(r.previewUrl), link: https(r.trackViewUrl), full: true };
  },
  async search(q, limit = 20) { const d = await itLimit(() => getJSON(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=song&limit=${limit}&country=${store()}`)); return (d.results || []).filter(x => x.kind === "song").map(x => this.parse(x)); },
  async find(title, artist) { const k = mnorm(title) + "|" + mnorm(Core.firstArtist(artist)), c = IT_FIND.get(k); if (c !== undefined) return c ? Object.assign({}, c) : null;
    const r = await this.search(`${title} ${Core.firstArtist(artist)}`, 10), hit = r.find(x => match(title, artist, x)) || null; IT_FIND.set(k, hit || 0); return hit; },
  async artists(q, limit = 10) { const d = await itLimit(() => getJSON(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=musicArtist&limit=${limit}&country=${store()}`)); return (d.results || []).filter(x => x.artistId && x.artistName).map(x => ({ id: x.artistId, name: x.artistName, genre: x.primaryGenreName || "" })); },
  /* Apple's artist with exactly this name (remembered between visits); null when there's none or Apple couldn't be asked */
  async artistId(name) {
    const k = mnorm(name); if (!k) return null; const c = IT_ART.get(k); if (c !== undefined) return c || null;
    let r; try { r = await this.artists(name, 5); } catch { return null; }
    const hit = r.find(x => mnorm(x.name) === k); IT_ART.set(k, hit ? hit.id : 0); return hit ? hit.id : null;
  },
  /* an artist's best-known songs on Apple Music, by its name: their own songs only (not guest spots), one version each */
  async topSongs(name, limit = 10) {
    const ck = mnorm(name) + "|" + limit; if (!IT_TOP.has(ck)) IT_TOP.set(ck, this.topSongs0(name, limit).catch(e => { IT_TOP.delete(ck); throw e; }));
    return (await IT_TOP.get(ck)).map(t => Object.assign({}, t));
  },
  async topSongs0(name, limit) {
    const id = await this.artistId(name); if (!id) return [];
    const k = mnorm(name), seen = new Set();
    return (await this.songsOf(id, Math.min(50, limit * 3))).filter(t => { const lead = mnorm(String(t.a || "").split(/,|&| feat\.? | x /i)[0]); const b = mnorm(Core.baseTitle(t.t) || t.t);
      if (lead !== k || seen.has(b)) return false; seen.add(b); return true; }).slice(0, limit);
  },
  async songsOf(id, limit = 3) { const d = await itLimit(() => getJSON(`https://itunes.apple.com/lookup?id=${encodeURIComponent(id)}&entity=song&limit=${limit}&country=${store()}`)); return (d.results || []).filter(x => x.kind === "song").map(x => this.parse(x)); }
};

/* ---------- MusicBrainz / Cover Art Archive / ListenBrainz ---------- */
const mbLimit = limiter(1);
const MB = { headers: BROWSER ? { Accept: "application/json" } : { Accept: "application/json", "User-Agent": "MIXER/3 (github.com/nymph-exe/Prendete-Mix)" } }; /* browsers send their own User-Agent */
const MusicBrainz = {
  /* MusicBrainz answers 503 when it's busy: wait and try again twice; 404 means "doesn't know it" */
  async get(path) { for (let i = 0; ; i++) { try { return await mbLimit(() => getJSON("https://musicbrainz.org/ws/2/" + path + (path.includes("?") ? "&" : "?") + "fmt=json", MB)); } catch (e) { if (e.status === 404) return null; if (e.status !== 503 || i >= 2) throw e; await sleep(1500 * (i + 1)); } } },
  async artistMbid(name) {
    try { const d = await mbLimit(() => getJSON(`https://musicbrainz.org/ws/2/artist/?query=${encodeURIComponent('artist:"' + name.replace(/"/g, "") + '"')}&fmt=json&limit=3`, MB));
      const a = (d.artists || []).find(x => mnorm(x.name) === mnorm(name) && (x.score || 0) >= 90); return a ? a.id : null; } catch { return null; }
  },
  async firstYear(t, a) {
    const k = Core.norm(String(t).split(/\s[\(\[]/)[0]) + "|" + Core.norm(Core.firstArtist(a)); const c = YEARS.get(k); if (c !== undefined) return c;
    const y = await this.firstYear0(t, a); if (y !== undefined) YEARS.set(k, y); return y;
  },
  async firstYear0(t, a) {
    try { const q = `recording:"${String(t).split(/\s[\(\[]/)[0].replace(/"/g, "")}" AND artist:"${Core.firstArtist(a).replace(/"/g, "")}"`;
      const d = await mbLimit(() => getJSON(`https://musicbrainz.org/ws/2/recording/?query=${encodeURIComponent(q)}&fmt=json&limit=8`, MB));
      const ys = (d.recordings || []).filter(x => match(t, a, { t: x.title, a: (x["artist-credit"] || []).map(c => c.name).join("; ") })).map(x => +String(x["first-release-date"] || "").slice(0, 4)).filter(Boolean);
      return ys.length ? Math.min(...ys) : null; } catch { return undefined; /* couldn't check: not remembered */ }
  },
  async search(q, limit = 10) {
    const d = await mbLimit(() => getJSON(`https://musicbrainz.org/ws/2/recording/?query=${encodeURIComponent(q)}&fmt=json&limit=${limit}`, MB));
    return (d.recordings || []).map(r => { const rel = (r.releases || [])[0] || {}; const rg = (rel["release-group"] || {}).id;
      return { id: "mb:" + r.id, t: r.title, a: (r["artist-credit"] || []).map(c => c && c.name).filter(Boolean).join("; "), aid: [], mbA: (r["artist-credit"] || []).filter(c => c && c.name).map(c => (c.artist && c.artist.id) || ""), al: rel.title || "", y: +String(r["first-release-date"] || "").slice(0, 4) || null,
        isrc: (r.isrcs || [])[0] || null, exp: "", dur: Math.round((r.length || 0) / 1000), rank: 0, cov: rg ? `https://coverartarchive.org/release-group/${rg}/front-250` : null, prev: null, link: `https://musicbrainz.org/recording/${r.id}` }; });
  }
};
/* Artists listeners keep together: built ahead of time from the ListenBrainz statistics dump (CC0; dev/tools/lbsim.py),
   in 256 files under data/similar/ keyed by a hash of the name, so a lookup loads one ~150 KB file and no request
   goes to ListenBrainz or MusicBrainz. Covers about 90,000 artists that 8 or more listeners keep in their top 300. */
const simKey = name => String(name || "").toLowerCase().normalize("NFKD").replace(/\p{Mn}/gu, "").replace(/&/g, "and").replace(/[^\p{L}\p{N}$]/gu, "");
const fnv = k => { let h = 0x811c9dc5; for (const b of new TextEncoder().encode(k)) h = Math.imul(h ^ b, 0x01000193) >>> 0; return h; };
const simShard = k => fnv(k) % 256;
const SIM_FILES = new Map();
const Similar = {
  key: simKey, shard: simShard,
  /* → { name, listeners, mbid, similar: [{ name, score }] } or null */
  async of(name, limit = 16) {
    const k = simKey(name); if (!k) return null; const n = simShard(k), file = n.toString(16).padStart(2, "0") + ".json";
    let f = SIM_FILES.get(n);
    if (!f) { netAsk(); f = BROWSER ? fetch("data/similar/" + file).then(r => (r.ok ? r.json() : r.status === 404 ? {} : Promise.reject(new Error("similar-artists file " + r.status))))
      : Promise.resolve().then(() => JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "../data/similar", file), "utf8")));
      SIM_FILES.set(n, f); f.catch(() => { netFail(); SIM_FILES.delete(n); }); } /* a failed download is tried again next time, not remembered as "no similar artists" */
    const e = (await f.catch(() => ({})))[k]; return e ? { name: e[0], listeners: e[1], mbid: e[3] || null, similar: e[2].slice(0, limit).map(([nm, score]) => ({ name: nm, score })) } : null;
  }
};
/* ---------- built-in song table: "listeners who love this song also love…" ----------
   From ListenBrainz listening data (CC0), built ahead of time by dev/tools/lbsongs.py: about 230,000 songs, each with up to 40
   songs by other artists that the same listeners keep among their all-time favourites. A song is its title (no brackets,
   " - …" or "feat.") and lead artist. Two small files per lookup: the song's entry, then the names of its neighbours */
/* the table's version: its files are fetched under it, so a browser never mixes cached files of an older table (whose song numbers differ) with new ones */
const SONG_V = "4";
/* a missing file (404) is "not in the table"; any other failure throws, so it's neither remembered nor mistaken for that */
const songFile = (dir, file) => (netAsk(), BROWSER ? fetch(`data/songs/${dir}/${file}?v=${SONG_V}`).then(r => (r.ok ? r.json() : r.status === 404 ? null : Promise.reject(Object.assign(new Error("song table file " + r.status), { code: "TABLE" }))))
  : Promise.resolve().then(() => JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "../data/songs", dir, file), "utf8")))).catch(e => { netFail(); throw e; });
const SONG_K = new Map(), SONG_N = new Map();
/* as lbsongs.base: brackets (full-width too), a ～x～ / -x- / open-bracket tail, a " - " tail and "feat." come off; an en or em dash
   tail stays (usually part of the title); a bare "with" is part of the title ("Stay With Me") */
const songBase = t => { const b0 = String(t || "").replace(/\s*[\(\[（［【][^\)\]）］】]*[\)\]）］】]/g, " "), b = songNorm(b0) ? b0 : String(t || ""), u = b.replace(/\s*[～〜~]([^～〜~]+)[～〜~]\s*$|\s+-(\S[^-]*\S)-\s*$|\s*[\(\[（［【][^\)\]）］】]*$/, " ");
  return (songNorm(u) ? u : b).replace(/\s+-\s+.*$/, "").replace(/\s(feat|ft)\.?\s.*$/i, "").trim(); }; /* a title that is all brackets or all tail ("【reila】", "＊〜アスタリスク〜") keeps them */
/* a title or artist as the song table keys it: Latin accents folded (Core.fold), "&" as "and", then letters, digits, marks and "$".
   Marks are kept, so scripts that write vowels and voicing with them stay apart (がっこう ≠ かっこう, दिल ≠ दल); as lbsongs.songkey */
const songNorm = s => Core.fold(s).replace(/&/g, "and").replace(/[^\p{L}\p{N}\p{M}$]/gu, "");
/* Cloudflare's optional snapshot reads only keyed public catalog entries.
   Keep its failure timer separate from Deezer's. A provider quota never
   disables D1, and a missing database never disables the Deezer relay. */
const SNAP_ORDER = "992300a09b68d271", SNAP_SIZE = 250999;
const snapshotCache = new Map();
let snapshotRetry = 0;
function snapshotBase() {
  if (!BROWSER || !G.crypto?.subtle || Date.now() < snapshotRetry) return null;
  if (RELAY.url === undefined) relayBase();
  return RELAY.url;
}
async function catalogDigest(key) {
  const digest = await G.crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return Array.from(new Uint8Array(digest, 0, 16), b => b.toString(16).padStart(2,"0")).join("");
}
async function snapshotRead(route, values) {
  const base = snapshotBase();
  if (!base || !values.length || values.length > 12) return null;
  const keys = await Promise.all(values.map(catalogDigest));
  netAsk();
  try {
    const r = await getJSON(base + route, { method:"POST", credentials:"omit", referrerPolicy:"no-referrer",
      headers:{"Content-Type":"text/plain"}, body:JSON.stringify({v:SONG_V,keys}) }, route === "/catalog" ? 3500 : 1800);
    if (r?.v !== SONG_V || r.order !== SNAP_ORDER || !Array.isArray(r.keys) || r.keys.length !== keys.length ||
        keys.some((k,i) => r.keys[i] !== k) || !Array.isArray(r.rows) || r.rows.length !== keys.length) throw Error("Catalog mismatch");
    return r.rows;
  } catch {
    netFail(); snapshotRetry = Date.now() + 120000;
    return null;
  }
}
const validSongId = id => Number.isInteger(id) && id >= 0 && id < SNAP_SIZE;
function decodeRow(row) {
  if (row === null) return null;
  const vector = row?.source === "vector";
  if (!validSongId(row?.id) || (!vector && row.source !== "table") ||
      !Number.isSafeInteger(row.listeners) || (vector ? row.listeners !== 0 : row.listeners < 1) ||
      !Array.isArray(row.pairs) || !row.pairs.length || row.pairs.length > (vector ? 8 : 40)) throw Error("Invalid catalog row");
  const similar = row.pairs.map(([id, score, t, a]) => {
    if (!validSongId(id) || id === row.id || !Number.isInteger(score) || score < (vector ? 85 : 1) || score > 100 ||
        typeof t !== "string" || !t || typeof a !== "string" || !a) throw Error("Invalid neighbor");
    return {t,a,score:score/100,id};
  });
  return {source:row.source,listeners:row.listeners,id:row.id,similar};
}
// Only consult aggregate chart metadata for unresolved discovery seeds.
// Match the full title and full credit. Never write a hint into track identity.
async function recordingHints(tracks) {
  const out = new Map();
  if (!snapshotBase()) return out;
  const exact = s => String(s || "").normalize("NFKC").trim().toLowerCase();
  const list = tracks.filter(t => t?.t && t.a && !t.mbid && !Core.versionTags(t.t).length).slice(0,12);
  const values = list.map(t => JSON.stringify(["r1",exact(t.t),exact(t.a)]));
  const rows = await snapshotRead("/recordings",values).catch(() => null);
  if (rows) rows.forEach((rec,i) => {
    if (typeof rec === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(rec)) out.set(list[i].id,rec);
  });
  return out;
}
const SongTable = {
  // Classic only. Keep the blind assessment's direct table independent.
  async discover(tracks, onResult) {
    const keys = tracks.map(t => Core.versionTags(t.t).length ? null : this.key(t.t,t.a));
    const needed = [...new Set(keys.filter(k => k && !snapshotCache.has(k)))];
    if (needed.length && snapshotBase()) {
      try {
        const rows = await snapshotRead("/catalog",needed);
        if (rows) {
          const decoded = rows.map(decodeRow);
          decoded.forEach((row,i) => snapshotCache.set(needed[i],row));
          while (snapshotCache.size > 256) snapshotCache.delete(snapshotCache.keys().next().value);
        }
      } catch { snapshotRetry = Date.now() + 120000; }
    }
    // Retain partial results if one of the fallback files is slow.
    return Promise.all(tracks.map(async (t,i) => {
      if (!keys[i]) return null;
      const row = snapshotCache.has(keys[i]) ? snapshotCache.get(keys[i]) : await this.of(t.t,t.a).catch(() => null);
      if (onResult) onResult(row,i);
      return row;
    }));
  },
  key(t, a) { const bt = songNorm(songBase(t)), la = songNorm(Core.firstArtist(a)); return bt && la ? bt + "|" + la : null; },
  async nameOf(i) { const f0 = Math.floor(i / 1024); let f = SONG_N.get(f0);
    if (!f) { f = songFile("n", f0.toString(16).padStart(3, "0") + ".json"); SONG_N.set(f0, f); f.catch(() => SONG_N.delete(f0)); } const arr = await f; return (arr && arr[i % 1024]) || null; },
  /* → { listeners, id, similar: [{ t, a, score, id }] } or null when the table doesn't have the song (ids: the table's song numbers).
     Throws (code TABLE, or the network error) when a file couldn't be loaded: then nobody knows whether the song is in the table */
  async of(t, a, limit = 40) {
    const k = this.key(t, a); if (!k || Core.versionTags(t).length) return null; const n = fnv(k) % 512; let f = SONG_K.get(n);
    if (!f) { f = songFile("k", n.toString(16).padStart(3, "0") + ".json"); SONG_K.set(n, f); f.catch(() => SONG_K.delete(n)); }
    const e = ((await f) || {})[k]; if (!e) return null;
    const ids = e[1].split(" ").slice(0, limit).map(x => { const [i, sc] = x.split(":"); return [parseInt(i, 36), +sc / 100]; });
    const names = await Promise.all(ids.map(([i]) => this.nameOf(i)));
    return { listeners: e[0], id: e[2] != null ? parseInt(e[2], 36) : null, similar: ids.map(([i, score], j) => (names[j] ? { t: names[j][0], a: names[j][1], score, id: i } : null)).filter(Boolean) };
  }
};
const lbLimit = pacer(3);
const ListenBrainz = {
  ALG: "session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_True_skip_30",
  async similar(mbid, limit = 12) {
    try { const d = await lbLimit(() => getJSON(`https://labs.api.listenbrainz.org/similar-artists/json?artist_mbids=${mbid}&algorithm=${this.ALG}`));
      const arr = Array.isArray(d) ? d : (d && d[3] && d[3].data) || []; return arr.slice(0, limit).map(x => ({ name: x.name, score: x.score || 0 })); } catch { return []; }
  }
};

/* ---------- ListenBrainz labs: name→ID lookup, song-to-song similarity, tags, songs by tag ----------
   All keyless with CORS. Similarity comes from real listening sessions ("people who play X also play Y"). */
/* api.listenbrainz.org allows 30 per 10 s, labs has no stated limit */
const paced = lim => fn => lim(fn).catch(async e => { if (e && e.status === 429) { await sleep(Math.min(12, +e.retryAfter || 6) * 1000); return lim(fn); } throw e; });
const lbxLimit = paced(pacer(6)), lbaLimit = paced(pacer(2.6));
const postJSON = (url, body, timeout = 20000) => getJSON(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, timeout);
const LBX = "https://labs.api.listenbrainz.org";
const LB = {
  ALG: ["session_based_days_7500_session_300_contribution_5_threshold_15_limit_50_skip_30_top_n_listeners_1000", "session_based_days_1500_session_300_contribution_5_threshold_15_limit_50_skip_30_top_n_listeners_1000"],
  key: t => Core.norm(Core.baseTitle(t.t) || t.t) + "|" + Core.norm(Core.firstArtist(t.a)),
  /* tracks → Map(track.id → {rec, artists}) ; tries the first artist, then the full credit */
  async lookup(tracks) {
    for (const t of tracks) if (t && !t.mbid && realId(t.id)) { const c = MBIDS.get(t.id); if (c) { t.mbid = c[0]; t.ambids = c[1] || []; } }
    const out = new Map(); const todo = tracks.filter(t => t && t.t && t.a && !t.mbid); out.failed = new Set(); /* ids whose request failed */
    for (const t of tracks) if (t && t.mbid) out.set(t.id, { rec: t.mbid, artists: t.ambids || [] });
    const title = t => String(t.t).replace(/\s*[\(\[](feat|ft|with)\.?\s[^\)\]]*[\)\]]/ig, "").trim();
    for (const pass of [t => Core.firstArtist(t.a), t => String(t.a).split(/;\s*/).join(" & ")]) {
      const left = todo.filter(t => !out.has(t.id)); if (!left.length) break;
      for (let i = 0; i < left.length; i += 40) {
        const chunk = left.slice(i, i + 40);
        let res = []; try { res = await lbxLimit(() => postJSON(`${LBX}/acr-lookup/json`, chunk.map(t => ({ artist_credit_name: pass(t), recording_name: title(t) })))); } catch { chunk.forEach(t => out.failed.add(t.id)); continue; }
        for (const r of res || []) { const t = chunk[r.index]; if (t && r.recording_mbid) { out.set(t.id, { rec: r.recording_mbid, artists: r.artist_mbids || [] }); t.mbid = r.recording_mbid; t.ambids = r.artist_mbids || []; if (realId(t.id)) MBIDS.set(t.id, [t.mbid, t.ambids]); } }
      }
      if (pass === undefined) break;
    }
    for (const id of out.failed) if (out.has(id)) out.failed.delete(id);
    return out;
  },
  /* one seed recording → similar recordings [{rec, t, a, score}] */
  async similar(rec, alg = this.ALG[0]) {
    try { const d = await lbxLimit(() => getJSON(`${LBX}/similar-recordings/json?recording_mbids=${rec}&algorithm=${alg}`, {}, 25000));
      return (Array.isArray(d) ? d : []).map(x => ({ rec: x.recording_mbid, t: x.recording_name, a: x.artist_credit_name, score: x.score || 0 })); } catch { return []; }
  },
  /* recordings → Map(rec → {tag: weight}) ; weights mix recording-, release- and artist-level tags */
  async tags(recs, { own = false } = {}) {
    const out = new Map(); const list = [...new Set(recs.filter(Boolean))]; out.failed = new Set();
    for (let i = 0; i < list.length; i += 50) {
      let res = []; try { res = await lbxLimit(() => postJSON(`${LBX}/bulk-tag-lookup/json`, list.slice(i, i + 50).map(r => ({ recording_mbid: r })))); } catch { list.slice(i, i + 50).forEach(r => out.failed.add(r)); continue; }
      for (const r of res || []) { if (own && r.source === "artist") continue; const m = out.get(r.recording_mbid) || {}; const w = (r.source === "recording" ? 1.5 : r.source === "release-group" ? 1.2 : 1) * Math.log2(1 + (r.tag_count || 1)); const tg = String(r.tag || "").toLowerCase().trim(); if (tg) m[tg] = (m[tg] || 0) + w; out.set(r.recording_mbid, m); }
    }
    for (const r of list) if (!out.has(r) && !out.failed.has(r)) out.set(r, {});
    return out;
  },
  /* songs carrying a tag; popularity percentile window controls hits vs deep cuts */
  async byTag(tags, { popBegin = 0, popEnd = 100, count = 100, operator = "OR" } = {}) {
    const q = tags.map(t => "tag=" + encodeURIComponent(t)).join("&");
    try { const d = await lbaLimit(() => getJSON(`https://api.listenbrainz.org/1/lb-radio/tags?${q}&operator=${operator}&pop_begin=${popBegin}&pop_end=${popEnd}&count=${count}`, {}, 25000));
      return (Array.isArray(d) ? d : []).map(x => ({ rec: x.recording_mbid, w: (x.percent || 50) / 100 })); } catch { return []; }
  },
  /* recording IDs → names/artist/year */
  async meta(recs) {
    const out = new Map(); const list = [...new Set(recs.filter(Boolean))];
    for (let i = 0; i < list.length; i += 25) {
      try { const d = await lbaLimit(() => getJSON(`https://api.listenbrainz.org/1/metadata/recording/?recording_mbids=${list.slice(i, i + 25).join(",")}&inc=artist%20release`, {}, 25000));
        for (const [k, v] of Object.entries(d || {})) out.set(k, { rec: k, t: v.recording && v.recording.name, a: (v.artist && v.artist.name) || "", y: (v.release && v.release.year) || null, first: +String((v.recording && v.recording.first_release_date) || "").slice(0, 4) || null }); } catch {}
    }
    return out;
  },
  /* artist IDs → Map(mbid → {name, area, type, tags: {tag: count}}) ; genre tags (with a MusicBrainz genre id) count a bit more */
  async artists(ambids) {
    const out = new Map(); const list = [...new Set(ambids.filter(Boolean))];
    for (let i = 0; i < list.length; i += 25) {
      let d = null; try { d = await lbaLimit(() => getJSON(`https://api.listenbrainz.org/1/metadata/artist/?artist_mbids=${list.slice(i, i + 25).join(",")}&inc=tag`, {}, 25000)); } catch (e) { if (i === 0 && list.length <= 25) throw e; continue; }
      for (const a of (Array.isArray(d) ? d : Object.values(d || {}))) { if (!a || !a.artist_mbid) continue; const tags = {};
        for (const x of (a.tag && a.tag.artist) || []) { const tg = String(x.tag || "").toLowerCase().trim(); if (tg) tags[tg] = (tags[tg] || 0) + Math.max(1, x.count || 1) * (x.genre_mbid ? 1.5 : 1); }
        out.set(a.artist_mbid, { name: a.name || "", area: a.area || "", type: a.type || "", by: +a.begin_year || null, tags }); }
    }
    return out;
  },
  async tagSimilar(tag) { try { const d = await lbxLimit(() => getJSON(`${LBX}/tag-similarity/json?tag=${encodeURIComponent(tag)}`)); return (Array.isArray(d) ? d : []).map(x => ({ tag: String(x.similar_tag).toLowerCase(), count: x.count || 0 })); } catch { return []; } }
};

/* ---------- Last.fm, with the user's own free API key (Settings): similar artists and songs from what its listeners play,
   and the tags they give artists. Non-commercial use, credited with a link. A few requests a second at most. ---------- */
const lfLimit = paced(pacer(4)), LFM = "https://ws.audioscrobbler.com/2.0/";
/* listeners' tags that say nothing about the style ("under 2000 listeners", "albums i own", "favorites") */
const LF_JUNK = /listeners|albums? i own|favou?rit|check ?(it )?out|\bmy |seen live|spotify|^all$|^\d+$|^best |awesome|^love$|beautiful/;
const lfList = x => (Array.isArray(x) ? x : x && typeof x === "object" ? [x] : []); /* one result comes back as an object, not a list */
const LastFm = {
  key: () => SETTINGS.lastfm || null,
  async call(method, params, key = LastFm.key()) {
    if (!key) return null;
    const q = new URLSearchParams(Object.assign({ method, api_key: key, format: "json", autocorrect: "1" }, params));
    let d; try { d = await lfLimit(() => getJSON(LFM + "?" + q, {}, 15000)); } catch (e) { if (e.status === 403) { const x = new Error("That Last.fm key wasn't accepted."); x.code = 10; throw x; } throw e; }
    if (d && d.error) { if (d.error === 6) return null; /* not found */ const x = new Error(d.message || "Last.fm didn't answer."); x.code = d.error; throw x; }
    return d;
  },
  /* a key works if Last.fm answers with it */
  async check(key) { const d = await this.call("artist.getinfo", { artist: "Cher" }, key); return !!(d && d.artist); },
  /* → [{ name, mbid, score 0–1 }] */
  async similarArtists(name, limit = 20) { const d = await this.call("artist.getsimilar", { artist: name, limit });
    return lfList(d && d.similarartists && d.similarartists.artist).map(a => ({ name: String(a.name || ""), mbid: a.mbid || null, score: +a.match || 0 })).filter(a => a.name); },
  /* → [{ t, a, score 0–1 }] */
  async similarTracks(title, artist, limit = 30) { const d = await this.call("track.getsimilar", { track: title, artist, limit });
    return lfList(d && d.similartracks && d.similartracks.track).map(t => ({ t: String(t.name || ""), a: String((t.artist && t.artist.name) || ""), score: +t.match || 0 })).filter(t => t.t && t.a); },
  /* a song's own tags from its listeners → {tag: weight} or null */
  async trackTags(title, artist) { const d = await this.call("track.gettoptags", { track: title, artist }); const out = {};
    for (const t of lfList(d && d.toptags && d.toptags.tag)) { const n = String(t.name || "").toLowerCase().trim(), c = +t.count || 0; if (n && c >= 5 && !LF_JUNK.test(n)) out[n] = Math.max(out[n] || 0, c); }
    return Object.keys(out).length ? out : null; },
  /* → {tag: weight} from listeners' tags (count is 0–100 relative to the top tag), or null */
  async artistTags(name, mbid) { const d = await this.call("artist.gettoptags", mbid ? { mbid } : { artist: name }); const out = {};
    for (const t of lfList(d && d.toptags && d.toptags.tag)) { const n = String(t.name || "").toLowerCase().trim(), c = +t.count || 0;
      if (n && c >= 5 && !LF_JUNK.test(n)) out[n] = Math.max(out[n] || 0, c); }
    return Object.keys(out).length ? out : null; }
};
/* ---------- Discogs: release styles (very fine-grained: "UK Drill", "Lo-Fi", "Bachata"…). No key; 25 requests a minute ---------- */
const dgLimit = paced(pacer(.4));
const Discogs = {
  /* an artist's styles across their releases → {style: weight} (styles count fully, broad genres half) */
  /* albums ("masters") first; artists whose records were never grouped into albums (lots of regional music) only have releases.
     "Samy Y Sandra*" is Discogs writing a name the way that record credits it, so a starred name may be the shorter one */
  async styles(name) {
    const want = mnorm(name), out = {}; let n = 0;
    for (const type of ["master", "release"]) {
      const d = await dgLimit(() => getJSON(`https://api.discogs.com/database/search?artist=${encodeURIComponent(name)}&type=${type}&per_page=20`, {}, 15000));
      for (const r of (d && d.results) || []) { const raw = String(r.title || "").split(" - ")[0], who = mnorm(raw.replace(/\*$/, "").replace(/\s*\(\d+\)$/, ""));
        if (who !== want && !who.startsWith(want) && !(raw.endsWith("*") && who.length >= 4 && want.startsWith(who))) continue; n++;
        for (const s of r.style || []) out[s.toLowerCase()] = (out[s.toLowerCase()] || 0) + 1; for (const g of r.genre || []) out[g.toLowerCase()] = (out[g.toLowerCase()] || 0) + .5; }
      if (n) break;
    }
    return n ? out : null;
  }
};
/* ---------- Wikidata: genres of artists, by MusicBrainz artist ID (one query for many artists) ---------- */
const wdLimit = paced(pacer(1));
const WDH = { headers: BROWSER ? { Accept: "application/sparql-results+json" } : { Accept: "application/sparql-results+json", "User-Agent": "MIXER/3 (github.com/nymph-exe/Prendete-Mix)" } };
const Wikidata = {
  async query(q) { const d = await wdLimit(() => getJSON("https://query.wikidata.org/sparql?format=json&query=" + encodeURIComponent(q), WDH, 20000)); return (d.results && d.results.bindings) || []; },
  async genres(mbids) {
    const out = new Map(); const list = [...new Set(mbids.filter(x => /^[0-9a-f-]{36}$/.test(x || "")))];
    for (let i = 0; i < list.length; i += 60) {
      const q = `SELECT ?mb ?gl WHERE { VALUES ?mb { ${list.slice(i, i + 60).map(x => `"${x}"`).join(" ")} } ?a wdt:P434 ?mb; wdt:P136 ?g. ?g rdfs:label ?gl FILTER(lang(?gl)="en") }`;
      try { const d = await wdLimit(() => getJSON("https://query.wikidata.org/sparql?format=json&query=" + encodeURIComponent(q), { headers: BROWSER ? { Accept: "application/sparql-results+json" } : { Accept: "application/sparql-results+json", "User-Agent": "MIXER/3 (github.com/nymph-exe/Prendete-Mix)" } }, 20000));
        for (const b of (d.results && d.results.bindings) || []) { const k = b.mb.value, g = String(b.gl.value).toLowerCase().replace(/ music$/, ""); out.set(k, [...(out.get(k) || []), g]); } } catch {}
    }
    return out;
  }
};

/* ---------- ReccoBeats (audio features + popularity, by ISRC) ---------- */
const rbLimit = pacer(4);
// ISRC is the query key, not a unique row key. Join audio to a specific
// provider recording, then choose a compatible release for each input song.
function rbSound(x) {
  return { e: x.energy, d: x.danceability, v: x.valence, bpm: x.tempo, ac: x.acousticness,
    ins: x.instrumentalness, sc: x.speechiness, k: x.key, m: x.mode, ld: x.loudness };
}
function rbRelease(x, audio) {
  const sp = /^https:\/\/open\.spotify\.com\/track\/[a-zA-Z0-9]{22}$/.test(x.href) ? x.href : null;
  const feature = audio.find(y => {
    if (x.id && y.id && x.id !== y.id) return false;
    if (x.href && y.href && x.href !== y.href) return false;
    return (x.id && x.id === y.id) || (sp && sp === y.href);
  });
  const song = { t: x.trackTitle, a: (x.artists || []).map(a => a.name).filter(Boolean).join("; "),
    dur: Math.round(x.durationMs / 1000) || 0, isrc: x.isrc };
  return { song, values: { ...(feature ? rbSound(feature) : {}), pop: x.popularity, sp, rbV: 1 } };
}
const ReccoBeats = {
  // If Spotify has suspended catalog reads, offer independently matched
  // links for explicit review. These never enter Spotify's verified cache.
  async transferLinks(tracks, rejected = new Set()) {
    const sp = SP() || (typeof require === "function" ? require("./spotify.js") : null);
    const out = new Map(), byCode = new Map();
    for (const t of tracks) {
      if (!/^[A-Z0-9]{12}$/.test(t.isrc) || !t.dur) continue;
      if (!byCode.has(t.isrc)) byCode.set(t.isrc, []);
      byCode.get(t.isrc).push(t);
    }
    const codes = [...byCode.keys()];
    for (let i = 0; i < codes.length; i += 40) {
      const ids = codes.slice(i, i + 40);
      const data = await rbLimit(() => getJSON("https://api.reccobeats.com/v1/track?ids=" + ids.join(","), {}, 8000)).catch(() => null);
      if (!Array.isArray(data?.content)) break;
      for (const x of data.content) {
        if (!ids.includes(x?.isrc) || !x.durationMs || !Array.isArray(x.artists)) continue;
        const { song, values } = rbRelease(x, []);
        if (!values.sp) continue;
        const id = values.sp.split("/").pop();
        if (rejected.has(id)) continue;
        for (const t of byCode.get(x.isrc)) {
          const delta = Math.abs(t.dur - song.dur);
          if (delta > 2 || !sp?.same(t, song)) continue;
          const old = out.get(t);
          if (old && (old.delta < delta || (old.delta === delta && old.pop >= (values.pop || 0)))) continue;
          out.set(t, { ...song, sp: id, delta, pop: values.pop || 0 });
        }
      }
    }
    return out;
  },
  async features(isrcs) {
    const out = new Map(), releases = new Map(), list = [...new Set(isrcs.filter(Boolean))];
    out.checked = new Set();
    for (let i = 0; i < list.length; i += 40) {
      const batch = list.slice(i, i + 40), ids = batch.map(encodeURIComponent).join(",");
      const [f, t] = await Promise.all([
        rbLimit(() => getJSON(`https://api.reccobeats.com/v1/audio-features?ids=${ids}`)).catch(() => null),
        rbLimit(() => getJSON(`https://api.reccobeats.com/v1/track?ids=${ids}`)).catch(() => null)]);
      const group = data => {
        const by = new Map();
        if (Array.isArray(data?.content)) for (const x of data.content) if (x?.isrc) {
          if (!by.has(x.isrc)) by.set(x.isrc, []);
          by.get(x.isrc).push(x);
        }
        return by;
      };
      const sounds = group(f), records = group(t);
      for (const code of batch) {
        if (Array.isArray(f?.content) && Array.isArray(t?.content)) out.checked.add(code);
        const audio = sounds.get(code) || [], rows = (records.get(code) || []).map(x => rbRelease(x, audio));
        releases.set(code, rows);
        // A raw lookup is only meaningful for one row. The engine always
        // uses forTrack, even where the catalog returned a single result.
        if (rows.length === 1 && audio.length <= 1) out.set(code, rows[0].values);
        if (!rows.length && audio.length === 1) out.set(code, rbSound(audio[0]));
      }
    }
    out.forTrack = t => {
      const sp = SP() || (typeof require === "function" ? require("./spotify.js") : null);
      const eligible = (releases.get(t.isrc) || []).filter(r => sp?.same?.(t, r.song));
      if (!eligible.length) return null;
      const linked = sp.verified?.(t) ? "https://open.spotify.com/track/" + t.spid : null;
      const delta = r => t.dur && r.song.dur ? Math.abs(t.dur - r.song.dur) : 7;
      const rank = r => (linked && linked === r.values.sp ? 100 : 0) + (r.values.e != null ? 20 : 0)
        + (Core.norm(t.t) === Core.norm(r.song.t) ? 8 : 0) - delta(r);
      eligible.sort((a, b) => rank(b) - rank(a) || (b.values.pop || 0) - (a.values.pop || 0) ||
        String(a.values.sp).localeCompare(String(b.values.sp)));
      return { ...eligible[0].values };
    };
    return out;
  }
};

/* ---------- every catalog at once ----------
   A song search asks Deezer, Apple Music and (when connected) Spotify together and merges what they know about each song: Deezer's
   record is the base (ids, preview, popularity), Apple Music adds songs Deezer doesn't carry, Spotify adds exact links, ISRCs and
   explicit flags, and songs only Spotify found are looked up on Deezer by ISRC. One song = same title and lead artist (and version). */
const SP = () => G.Spotify || null;
const songKey = t => Core.norm(Core.baseTitle ? Core.baseTitle(t.t) || t.t : t.t) + "|" + Core.norm(Core.firstArtist(t.a)) + "|" + Core.versionTags(t.t).join(",");
/* same title, artist and version can still be two recordings: an explicit and a clean edit, or two cuts minutes apart. Those stay apart,
   so a clean edit's Spotify link or ISRC never ends up on the explicit song */
const clash = Core.recordingClash;
function mergeInto(base, x) { if (x.sp && SP()?.attach && !SP().attach(base, x)) return base; if (!base.isrc && x.isrc) base.isrc = x.isrc; if (!base.exp && x.exp) base.exp = x.exp; if (x.spx != null && base.spx == null) base.spx = x.spx; if (!base.prev && x.prev) { base.prev = x.prev; base.prevAt = x.prevAt || Date.now(); }
  if (!base.cov && x.cov) base.cov = x.cov; if (x.it && !base.it) { base.it = x.it; base.am = x.link; } return base; }
async function searchAll(q, limit = 15) {
  const sp = SP(); const [dzr, itr, spr] = await Promise.all([Deezer.search(q, limit).catch(() => null), ITunes.search(q, limit).catch(() => null), sp && sp.ready() ? sp.searchTracks(q, 10).catch(() => null) : null]);
  if (dzr === null && itr === null && !spr) { const e = new Error("offline"); e.code = "OFFLINE"; throw e; }
  const out = [], by = new Map(); const twin = t => (by.get(songKey(t)) || []).find(x => !clash(x, t)) || null;
  const put = t => { const have = twin(t); if (have) return mergeInto(have, t); const k = songKey(t); by.set(k, (by.get(k) || []).concat([t])); out.push(t); return t; };
  (dzr || []).forEach(put);
  let extra = dzr && dzr.length ? 5 : limit; /* songs Deezer doesn't carry: a few, after Deezer's, so Apple's versions don't crowd the list */
  (itr || []).forEach(t => { const have = twin(t); if (have) mergeInto(have, t); else if (extra-- > 0) put(t); });
  const spOnly = []; (spr || []).forEach(t => { const have = twin(t); if (have) mergeInto(have, t); else spOnly.push(t); });
  /* songs only Spotify found: the same recording on Deezer by its ISRC, so it can be played and saved like any other */
  const resolved = await Promise.all(spOnly.slice(0, 5).map(async x => {
    const d = x.isrc && await Deezer.byIsrc(x.isrc).catch(() => null);
    return d && (!sp.same || sp.same(d, x)) ? mergeInto(d, x) : null;
  }));
  resolved.filter(Boolean).forEach(put);
  const unresolved = spOnly.filter((x, i) => !resolved[i] && !twin(x));
  return { tracks: out, unresolved, from: { deezer: dzr !== null, apple: itr !== null, spotify: !!spr } };
}
/* ---------- verification: AI/pasted picks must map to a real catalog track ---------- */
/* null = searched and not found; throws OFFLINE when no catalog could be reached, so callers never report "not found" for songs that weren't checked */
/* Deezer and (when connected) Spotify are asked together; a song Spotify knows by ISRC is then found on Deezer exactly. Apple Music
   is asked only when neither has it: its search allows about 20 requests a minute, too few to ask for every song */
async function resolve(title, artist, { enrich = true } = {}) {
  let r = null, fails = 0; const sp = SP(), spOn = !!(sp && sp.ready());
  /* another edition than the one asked for ("Moon (Live)" for "Moon") isn't the song yet: the other catalogs are asked first, and it's
     kept only when none has the asked edition (audit 12 Dec 2026) */
  const want = new Set(Core.versionTags(title)), other = x => !!(x && x.t && Core.versionTags(x.t).some(v => !want.has(v)));
  const d = await Deezer.find(title, artist).catch(() => { fails++; return null; }); r = other(d) ? null : d;
  /* Deezer missed it: Spotify by title and artist, then Deezer by that song's ISRC and recording metadata */
  let viaIsrc = null; if (!r && spOn) { const probe = { t: title, a: artist }; await sp.match(probe).catch(() => null);
    if (probe.isrc) { r = await Deezer.byIsrc(probe.isrc).catch(() => null); if (other(r) || (r && sp.same && !sp.same(r, probe.spProof || probe))) r = null; if (r) viaIsrc = probe; } }
  if (!r) { try { r = await ITunes.find(title, artist); if (other(r)) r = null; } catch { fails++; } }
  if (!r && other(d)) r = d;
  if (!r) { if (fails === 2) { const e = new Error("offline"); e.code = "OFFLINE"; throw e; } return null; }
  if (r.dz) { try { const full = r.full ? r : await Deezer.track(r.dz); if (full) r = full; } catch {} }
  /* the Spotify link belongs to this exact recording: found by its ISRC, or matched to it with its length and explicit flag known.
     (A match made from the title and artist alone could be the clean edit or another cut, and would then be saved to Spotify.) */
  if (viaIsrc && viaIsrc.spProof) sp.attach(r, viaIsrc.spProof);
  else if (spOn && !sp.restore?.(r) && enrich) await sp.match(r).catch(() => null);
  return r;
}
async function complete(t) { if (t.dz && !t.full) { try { const f = await Deezer.track(t.dz); if (f) return Object.assign(t, f, { full: true }); } catch {} } return t; }

/* ---------- LRCLIB lyrics → language ---------- */
/* LRCLIB is a free community service: keep a gentle pace, and when it says "slow down" (429) every lyrics request pauses */
/* LRCLIB turns faster callers away (429): at 4 a second, about 1 lookup in 7 came back empty after its retries.
   1.5 a second (search 0.75) finds them all and takes about as long, because fewer requests have to wait and retry. */
const lrLimit = pacer(1.5), lrsLimit = pacer(.75); let lrPause = 0;
async function lrGet(url, lim) {
  for (let i = 0; ; i++) {
    const w = lrPause - Date.now(); if (w > 0) await sleep(w);
    try { return await lim(() => getJSON(url, {}, 12000)); }
    catch (e) { if (e.status === 404) return null; if (i >= 3 || !(e.status === 429 || e.status >= 500 || !e.status)) throw e;
      const wait = Math.max(2000, (e.retryAfter || 0) * 1000) * (i + 1); if (e.status === 429) lrPause = Math.max(lrPause, Date.now() + wait); await sleep(wait); }
  }
}
const LRCLIB = {
  /* {text, instrumental} when found, null when the song isn't in LRCLIB, undefined when it couldn't be checked right now */
  async lyrics(t, deep = true) {
    const title = String(t.t || "").replace(/\s*[\(\[](feat|ft|with)\.?\s[^\)\]]*[\)\]]/ig, "").trim(), artist = Core.firstArtist(t.a), enc = encodeURIComponent;
    try {
      const d = await lrGet(`https://lrclib.net/api/get?artist_name=${enc(artist)}&track_name=${enc(title)}${t.dur ? "&duration=" + t.dur : ""}`, lrLimit);
      if (d) return { text: d.plainLyrics || "", instrumental: !!d.instrumental };
      if (!deep) return null;
      const s = await lrGet(`https://lrclib.net/api/search?track_name=${enc(title)}&artist_name=${enc(artist)}`, lrsLimit);
      const c = (s || []).filter(x => match(title, artist, { t: x.trackName, a: x.artistName })).sort((a, b) => Math.abs((a.duration || 0) - (t.dur || 0)) - Math.abs((b.duration || 0) - (t.dur || 0)))[0];
      return c ? { text: c.plainLyrics || "", instrumental: !!c.instrumental } : null;
    } catch { return undefined; }
  }
};
const LANG_NAMES = { es: "Spanish", en: "English", pt: "Portuguese", fr: "French", it: "Italian", de: "German", ko: "Korean", ja: "Japanese", zh: "Chinese", ru: "Russian", ar: "Arabic", hi: "Hindi", tr: "Turkish", nl: "Dutch", ca: "Catalan", id: "Indonesian", tl: "Tagalog", pl: "Polish", ro: "Romanian", sv: "Swedish", el: "Greek", he: "Hebrew", th: "Thai", vi: "Vietnamese" };
const SW = {
  en: "the and you i my your it is on that this with for we be are what all just like got know when but now up get go she he they do don't can't i'm it's you're to of out down back never need how time way gonna wanna gotta tonight feel make let love night think tell see say only ever where why who been have has had would could should because about over into them their there these those our ain't i'll i've",
  es: "el los las y pero yo tú tu eres estoy quiero mi muy porque cuando también ahora aquí mucho bien voy ella él nosotros conmigo contigo otra vez bebé noche corazón hoy siempre tengo hace hacer puedo dime mami pa' perreo baila dale ya sola sin con una lo le del al ese esa esto eso así más qué cómo dónde quieres tienes sabes tus mis sus están hay fue vamos mujer calle fiesta mientras después antes nadie nunca todo de la que en me te se no",
  pt: "você voce não nao eu meu minha com uma isso é está tá ta mais mas então sem pra pro também muito sua seu ele ela nós vai vou tô gente coisa quero sou já olha beijo coração saudade amanhã hoje sempre ninguém alguém tudo agora aqui quando onde fazer tem tenho nossa vamos mim dela dele num numa essa esse nunca todo e da do de o os as no na que se me te um ao bem vem aí ai lá novinha bunda chão",
  fr: "je il elle nous vous les des une est et pas mais moi toi avec pour dans ce qui c'est j'ai oui ne sur au du mon ma ton ta ça comme tout rien suis veux fait plus quand bien aussi encore toujours jamais cœur nuit de la que en me te se un le on y",
  it: "il che non sono ti mi ma per della sei io noi voi questo questa quello come cosa perché amore ancora sempre niente più già anche ciao bella cuore notte gli una di da e lo la se me te un in",
  de: "ich du und nicht die der das ist ein eine mit mich dich mir dir wir ihr sie auf für auch wie was noch nur mein dein liebe immer nacht kein schon aber wenn ja so will in"
};
const SWI = new Map(); for (const [l, ws] of Object.entries(SW)) for (const w of ws.split(" ")) { if (!SWI.has(w)) SWI.set(w, []); SWI.get(w).push(l); }
/* Script share for non-Latin alphabets + function-word frequency for Latin ones. Returns null when there's too little text. */
/* Lyrics language. franc (vendor/franc.min.js, MIT) reads the lyrics a few lines at a time and each part votes by its length;
   a close call between Spanish, Portuguese, Catalan, Italian or French goes to the word lists below. On 72 songs in 12 languages
   with known languages, franc got the main language right for 69, the word lists alone for 64 (Turkish, Dutch, Catalan and
   Indonesian were the misses). Without franc loaded, the word lists answer alone. */
const ISO3 = { spa: "es", eng: "en", por: "pt", fra: "fr", ita: "it", deu: "de", kor: "ko", jpn: "ja", cmn: "zh", rus: "ru", arb: "ar", hin: "hi", tur: "tr", nld: "nl", pol: "pl", swe: "sv", cat: "ca", ron: "ro", ind: "id", tgl: "tl", vie: "vi", tha: "th", heb: "he", ell: "el", ukr: "uk", ces: "cs", hun: "hu", fin: "fi", dan: "da", nob: "no", yor: "yo", hau: "ha", zul: "zu", swh: "sw", jav: "jv", ben: "bn", urd: "ur", pan: "pa", tam: "ta", tel: "te", fas: "fa", zlm: "ms", hat: "ht", pcm: "pcm" };
const ISO3_ONLY = Object.keys(ISO3), ROMANCE = new Set(["spa", "por", "cat", "ita", "fra"]);
function detectLang(text) {
  const F = G.Franc || (!BROWSER && typeof require !== "undefined" ? (() => { try { require("../vendor/franc.min.js"); } catch {} return G.Franc; })() : null); if (!F) return wordLang(text);
  /* franc needs room: under 300 characters the word lists are surer. A long line is cut at its commas and stops */
  const raw = String(text || ""); if (raw.replace(/\s+/g, " ").trim().length < 300) return wordLang(text);
  const lines = raw.split(/\n+/).flatMap(l => (l.length > 220 ? l.split(/(?<=[,.;!?])\s+/) : [l])).map(x => x.trim()).filter(Boolean); if (!lines.length) return null;
  const parts = []; let cur = ""; for (const l of lines) { cur += (cur ? " " : "") + l; if (cur.length >= 220) { parts.push(cur); cur = ""; } } if (cur.length >= 60 || !parts.length) parts.push(cur); /* about 4 lines each */
  const votes = {}; let total = 0;
  for (const c of parts) { const all = F.francAll(c, { only: ISO3_ONLY, minLength: 20 }); if (!all.length || all[0][0] === "und") continue;
    let top = all[0][0]; if (ROMANCE.has(top) && all[1] && ROMANCE.has(all[1][0]) && all[0][1] - all[1][1] < .04) { const w = wordLang(c); const k = w && ISO3_ONLY.find(x => ISO3[x] === w.main); if (k === all[0][0] || k === all[1][0]) top = k; }
    votes[top] = (votes[top] || 0) + c.length; total += c.length; }
  if (!total) return wordLang(text);
  const ranked = Object.entries(votes).sort((a, b) => b[1] - a[1]);
  return { main: ISO3[ranked[0][0]], langs: ranked.filter(([, v]) => v / total >= .2).slice(0, 3).map(([k]) => ISO3[k]), conf: ranked[0][1] / total };
}
function wordLang(text) {
  const s = String(text || ""); const cnt = re => (s.match(re) || []).length;
  const sc = { ko: cnt(/[\uac00-\ud7af\u1100-\u11ff]/g), kana: cnt(/[\u3040-\u30ff]/g), han: cnt(/[\u4e00-\u9fff]/g), ru: cnt(/[\u0400-\u04ff]/g), ar: cnt(/[\u0600-\u06ff]/g), hi: cnt(/[\u0900-\u097f]/g) };
  const latin = cnt(/[a-zà-ÿ]/gi); const share = {};
  if (sc.ko) share.ko = sc.ko * 2.5; if (sc.kana) share.ja = (sc.kana + sc.han) * 2; else if (sc.han) share.zh = sc.han * 2.5; ["ru", "ar", "hi"].forEach(k => { if (sc[k]) share[k] = sc[k]; });
  const hits = {}, uniq = {}; let sum = 0, usum = 0;
  for (const w of s.toLowerCase().replace(/[’`]/g, "'").match(/[a-zà-ÿœç']+/g) || []) { const ls = SWI.get(w); if (!ls) continue; ls.forEach(l => (hits[l] = (hits[l] || 0) + 1 / ls.length)); sum++; if (ls.length === 1) { uniq[ls[0]] = (uniq[ls[0]] || 0) + 1; usum++; } }
  if (sum >= 6) for (const [l, n] of Object.entries(hits)) share[l] = (share[l] || 0) + latin * (n / sum);
  const tot = Object.values(share).reduce((a, b) => a + b, 0); if (!tot || (sum < 6 && tot < 20)) return null;
  const ranked = Object.entries(share).map(([l, n]) => [l, n / tot]).sort((a, b) => b[1] - a[1]);
  /* a second language needs words of its own, not just the small words it shares with the first ("de", "que", "me" in French and Spanish) */
  const own = l => l === ranked[0][0] || ["ko", "ja", "zh", "ru", "ar", "hi"].includes(l) || ((uniq[l] || 0) >= 4 && (uniq[l] || 0) / Math.max(1, usum) >= .15);
  return { main: ranked[0][0], langs: ranked.filter(([l, x]) => x >= 0.2 && own(l)).slice(0, 3).map(([l]) => l), conf: ranked[0][1] };
}
async function languageOf(t, deep = true) {
  if (!t.lang && t.id) { const c = LANGS.get(t.id); if (c) t.lang = c; }
  /* settled by lyrics, or by a full search; a guess from the title after a quick lookup is checked again when a full search is asked for */
  if (t.lang && (t.lang.src === "lyrics" || t.lang.src === "instrumental" || !deep || t.lang.deep)) return t.lang;
  const r = await languageOf0(t, deep); if (r && t.id) LANGS.set(t.id, r); return r;
}
async function languageOf0(t, deep) {
  if (!deep && quickEmpty(t)) { const g = guessLang(t.t); return (t.lang = g ? { main: g, langs: [g], src: "title", deep } : { main: null, langs: [], src: "unknown", deep }); }
  const ly = await LRCLIB.lyrics(t, deep);
  if (ly === undefined) return null;
  if (ly && ly.instrumental) { noteThemes(t, null); return (t.lang = { main: null, langs: [], src: "instrumental" }); }
  const d = ly && ly.text ? detectLang(ly.text) : null;
  /* the lyrics are here anyway: what they're about, for free. A quick lookup that found nothing settles nothing (a full search may) */
  if ((ly && ly.text) || deep) noteThemes(t, d && ly && ly.text && Th() ? ly.text : null, d && d.main); else if (ly && t.id) QUICK_EMPTY.set(t.id, Date.now());
  if (d) return (t.lang = { main: d.main, langs: d.langs, src: "lyrics" });
  const g = guessLang(t.t); return (t.lang = g ? { main: g, langs: [g], src: "title", deep } : { main: null, langs: [], src: "unknown", deep });
}

/* what the lyrics are about and how they treat it, read once from the text (the text itself isn't kept) */
function noteThemes(t, text, lang) { const v = text && Th() ? Th().of(text, lang) : null, r = v && Th().treatment ? Th().treatment(text, lang) : null;
  t.th = v || null; t.trt = r || null; if (t.id) THEMES.set(t.id, packTh(v, r)); }
/* what a song's lyrics are about: from the cache, or LRCLIB (which also settles its language when that's still open) */
/* songs whose quick lookup found an entry with no text: not asked again quickly for six hours (a full search still runs) */
const QUICK_EMPTY = new Map(); const quickEmpty = t => t.id && Date.now() - (QUICK_EMPTY.get(t.id) || 0) < 6 * 3600e3;
async function themesOf(t, deep = true) {
  if (t.th !== undefined) return t.th; if (!Th()) return null; if (!deep && quickEmpty(t)) return null;
  const c = t.id ? THEMES.get(t.id) : undefined; if (c !== undefined) { t.trt = unpackTr(c); return (t.th = unpackTh(c)); }
  const ly = await LRCLIB.lyrics(t, deep); if (ly === undefined) return null; /* couldn't check right now: try again another time */
  if (!ly) { if (deep) noteThemes(t, null); return null; } /* a quick lookup's miss isn't "no lyrics": a full search may still find them */
  if (ly.instrumental) { noteThemes(t, null); return null; }
  if (!ly.text) { if (deep) noteThemes(t, null); else if (t.id) QUICK_EMPTY.set(t.id, Date.now()); return null; } /* an entry with no text after a quick lookup settles nothing */
  const d = detectLang(ly.text); if (d && (!t.lang || t.lang.src !== "lyrics")) { t.lang = { main: d.main, langs: d.langs, src: "lyrics" }; if (t.id) LANGS.set(t.id, t.lang); }
  noteThemes(t, d ? ly.text : null, d && d.main); return t.th;
}
/* ---------- language hint from a title, used only when a song has no lyrics on file ---------- */
const LW = {
  es: "el la los las de del que mi tu te me se yo amor corazon noche baila bailar perreo quiero dime sin con por para como eres vida dale mami papi bebe nena loco loca solo una uno otra vez todo nada fuego calor besos beso cuerpo luna cielo hoy ahora siempre nunca mas tiempo pa ella el pregunto bonito bonita hermosa falta querer quererte ojos boca quien donde cuando nadie contigo conmigo mujer chica fiesta noches dias mentiras olvidarte extrano perdon volver sola mio mia tuya tuyo esto eso ese esa aqui bien malo mala buena bueno dios hay tengo tienes quieres sabes puedo voy vamos ven mira deja tus sus nos pero porque tambien muy mucho poco despues antes luz mar sol agua sangre calle barrio gente cancion corazones lagrimas recuerdos adios hasta luego manana tarde verano invierno primavera amigo amiga amigos hermano hombre chingon morra plebe compa jefe pistola bandido corrido tumbado".split(" "),
  en: "the you me my your i im love baby girl boy night dance it is on in of to and we all up down get got like just dont cant wanna gonna feel time back go no yeah oh".split(" "),
  pt: "voce nao eu meu minha amor coracao beijo saudade danca vai com sem pra tudo nada agora sempre seu sua garota menina muito vem noite ele isso essa esse nossa pro ta mais ate entao pego obrigado olhar sozinho saudades".split(" "),
  fr: "je tu le les des une pas moi toi mon ma amour coeur nuit danse".split(" ")
};
/* letters and scripts that belong to one language (family): a Turkish "ı", a Polish "ł", Hangul */
const LETTERS = [[/[\uac00-\ud7af]/, "ko"], [/[\u3040-\u30ff]/, "ja"], [/[\u4e00-\u9fff]/, "zh"], [/[\u0400-\u04ff]/, "ru"], [/[\u0600-\u06ff]/, "ar"], [/[\u0900-\u097f]/, "hi"],
  [/[\u0370-\u03ff]/, "el"], [/[\u0590-\u05ff]/, "he"], [/[\u0e00-\u0e7f]/, "th"], [/[ıİşŞğĞ]/, "tr"], [/[łŁąęśźżńćĄĘŚŹŻŃĆ]/, "pl"], [/[ěřůĚŘŮ]/, "cs"], [/[ăĂșȘțȚ]/, "ro"], [/[ãõÃÕ]/, "pt"], [/ß/, "de"]];
const LSHARED = new Set("de se te me tu mi amor tudo nada sem com sempre agora".split(" "));
function guessLang(title, lettersOnly) {
  const raw = String(title || ""); if (/[ñ¿¡]/i.test(raw)) return "es";
  for (const [re, l] of LETTERS) if (re.test(raw)) return l;
  if (lettersOnly) return null;
  const toks = mnorm(raw).split(" ").filter(Boolean); if (!toks.length) return null;
  /* small words Spanish and Portuguese share count half */
  const sc = {}; for (const [l, ws] of Object.entries(LW)) sc[l] = toks.filter(w => ws.includes(w)).reduce((n, w) => n + ((l === "es" || l === "pt") && LSHARED.has(w) ? .5 : 1), 0);
  /* Spanish spelling: "-ción", or an acute accent with none of Portuguese's marks (ç, ã, õ, ê, ô, nh, lh) or Italian's grave accents */
  if (/ci[oó]n\b/i.test(raw) && !/ção/i.test(raw)) sc.es += 2;
  else if (/[áéíóú]/i.test(raw) && !/[çãõêôàèìòù]|nh|lh/i.test(raw) && !/\b(voc[eê]|n[aã]o|s[oó]|j[aá]|a[ií]|caf[eé])\b/i.test(raw)) sc.es += 1;
  const best = Object.entries(sc).sort((a, b) => b[1] - a[1]); if (!best[0][1] || best[0][1] === best[1][1]) return null; return best[0][0];
}

const API = { deezerDown, deezerReachable, net: () => Object.assign({}, NET), netRun, SONG_V, SongTable, recordingHints, searchAll, songKey, clash, get Spotify() { return SP(); }, SETTINGS, STORES, store, limiter, pacer, sleep, https, getJSON, postJSON, mnorm, match, expOf, dz, setRelay, relay: relayStats, prevLeft, freshPrev, Deezer, ITunes, MusicBrainz, ListenBrainz, Similar, LastFm, LB, Discogs, Wikidata, ReccoBeats, LRCLIB, LANG_NAMES, detectLang, languageOf, themesOf, resolve, complete, guessLang };
G.Catalog = API;
if (typeof module !== "undefined") module.exports = API;
})(typeof window !== "undefined" ? window : globalThis);
