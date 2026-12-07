/* MIXER — blind assessment, an opt-in research mode (Settings → Research). It compares ways of finding songs that belong with a set
   of starting songs: A, the built-in song table as Classic uses it; B, the same table plus a song embedding learned from the same
   listening data; E, the embedding alone. (B's top songs are mostly A's: on 300 held-out listening sessions they shared 4.1 of 5,
   while A and E shared 0.2. So E carries the comparison, and B is reported beside it.) The person rating hears each song without
   knowing which method found it.

   The protocol is fixed in PROTOCOL and recorded with every round. A round keeps the version it was built under, and is shown and
   analysed by that version's rules: v1 (the pilot's, as registered) is kept exactly; v2 applies to rounds built from now on.
   - every method gets the same starting songs (those in the song table: the "effective" seeds), the same song universe, the same
     exclusions (the starting songs, and in v2 every artist any starting song credits), one song per artist, and the same number of
     songs, found on Deezer the same way;
   - a round is built once and then frozen: its songs, order and data versions are stored; rating changes nothing in a playlist and
     nothing a recommender reads; adding a song to a playlist from here is recorded and doesn't alter the round;
   - two popularity-matched random songs per set (controls) and two songs far from the starting songs' listening community but close
     in sound (probes) are mixed in, for the questions the comparison alone can't answer;
   - which method found a song is shown only once the round is complete.
   v2 adds: a blinding condition fixed for the whole round (titles shown from the start, or hidden until the first answer with no way
   round it); every credited artist excluded; a rule for sets where a list has nothing eligible; p-values for any number of sets; a t
   interval over sets; build timings, checkpoints and request limits; up to 64 sets over several sittings. */
"use strict";
(function (G) {
const Core = G.Core || require("./core.js"), Cat = G.Catalog || require("./catalog.js");
const BROWSER = typeof document !== "undefined";
/* v1, as registered before the pilot was rated. Never changed: rounds built under it are analysed by it */
const PROTOCOL_V1 = Object.freeze({ v: 1, perMethod: 5, controls: 2, probes: 2, minSets: 6, maxSets: 12, seedsMin: 3, seedsMax: 5, embWeight: 1, rankDiscount: .06, listLen: 40,
  nearShare: .02, farShare: .5, probePool: 24, examine: 60 });
/* v2, for rounds built from now on (not yet registered for a confirmatory round). Same lists and scoring as v1; what changed:
   conditions: the blinding condition, chosen for the whole round at build;
   exactUpTo, mcDraws, mcSeed: the sign-flip test is exact up to 20 sets, and beyond that uses 200,000 seeded random sign patterns;
   interval, level: a t interval over sets (the percentile bootstrap covers too little with few sets);
   credits: every credited artist of every starting song is excluded; noEligible: a set where a list found no eligible song is left
   out of that list's contrasts, and counted;
   timeoutMs, ahead: a lookup gives up after 15 s, and up to 4 run at once;
   sound: whether sound data is worked out in the browser from previews (off: only stored sound data is used);
   sittingSets: sets per sitting */
const PROTOCOL_V2 = Object.freeze(Object.assign({}, PROTOCOL_V1, { v: 2, maxSets: 64, conditions: ["identity-visible", "identity-hidden"],
  exactUpTo: 20, mcDraws: 200000, mcSeed: 20261201, interval: "t", level: .95, credits: "all", noEligible: "leave out", timeoutMs: 15000, ahead: 4, sound: false, sittingSets: 6 }));
const PROTOCOL = PROTOCOL_V2, PROTOCOLS = { 1: PROTOCOL_V1, 2: PROTOCOL_V2 };
const versionOf = round => (round && round.v >= 2 ? 2 : 1);
const protocolOf = round => PROTOCOLS[versionOf(round)];
const CONDITIONS = PROTOCOL_V2.conditions;

/* ---------- seeded randomness: a round's order and its random songs follow from its seed ---------- */
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function shuffleWith(a, r) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
/* v2: each set has its own seed, so a build resumed after an interruption gives every set what an uninterrupted build would */
const setSeed = (seed, si) => (seed + Math.imul(si + 1, 0x9E3779B1)) >>> 0;

/* ---------- the embedding (data/emb, built by dev/tools/lbemb.py) ---------- */
let EMB = null;
const embGet = (f, bin) => (BROWSER ? fetch("data/emb/" + f + "?v=" + (Cat.SONG_V || "") + ".1").then(r => { if (!r.ok) throw Object.assign(new Error("embedding file " + r.status), { code: "EMB" }); return bin ? r.arrayBuffer() : r.json(); })
  : Promise.resolve().then(() => { const b = require("fs").readFileSync(require("path").join(__dirname, "../data/emb", f)); return bin ? b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) : JSON.parse(b.toString("utf8")); }));
async function loadEmbedding(onProgress) {
  if (EMB) return EMB;
  const meta = await embGet("meta.json"); const rows = new Int8Array(meta.songs * meta.dims);
  for (let i = 0; i < meta.files; i++) { rows.set(new Int8Array(await embGet(i.toString(16).padStart(3, "0") + ".bin", true)), i * meta.perFile * meta.dims); if (onProgress) onProgress(i + 1, meta.files); }
  EMB = fromRows(meta, rows); return EMB;
}
/* rows: signed bytes, dims per song; inv: 1 / each row's length, so a dot product with a unit vector is a cosine */
function fromRows(meta, rows) { const n = meta.songs, d = meta.dims, inv = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let k = i * d; k < (i + 1) * d; k++) s += rows[k] * rows[k]; inv[i] = s ? 1 / Math.sqrt(s) : 0; }
  return { meta, rows, inv, n, d }; }
async function sha16(text) {
  if (BROWSER) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("").slice(0, 16); }
  return require("crypto").createHash("sha256").update(text, "utf8").digest("hex").slice(0, 16); }
/* the embedding and the song table must number songs alike: the same number of songs, and the same names at the start, the middle
   and the end (1,000 each; the fingerprint is lbemb.py's "order2") */
function orderSample(n) { const k = Math.min(1000, n), mid = Math.floor(n / 2); const ids = [];
  for (let i = 0; i < k; i++) ids.push(i); for (let i = mid; i < Math.min(n, mid + k); i++) ids.push(i); for (let i = Math.max(0, n - k); i < n; i++) ids.push(i); return ids; }
async function orderMatches(E) {
  if (!E.meta.order2) return false; const ids = orderSample(E.n); const names = await Promise.all(ids.map(i => Cat.SongTable.nameOf(i)));
  if (names.some(x => !x)) return false; if (await Cat.SongTable.nameOf(E.n)) return false; /* the table has more songs than the embedding */
  return (await sha16(names.map(x => x[0] + "|" + x[1]).join("\n"))) === E.meta.order2; }

/* ---------- the two methods ---------- */
/* A: as Classic uses the table (engines.js noteList): each starting song's neighbours scaled to the list's best, discounted by rank, summed */
function scoreTable(lists, disc = PROTOCOL.rankDiscount) { const m = new Map();
  for (const l of lists) { if (!l || !l.length) continue; const best = l[0].score || 1; l.forEach((x, i) => m.set(x.id, (m.get(x.id) || 0) + (x.score / best) / (1 + disc * i))); }
  return m; }
/* the starting songs' centre in the embedding, as a unit vector */
function centroid(E, ids) { const c = new Float32Array(E.d);
  for (const id of ids) { if (id == null || id >= E.n || !E.inv[id]) continue; for (let k = 0; k < E.d; k++) c[k] += E.rows[id * E.d + k] * E.inv[id]; }
  let s = 0; for (let k = 0; k < E.d; k++) s += c[k] * c[k]; s = Math.sqrt(s) || 1; for (let k = 0; k < E.d; k++) c[k] /= s; return c; }
function cosAll(E, c) { const out = new Float32Array(E.n);
  for (let i = 0; i < E.n; i++) { let s = 0; const o = i * E.d; for (let k = 0; k < E.d; k++) s += E.rows[o + k] * c[k]; out[i] = s * E.inv[i]; } return out; }
/* B: the table's scores scaled to their best, plus w x (closeness + 1) for every song (the benchmark's "tabsvd1") */
function scoreEmb(tab, cos, w = PROTOCOL.embWeight) { const out = new Float32Array(cos.length); let mx = 0; for (const v of tab.values()) mx = Math.max(mx, v);
  for (let i = 0; i < cos.length; i++) out[i] = w * (cos[i] + 1); if (mx) for (const [id, v] of tab) if (id < out.length) out[id] += v / mx; return out; }
/* ids by score, best first: from a Map (A) or a full array (B, only the best `keep`) */
function ranked(sc, keep = 2000) {
  if (sc instanceof Map) return [...sc].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([id]) => id);
  const idx = Array.from({ length: sc.length }, (_, i) => i); idx.sort((a, b) => sc[b] - sc[a] || a - b); return idx.slice(0, keep); }
/* how close a song sits to the starting songs, as the share of the universe that sits closer (0 = closest) */
function closenessRank(cos) { const s = Float32Array.from(cos).sort(); return v => { let lo = 0, hi = s.length; while (lo < hi) { const m = (lo + hi) >> 1; if (s[m] <= v) lo = m + 1; else hi = m; } return (s.length - lo) / s.length; }; }

/* ---------- credited artists (v2) ---------- */
/* Every artist a song credits. Deezer's contributors are taken as they are. Otherwise names are read from the artist and title fields:
   "feat.", "ft." and "featuring", and "(with …)" in brackets in a title, always mark another artist. "&", " x ", "×", commas and " with "
   in an artist field may join two artists or be part of one name ("Tyler, The Creator", "Simon & Garfunkel"), so no guess is made: the
   whole name is kept, and its parts are kept apart as "maybe" names. A maybe name counts only against a name the other side credits on
   its own (a seed "Artist 1 & Artist 2" excludes a song by "Artist 2", but a song by "Artist 2 & Artist 3" isn't excluded by it).
   A bare "with" in a title is part of the title ("Stay With Me") and isn't read. */
const MARKS = /\s+(?:feat\.?|ft\.?|featuring)\s+/i;
const JOINS = /\s*(?:,|，|、|&|＆|×)\s*|\s+(?:x|with)\s+/i;
function creditsOf(artist, title, contributors) {
  const whole = new Set(), maybe = new Set();
  const field = s => { for (const seg of String(s || "").split(/\s*;\s*/).flatMap(x => x.split(MARKS))) { const k = Core.norm(seg); if (!k) continue; whole.add(k);
    const parts = seg.split(JOINS).map(Core.norm).filter(Boolean); if (parts.length > 1) parts.forEach(p => maybe.add(p)); } };
  field(artist);
  const tt = String(title || "");
  for (const m of tt.matchAll(/[\(\[]\s*(?:feat\.?|ft\.?|featuring|with)\s+([^\)\]]+)[\)\]]/gi)) field(m[1]);
  const tail = /\s(?:feat\.?|ft\.?|featuring)\s+(.+)$/i.exec(tt.replace(/\s*[\(\[][^\)\]]*[\)\]]/g, "")); if (tail) field(tail[1]);
  for (const c of contributors || []) { const k = Core.norm(c); if (k) whole.add(k); }
  for (const k of whole) maybe.delete(k);
  return { whole, maybe };
}
function mergeCredits(list) { const out = { whole: new Set(), maybe: new Set() }; for (const c of list) { c.whole.forEach(k => out.whole.add(k)); c.maybe.forEach(k => out.maybe.add(k)); }
  for (const k of out.whole) out.maybe.delete(k); return out; }
/* the name two credit lists share, or null */
function creditClash(a, b) { for (const k of a.whole) if (b.whole.has(k) || b.maybe.has(k)) return k; for (const k of a.maybe) if (b.whole.has(k)) return k; return null; }

/* the first `need` songs of a ranking that pass the round's rules and are found on Deezer (v1, as registered). Rules, the same for every
   method: not a starting song, not by a starting song's artist, one song per artist, not already in the round's other list for this
   set when `taken` says so (it never does for A and B: a song both find is shown once and counts for both) */
async function firstPlayable(order, need, o) {
  const out = [], seenA = new Set(), log = { examined: 0, notFound: 0, failed: 0, skipped: 0 };
  for (const id of order) {
    if (out.length >= need || log.examined >= o.examine) break;
    if (o.exclIds.has(id) || (o.taken && o.taken.has(id))) { log.skipped++; continue; }
    const nm = await o.nameOf(id); if (!nm) { log.skipped++; continue; }
    const ak = Core.norm(Core.firstArtist(nm[1])); if (!ak || o.exclArtists.has(ak) || seenA.has(ak)) { log.skipped++; continue; }
    log.examined++;
    let t = null; try { t = await o.find(nm[0], nm[1]); } catch { log.failed++; continue; } /* couldn't ask (counted apart from "not on Deezer") */
    if (!t) { log.notFound++; continue; }
    if (o.exclArtists.has(Core.norm(Core.firstArtist(t.a)))) { log.skipped++; continue; }
    seenA.add(ak); out.push({ id, t, rank: order.indexOf(id) });
  }
  return { picks: out, log };
}
/* v2: the same rules for every list, the controls and the probe pool. A song is passed over when it's a starting song, when any artist
   it credits is credited by any starting song (checked on the table's name before the lookup, and on Deezer's answer and contributors
   after it), or when the list already has a song by its first artist. Lookups run a few songs ahead of the one being decided, but songs
   are decided strictly in rank order, so the picks and the log are those of one lookup at a time. o.lookup(title, artist, withCredits)
   → { t, contributors } or null; contributors is null when they couldn't be read (the song is then checked on its names alone). A song
   table name that can't be read stops the set (as in v1), rather than passing the song over by chance */
async function pickPlayable(order, need, o) {
  const out = [], seenA = new Set(), log = { examined: 0, notFound: 0, failed: 0, skipped: 0, credit: 0, timeouts: 0, unchecked: 0 };
  const ahead = Math.max(1, o.ahead || 1), withCredits = o.credits !== false, pre = new Map();
  const prelim = i => { if (!pre.has(i)) { const p = (async () => { const id = order[i];
    if (o.exclIds.has(id) || (o.taken && o.taken.has(id))) return { id, skip: "excluded" };
    const nm = await o.nameOf(id); if (!nm) return { id, skip: "name" };
    const ak = Core.norm(Core.firstArtist(nm[1])); if (!ak) return { id, skip: "name" };
    if (creditClash(creditsOf(nm[1], nm[0]), o.seedCredits)) return { id, ak, skip: "credit" };
    return { id, nm, ak }; })(); p.catch(() => {}); pre.set(i, p); } return pre.get(i); };
  for (let i = 0; i < order.length; i++) {
    if (out.length >= need || log.examined >= o.examine) break;
    const c = await prelim(i);
    if (c.skip) { log.skipped++; if (c.skip === "credit") log.credit++; continue; }
    if (seenA.has(c.ak)) { log.skipped++; continue; }
    for (let j = i + 1; j < Math.min(order.length, i + ahead); j++) prelim(j).then(d => { if (!d.skip && !seenA.has(d.ak)) o.lookup(d.nm[0], d.nm[1], withCredits).catch(() => {}); }, () => {});
    log.examined++;
    let r = null; try { r = await o.lookup(c.nm[0], c.nm[1], withCredits); } catch (e) { log.failed++; if (e && e.code === "TIMEOUT") log.timeouts++; continue; }
    if (!r || !r.t) { log.notFound++; continue; }
    if (withCredits && !r.contributors) log.unchecked++;
    if (creditClash(creditsOf(r.t.a, r.t.t, r.contributors), o.seedCredits)) { log.skipped++; log.credit++; continue; }
    seenA.add(c.ak); out.push({ id: c.id, t: r.t, rank: i, contributors: r.contributors || null });
  }
  return { picks: out, log };
}

/* ---------- requests: timed, limited, given up after a while ---------- */
function gate(n) { let busy = 0; const q = []; const next = () => { if (busy >= n || !q.length) return; busy++; const [fn, res, rej] = q.shift();
  Promise.resolve().then(fn).then(res, rej).finally(() => { busy--; next(); }); }; return fn => new Promise((res, rej) => { q.push([fn, res, rej]); next(); }); }
const withTimeout = (p, ms) => (!ms ? p : new Promise((res, rej) => { const t = setTimeout(() => rej(Object.assign(new Error("timeout"), { code: "TIMEOUT" })), ms); p.then(v => { clearTimeout(t); res(v); }, e => { clearTimeout(t); rej(e); }); }));
/* per kind of request: how many, total and longest time, failures, time-outs, and a rough spread (under 0.5, 1, 2, 5, 15 s, longer) */
const LIMITS = [500, 1000, 2000, 5000, 15000];
const newStat = () => ({ n: 0, ms: 0, max: 0, failed: 0, timeouts: 0, spread: [0, 0, 0, 0, 0, 0] });
function addStat(st, ms, e) { st.n++; st.ms += ms; st.max = Math.max(st.max, ms); let b = LIMITS.findIndex(x => ms < x); if (b < 0) b = LIMITS.length; st.spread[b]++; if (e) { st.failed++; if (e.code === "TIMEOUT") st.timeouts++; } }
function sumStats(list) { const out = newStat(); for (const s of list) { if (!s) continue; out.n += s.n; out.ms += s.ms; out.max = Math.max(out.max, s.max); out.failed += s.failed; out.timeouts += s.timeouts; s.spread.forEach((x, i) => { out.spread[i] += x; }); } return out; }
const now = () => (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now());
const round1 = x => Math.round(x);

/* ---------- building a round (frozen once built) ---------- */
/* sets: [{ name, intent, seeds: [track] }]. o: onProgress, seed, kind, curator, cond (v2: "identity-visible" or "identity-hidden"),
   sound (v2: work out sound data in the browser; off by default), sittingSets, tableVersion; checkpoint(state) after every set,
   resume (a checkpoint's state), stop() (asked before every set), events (visibility and wake-lock events the page records), hiddenMs()
   (how long the page has been hidden so far, so each set records the time it spent hidden), plain (no faster lookups); and what
   it uses, replaceable in tests: emb, nameOf, songOf, find, credits (a Deezer track → its contributors' names), features (tracks, {
   analyse } → a function giving each track's sound features, or null), featSim, timeoutMs, ahead. v: 1 builds by the registered v1
   rules (kept for checking old rounds) */
async function buildRound(sets, o = {}) {
  return o.v === 1 ? buildRound1(sets, o) : buildRound2(sets, o);
}
async function buildRound1(sets, o = {}) {
  const PROTOCOL = PROTOCOL_V1;
  const say = o.onProgress || (() => {}), seed = o.seed != null ? o.seed : Math.floor(Math.random() * 2 ** 31), r = rng(seed);
  const E = o.emb || await loadEmbedding((i, n) => say(`Loading the song embedding… ${i}/${n}`));
  if (!o.emb && !(await orderMatches(E))) throw new Core.OpError("EMB_ORDER", "The song embedding doesn't match this song table, so the round can't be built. Reload the page; if it persists, the data needs rebuilding.");
  const twice = f => async (...a) => { try { return await f(...a); } catch { await new Promise(r => setTimeout(r, o.retryMs != null ? o.retryMs : 1500)); return f(...a); } };
  const nameOf = twice(o.nameOf || (i => Cat.SongTable.nameOf(i))), songOf = twice(o.songOf || ((t, a) => Cat.SongTable.of(t, a))), find0 = twice(o.find || ((t, a) => Cat.Deezer.find(t, a)));
  /* one Deezer answer per song for the whole round, shared by every list: a song one list couldn't look up isn't then found by another */
  const memo = new Map(), find = (t, a) => { const k = t + "|" + a; if (!memo.has(k)) memo.set(k, find0(t, a)); return memo.get(k); };
  const features = o.features || null; const round = { id: "r" + Date.now().toString(36), v: PROTOCOL.v, params: Object.assign({}, PROTOCOL), seed, kind: o.kind || "pilot",
    curator: o.curator || "", createdAt: Date.now(), data: { table: o.tableVersion || null, emb: { order: E.meta.order, built: E.meta.built || null } }, hideNames: o.hideNames !== false,
    sets: [], items: {}, order: [], ratings: {}, status: "rating" };
  for (let si = 0; si < sets.length; si++) {
    const S = sets[si]; say(`Set ${si + 1} of ${sets.length}: finding songs…`);
    const seeds = [], missing = [], unchecked = [], lists = [];
    for (const t of S.seeds) { let e; try { e = await songOf(t.t, t.a); } catch { unchecked.push({ t: t.t, a: t.a }); continue; }
      if (e && e.id != null) { seeds.push({ t: t.t, a: t.a, dz: t.dz || null, id: e.id }); lists.push(e.similar.slice(0, PROTOCOL.listLen)); } else missing.push({ t: t.t, a: t.a }); }
    if (unchecked.length && seeds.length < PROTOCOL.seedsMin) throw new Core.OpError("TABLE", `"${S.name}": the song table couldn't be reached for ${unchecked.length} of its starting songs. Nothing was saved; try again.`);
    if (seeds.length < PROTOCOL.seedsMin) throw new Core.OpError("FEW_SEEDS", `"${S.name}": only ${seeds.length} of its starting songs are in the song table; it needs ${PROTOCOL.seedsMin}.`);
    const exclIds = new Set(seeds.map(x => x.id)), exclArtists = new Set(seeds.map(x => Core.norm(Core.firstArtist(x.a))).concat(S.seeds.map(x => Core.norm(Core.firstArtist(x.a)))));
    const tab = scoreTable(lists), c = centroid(E, seeds.map(x => x.id)), cos = cosAll(E, c), emb = scoreEmb(tab, cos), near = closenessRank(cos);
    const base = { exclIds, exclArtists, nameOf, find, examine: PROTOCOL.examine };
    const A = await firstPlayable(ranked(tab), PROTOCOL.perMethod, base), B = await firstPlayable(ranked(emb), PROTOCOL.perMethod, base), Em = await firstPlayable(ranked(cos), PROTOCOL.perMethod, base);
    const items = new Map(); const put = (p, from, extra) => { const k = `s${si}-${p.id}`; const it = items.get(k) || { key: k, set: si, id: p.id, t: p.t.t, a: p.t.a, dz: p.t.dz || null, link: p.t.link || (p.t.dz ? "https://www.deezer.com/track/" + p.t.dz : null), prev: p.t.prev || null, cov: p.t.cov || null, dur: p.t.dur || null, exp: p.t.exp || "", from: [], ranks: {}, comm: near(cos[p.id]), pop: p.id };
      if (!it.from.includes(from)) it.from.push(from); if (p.rank != null && p.rank >= 0) it.ranks[from] = p.rank; Object.assign(it, extra || {}); items.set(k, it); };
    A.picks.forEach(p => put(p, "A")); B.picks.forEach(p => put(p, "B")); Em.picks.forEach(p => put(p, "E"));
    /* random songs as popular as the picks (song numbers run from most to least listened), anywhere in the universe */
    const taken = new Set([...items.values()].map(x => x.id)), ranks = [...items.values()].map(x => x.id), pick = () => { const b = ranks[Math.floor(r() * ranks.length)] || 1000;
      const lo = Math.max(0, Math.floor(b / 1.3)), hi = Math.min(E.n - 1, Math.ceil(b * 1.3)); return lo + Math.floor(r() * (hi - lo + 1)); };
    const ctrlOrder = []; for (let i = 0; i < 400 && ctrlOrder.length < 120; i++) { const id = pick(); if (!taken.has(id) && !ctrlOrder.includes(id)) ctrlOrder.push(id); }
    const C = await firstPlayable(ctrlOrder, PROTOCOL.controls, Object.assign({}, base, { taken })); C.picks.forEach(p => put(p, "control")); C.picks.forEach(p => taken.add(p.id));
    /* probes: far from the starting songs' listening community (the less close half), as popular as the picks, closest in sound */
    let probeNote = "", probeInfo = null;
    const farOrder = ctrlOrder.filter(id => !taken.has(id) && near(cos[id]) >= PROTOCOL.farShare).slice(0, PROTOCOL.probePool);
    if (features) { const pool = await firstPlayable(farOrder, PROTOCOL.probePool, Object.assign({}, base, { taken, examine: PROTOCOL.probePool }));
      const seedT = []; for (const x of S.seeds) { if (x.isrc || x.f) seedT.push(x); else { const t = await find(x.t, x.a).catch(() => null); if (t) seedT.push(t); } }
      const fs = await features(seedT.concat(pool.picks.map(p => p.t))).catch(() => null);
      if (fs) { const sf = seedT.map(t => fs(t)).filter(Boolean); probeInfo = { pool: pool.picks.length, poolLog: pool.log, seedsWithSound: sf.length, poolWithSound: pool.picks.filter(p => fs(p.t)).length };
        const scored = pool.picks.map(p => ({ p, f: fs(p.t) })).filter(x => x.f && sf.length).map(x => ({ p: x.p, s: sf.reduce((u, g) => u + o.featSim(x.f, g), 0) / sf.length })).sort((a, b) => b.s - a.s);
        scored.slice(0, PROTOCOL.probes).forEach(x => { put(x.p, "probe", { sound: Math.round(x.s * 1000) / 1000 }); taken.add(x.p.id); });
        if (scored.length < PROTOCOL.probes) probeNote = !sf.length ? "no starting song had sound data" : `only ${scored.length} of ${pool.picks.length} far songs had sound data`; } else probeNote = "sound data unavailable"; }
    else probeNote = "sound data not requested";
    const both = (m1, m2) => [...items.values()].filter(x => x.from.includes(m1) && x.from.includes(m2)).length;
    round.sets.push({ name: S.name, intent: S.intent, seeds, missing, log: { A: A.log, B: B.log, E: Em.log, control: C.log }, probeNote, probeInfo, unchecked, n: { A: A.picks.length, B: B.picks.length, E: Em.picks.length, AB: both("A", "B"), AE: both("A", "E") } });
    for (const it of items.values()) round.items[it.key] = it;
  }
  /* sets in random order, songs within each set in random order (methods interleaved by chance, not by turns) */
  const setOrder = shuffleWith(round.sets.map((_, i) => i), r);
  for (const si of setOrder) round.order.push(...shuffleWith(Object.keys(round.items).filter(k => round.items[k].set === si), r));
  round.setOrder = setOrder; if (!o.emb && !o.keepEmb) EMB = null; /* 16 MB not kept once the round is built */
  return round;
}

const LISTS = ["A", "B", "E"];
/* the sets a round was built from, as one short fingerprint: names, intents and starting songs, in order */
function sheetKey(sets) { const s = JSON.stringify(sets.map(x => [x.name || "", x.intent || "", (x.seeds || []).map(y => [y.t || "", y.a || "", y.dz || null])]));
  let h1 = 0x811c9dc5, h2 = 0x01000193; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0; h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0; }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0"); }
async function buildRound2(sets, o = {}) {
  const P = PROTOCOL_V2, say = o.onProgress || (() => {}), t0 = now(), startedAt = Date.now();
  const R0 = o.resume && o.resume.round ? JSON.parse(JSON.stringify(unseal(o.resume.round))) : null;
  if (R0 && (R0.v !== 2 || !Array.isArray(R0.sets) || R0.sets.length > sets.length || (R0.sheet && R0.sheet !== sheetKey(sets)))) throw new Core.OpError("RESUME", "The stopped build doesn't match these sets, so it can't be resumed. Start it again.");
  const cond = R0 ? R0.cond : o.cond;
  if (!CONDITIONS.includes(cond)) throw new Core.OpError("COND", "Choose whether titles are shown from the start or hidden until your first answer.");
  if (sets.length > P.maxSets) throw new Core.OpError("MANY_SETS", `A round can have at most ${P.maxSets} sets.`);
  const seed = R0 ? R0.seed : o.seed != null ? o.seed : Math.floor(Math.random() * 2 ** 31);
  const sound = R0 ? !!R0.sound : o.sound === true, sittingSets = R0 ? R0.sittingSets : Math.max(1, Math.min(P.maxSets, Math.round(o.sittingSets || P.sittingSets)));
  /* plain: one lookup at a time, no time limit, nothing shared between lists (the reference the faster build is checked against) */
  const plain = !!o.plain, ahead = plain ? 1 : o.ahead || P.ahead, timeoutMs = plain ? 0 : o.timeoutMs != null ? o.timeoutMs : P.timeoutMs;
  const part = { startedAt, ms: {}, sets: [R0 ? R0.sets.length : 0, R0 ? R0.sets.length : 0], events: o.events || [], app: o.app || null }; /* one part per build session (a resumed build has several) */
  let t = now(); const E = o.emb || await loadEmbedding((i, n) => say(`Loading the song embedding… ${i}/${n}`)); part.ms.emb = round1(now() - t);
  t = now(); if (!o.emb && !(await orderMatches(E))) throw new Core.OpError("EMB_ORDER", "The song embedding doesn't match this song table, so the round can't be built. Reload the page; if it persists, the data needs rebuilding."); part.ms.check = round1(now() - t);
  const data = { table: o.tableVersion || null, emb: { order: E.meta.order, built: E.meta.built || null } };
  if (R0 && JSON.stringify(R0.data) !== JSON.stringify(data)) throw new Core.OpError("RESUME_DATA", "The song data changed since this build stopped, so its finished sets can't be kept. Start it again.");
  const round = R0 || { id: "r" + Date.now().toString(36), v: 2, params: JSON.parse(JSON.stringify(P)), seed, kind: o.kind || "pilot", curator: o.curator || "", createdAt: Date.now(), data, cond, sound, sittingSets,
    sheet: sheetKey(sets), sets: [], items: {}, order: [], ratings: {}, status: "building", build: { parts: [] } };
  round.build.parts.push(part); const partNo = round.build.parts.length - 1;
  /* requests, counted per set: the song table, Deezer lookups, Deezer contributors */
  let ST = null; const stat = k => (ST[k] = ST[k] || newStat());
  const timed = (k, f, limit) => async (...a) => { const run = async () => { const s = now(); try { const v = await withTimeout(Promise.resolve().then(() => f(...a)), timeoutMs); addStat(stat(k), now() - s); return v; } catch (e) { addStat(stat(k), now() - s, e || {}); throw e; } };
    return limit ? limit(run) : run(); };
  const twice = f => async (...a) => { try { return await f(...a); } catch { await new Promise(r => setTimeout(r, o.retryMs != null ? o.retryMs : 1500)); return f(...a); } };
  const net = gate(ahead);
  const nameOf = twice(timed("name", o.nameOf || (i => Cat.SongTable.nameOf(i)))), songOf = twice(timed("table", o.songOf || ((t, a) => Cat.SongTable.of(t, a))));
  const find0 = twice(timed("find", o.find || ((t, a) => Cat.Deezer.find(t, a)), net));
  const creditsFn = o.credits !== undefined ? o.credits : BROWSER ? async x => { const d = await Cat.Deezer.track(x.dz); return d ? String(d.a || "").split(/;\s*/).filter(Boolean) : null; } : null;
  const credits0 = creditsFn ? timed("credits", creditsFn, net) : null;
  /* one Deezer answer per song for the whole round, shared by every list; contributors read once per Deezer song */
  const memo = new Map(), cmemo = new Map();
  const find = (t, a) => { if (plain) return find0(t, a); const k = t + "|" + a; if (!memo.has(k)) memo.set(k, find0(t, a)); return memo.get(k); };
  const contributors = x => { if (!credits0 || !x || !x.dz) return Promise.resolve(null); const get = () => credits0(x).then(v => (Array.isArray(v) ? v : null), () => null);
    if (plain) return get(); if (!cmemo.has(x.dz)) cmemo.set(x.dz, get()); return cmemo.get(x.dz); };
  const lookup = async (t, a, withCredits) => { const x = await find(t, a); if (!x) return null; return { t: x, contributors: withCredits ? await contributors(x) : null }; };
  const features = o.features || null;
  for (let si = round.sets.length; si < sets.length; si++) {
    if (o.stop && o.stop()) throw new Core.OpError("STOPPED", `Stopped after ${si} of ${sets.length} sets; the finished sets are kept and the build can be resumed.`);
    const S = sets[si], r = rng(setSeed(seed, si)); say(`Set ${si + 1} of ${sets.length}: finding songs…`);
    ST = {}; const ms = {}, ts = now(), dz0 = Cat.net ? Cat.net().asked : 0, hid0 = o.hiddenMs ? o.hiddenMs() : null;
    const step = async (k, f) => { const s = now(); try { return await f(); } finally { ms[k] = round1((ms[k] || 0) + now() - s); } };
    /* the effective starting songs: those in the song table. Every list, the controls' popularity and the probes' sound use only these;
       songs not in the table are recorded apart (their artists are still excluded) */
    const seeds = [], missing = [], unchecked = [], lists = [];
    await step("table", async () => { for (const x of S.seeds) { let e; try { e = await songOf(x.t, x.a); } catch { unchecked.push({ t: x.t, a: x.a }); continue; }
      if (e && e.id != null) { seeds.push({ t: x.t, a: x.a, dz: x.dz || null, isrc: x.isrc || null, id: e.id }); lists.push(e.similar.slice(0, P.listLen)); } else missing.push({ t: x.t, a: x.a, dz: x.dz || null }); } });
    if (unchecked.length && seeds.length < P.seedsMin) throw new Core.OpError("TABLE", `"${S.name}": the song table couldn't be reached for ${unchecked.length} of its starting songs. The sets finished before it are kept; try again.`);
    if (seeds.length < P.seedsMin) throw new Core.OpError("FEW_SEEDS", `"${S.name}": only ${seeds.length} of its starting songs are in the song table; it needs ${P.seedsMin}.`);
    /* every artist any starting song credits (in the table or not) */
    const seedCr = await step("seedCredits", () => Promise.all(S.seeds.map(async x => { const cs = await contributors(x); return { cr: creditsOf(x.a, x.t, cs), read: !!cs }; })));
    const seedCredits = mergeCredits(seedCr.map(x => x.cr));
    const sc = await step("score", async () => { const tab = scoreTable(lists, P.rankDiscount), c = centroid(E, seeds.map(x => x.id)), cos = cosAll(E, c); return { tab, cos, emb: scoreEmb(tab, cos, P.embWeight), near: closenessRank(cos) }; });
    const { tab, cos, emb, near } = sc;
    const base = { exclIds: new Set(seeds.map(x => x.id)), seedCredits, nameOf, lookup, examine: P.examine, ahead };
    const got = {};
    say(`Set ${si + 1} of ${sets.length}: looking up A's songs…`); got.A = await step("A", () => pickPlayable(ranked(tab), P.perMethod, base));
    say(`Set ${si + 1} of ${sets.length}: looking up B's songs…`); got.B = await step("B", () => pickPlayable(ranked(emb), P.perMethod, base));
    say(`Set ${si + 1} of ${sets.length}: looking up E's songs…`); got.E = await step("E", () => pickPlayable(ranked(cos), P.perMethod, base));
    const items = new Map(); const put = (p, from, extra) => { const k = `s${si}-${p.id}`; const it = items.get(k) || { key: k, set: si, id: p.id, t: p.t.t, a: p.t.a, dz: p.t.dz || null, link: p.t.link || (p.t.dz ? "https://www.deezer.com/track/" + p.t.dz : null), prev: p.t.prev || null, cov: p.t.cov || null, dur: p.t.dur || null, exp: p.t.exp || "", credits: p.contributors || null, from: [], ranks: {}, comm: near(cos[p.id]), pop: p.id };
      if (!it.from.includes(from)) it.from.push(from); if (p.rank != null && p.rank >= 0) it.ranks[from] = p.rank; Object.assign(it, extra || {}); items.set(k, it); };
    for (const m of LISTS) got[m].picks.forEach(p => put(p, m));
    /* a list with no eligible song in this set: recorded, nothing put in its place, and the set is left out of that list's contrasts */
    const none = LISTS.filter(m => !got[m].picks.length);
    /* random songs as popular as the picks (song numbers run from most to least listened), anywhere in the universe */
    const taken = new Set([...items.values()].map(x => x.id)), ranks = [...items.values()].map(x => x.id), pick = () => { const b = ranks[Math.floor(r() * ranks.length)] || 1000;
      const lo = Math.max(0, Math.floor(b / 1.3)), hi = Math.min(E.n - 1, Math.ceil(b * 1.3)); return lo + Math.floor(r() * (hi - lo + 1)); };
    const ctrlOrder = []; for (let i = 0; i < 400 && ctrlOrder.length < 120; i++) { const id = pick(); if (!taken.has(id) && !ctrlOrder.includes(id)) ctrlOrder.push(id); }
    say(`Set ${si + 1} of ${sets.length}: looking up random songs…`);
    const C = await step("control", () => pickPlayable(ctrlOrder, P.controls, Object.assign({}, base, { taken }))); C.picks.forEach(p => put(p, "control")); C.picks.forEach(p => taken.add(p.id));
    /* probes: far from the starting songs' listening community (the less close half), as popular as the picks, closest in sound to the
       effective starting songs. Without the in-browser sound step, sound data comes only from what's stored (the app's songs and the
       sound-data catalog); songs without it can't be probes */
    let probeNote = "", probeInfo = null;
    const farOrder = ctrlOrder.filter(id => !taken.has(id) && near(cos[id]) >= P.farShare).slice(0, P.probePool);
    if (features) { say(`Set ${si + 1} of ${sets.length}: songs for their sound…`);
      const pool = await step("pool", () => pickPlayable(farOrder, P.probePool, Object.assign({}, base, { taken, examine: P.probePool, credits: false })));
      const seedT = await step("seedLookups", async () => { const out = []; for (const x of seeds) { if (x.isrc || x.f) out.push(x); else { const y = await find(x.t, x.a).catch(() => null); if (y) out.push(y); } } return out; });
      const fs = await step("sound", () => Promise.resolve(features(seedT.concat(pool.picks.map(p => p.t)), { analyse: sound })).catch(() => null));
      if (fs) { const sf = seedT.map(x => fs(x)).filter(Boolean);
        const sim = f => { const v = sf.map(g => o.featSim(f, g)).filter(x => x != null && !isNaN(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
        const scored = pool.picks.map(p => ({ p, f: fs(p.t) })).filter(x => x.f && sf.length).map(x => ({ p: x.p, s: sim(x.f) })).filter(x => x.s != null).sort((a, b) => b.s - a.s || a.p.rank - b.p.rank);
        /* the closest in sound that pass the credit rule on Deezer's contributors too (read only for these, in this order) */
        let probeCredit = 0, n = 0; await step("probeCredits", async () => { for (const x of scored) { if (n >= P.probes) break; const cs = await contributors(x.p.t);
          if (cs && creditClash(creditsOf(x.p.t.a, x.p.t.t, cs), seedCredits)) { probeCredit++; continue; } x.p.contributors = cs; put(x.p, "probe", { sound: Math.round(x.s * 1000) / 1000 }); taken.add(x.p.id); n++; } });
        probeInfo = { pool: pool.picks.length, poolLog: pool.log, seedsWithSound: sf.length, poolWithSound: pool.picks.filter(p => fs(p.t)).length, credit: probeCredit, analysed: sound };
        if (n < P.probes) probeNote = !sf.length ? "no starting song had sound data" : `only ${n} of ${pool.picks.length} far songs had sound data and passed the rules`; } else probeNote = "sound data unavailable"; }
    else probeNote = "sound data not requested";
    const both = (m1, m2) => [...items.values()].filter(x => x.from.includes(m1) && x.from.includes(m2)).length;
    const req = {}; for (const [k, v] of Object.entries(ST)) req[k] = Object.assign({}, v, { ms: round1(v.ms), max: round1(v.max) });
    round.sets.push({ name: S.name, intent: S.intent, seeds, missing, unchecked, credits: { names: [...seedCredits.whole], maybe: [...seedCredits.maybe], contributorsRead: seedCr.filter(x => x.read).length },
      log: { A: got.A.log, B: got.B.log, E: got.E.log, control: C.log }, none, probeNote, probeInfo,
      n: { A: got.A.picks.length, B: got.B.picks.length, E: got.E.picks.length, AB: both("A", "B"), AE: both("A", "E") },
      build: { at: round1(now() - t0), part: partNo, ms: Object.assign(ms, { total: round1(now() - ts) }), req, dz: Cat.net ? Cat.net().asked - dz0 : null, hiddenMs: hid0 != null ? round1(o.hiddenMs() - hid0) : null } });
    for (const it of items.values()) round.items[it.key] = it;
    part.sets[1] = round.sets.length; part.ms.total = round1(now() - t0);
    if (o.checkpoint) await o.checkpoint({ round: seal(round), done: si + 1, of: sets.length });
  }
  /* sets in random order, songs within each set in random order (methods interleaved by chance, not by turns); the sittings take the
     sets in that order, sittingSets at a time */
  const r = rng(seed), setOrder = shuffleWith(round.sets.map((_, i) => i), r); round.order = [];
  for (const si of setOrder) round.order.push(...shuffleWith(Object.keys(round.items).filter(k => round.items[k].set === si), r));
  round.setOrder = setOrder; round.sittings = []; for (let i = 0; i < setOrder.length; i += round.sittingSets) round.sittings.push(setOrder.slice(i, i + round.sittingSets));
  part.sets[1] = round.sets.length; part.ms.total = round1(now() - t0);
  round.build.ms = round.build.parts.reduce((a, p) => a + (p.ms.total || 0), 0);
  round.status = "rating"; if (!o.emb && !o.keepEmb) EMB = null; /* 16 MB not kept once the round is built */
  return round;
}
/* the build's timings in one summary: per step and per kind of request, over every set */
function buildSummary(round) {
  if (!round || versionOf(round) < 2 || !round.build) return null; const steps = {}, reqs = {};
  for (const s of round.sets) { if (!s.build) continue; for (const [k, v] of Object.entries(s.build.ms || {})) steps[k] = (steps[k] || 0) + v; for (const [k, v] of Object.entries(s.build.req || {})) (reqs[k] = reqs[k] || []).push(v); }
  const req = {}; for (const [k, l] of Object.entries(reqs)) req[k] = sumStats(l);
  const parts = round.build.parts || [], events = parts.flatMap(p => p.events || []);
  return { ms: round.build.ms, parts: parts.length, emb: parts.reduce((a, p) => a + (p.ms.emb || 0), 0), steps, req, dz: round.sets.reduce((a, s) => a + ((s.build && s.build.dz) || 0), 0),
    hidden: events.filter(e => e.ev === "hidden").length, frozen: events.filter(e => e.ev === "freeze").length, hiddenMs: round.sets.reduce((a, s) => a + ((s.build && s.build.hiddenMs) || 0), 0), wake: events.some(e => e.ev === "wake") ? "held" : events.some(e => e.ev === "wake-unsupported") ? "unsupported" : events.some(e => e.ev === "wake-failed") ? "refused" : "not asked" };
}

/* ---------- ratings ---------- */
const FIT = { yes: 2, prob: 1, unsure: 0, probnot: -1, no: -2 };
const FAMS = ["song", "artist", "new"], RECS = ["yes", "no"], LIKES = [1, 0, -1, null];
/* v1: the first fit answer is the one analysed: it's given before the title shows (unless the rater chose to see it first, recorded as
   "shownBefore"). A later change is kept in "changes", so a second opinion is never mistaken for the blind one */
function rate(round, key, patch) { if (round.status === "done") throw new Core.OpError("DONE", "This round is complete; its ratings are kept as they were."); if (!round.items[key]) throw new Core.OpError("NO_ITEM", "That song isn't in this round.");
  if (versionOf(round) >= 2) return rate2(round, key, patch);
  const cur = round.ratings[key] || { at: Date.now() }; const p = Object.assign({}, patch);
  if (p.fit != null) { if (cur.fit0 == null) { cur.fit0 = p.fit; cur.blind = !cur.shownBefore; } else if (p.fit !== cur.fit) (cur.changes = cur.changes || []).push({ fit: p.fit, at: Date.now() }); }
  round.ratings[key] = Object.assign(cur, p, { upd: Date.now() }); return round.ratings[key]; }
/* v2: answers are fit, rec (identity-hidden only: recognised it while listening, asked before the title shows), fam (before today: knew
   the song, knew the artist only, or new), like (optional: enjoyment apart from fit; null = skipped), note and later. Every answer is
   logged with its time. The first fit answer is the one analysed; in identity-hidden rounds it's always given before the title shows,
   which happens once fit and rec are both answered (revealAt). A later fit answer is kept in "changes", marked as given after the reveal */
function rate2(round, key, patch) {
  const at = Date.now(), hidden = round.cond === "identity-hidden", cur = round.ratings[key] || { at }; const p = patch || {};
  const bad = Object.keys(p).filter(k => !["fit", "rec", "fam", "like", "note", "later"].includes(k)); if (bad.length) throw new Core.OpError("ANSWER", "Unknown answer: " + bad.join(", "));
  if ("fit" in p && !Object.values(FIT).includes(p.fit)) throw new Core.OpError("ANSWER", "Unknown fit answer.");
  if ("rec" in p) { if (!hidden) throw new Core.OpError("ANSWER", "Recognition is asked only when titles are hidden."); if (!RECS.includes(p.rec)) throw new Core.OpError("ANSWER", "Unknown answer.");
    if (cur.revealAt && p.rec !== cur.rec) throw new Core.OpError("REVEALED", "Whether you recognised it is asked before the title shows, so it can't change now."); }
  if ("fam" in p && !FAMS.includes(p.fam)) throw new Core.OpError("ANSWER", "Unknown answer.");
  if ("like" in p && !LIKES.includes(p.like)) throw new Core.OpError("ANSWER", "Unknown answer.");
  if (hidden && !cur.revealAt && ("fam" in p)) throw new Core.OpError("HIDDEN", "That's asked once the title shows.");
  const log = cur.log || (cur.log = []);
  if ("fit" in p) { if (cur.fit0 == null) { cur.fit0 = p.fit; cur.fitAt = at; } else if (p.fit !== cur.fit) (cur.changes = cur.changes || []).push(hidden ? { fit: p.fit, at, afterReveal: !!cur.revealAt } : { fit: p.fit, at }); cur.fit = p.fit; }
  for (const k of ["rec", "fam", "like", "later"]) if (k in p) cur[k] = p[k];
  if ("note" in p) cur.note = String(p.note || "").slice(0, 500);
  for (const k of Object.keys(p)) log.push([k, k === "note" ? null : p[k], at]);
  if (hidden && !cur.revealAt && cur.fit0 != null && cur.rec != null) cur.revealAt = at;
  cur.upd = at; round.ratings[key] = cur; return cur;
}
/* v2: what the page measured about a song: when it was first shown, seconds of sample played, time on screen while visible, and when
   the full song was first opened on Deezer (only possible once the title shows) */
function measure(round, key, m) { if (round.status === "done" || versionOf(round) < 2 || !round.items[key]) return null; const cur = round.ratings[key] || (round.ratings[key] = { at: Date.now() });
  if (m.seen && !cur.seenAt) cur.seenAt = m.seen; if (m.played > 0) cur.played = Math.round(((cur.played || 0) + m.played) * 10) / 10; if (m.dwell > 0) cur.dwell = Math.round((cur.dwell || 0) + m.dwell);
  if (m.plays) cur.plays = (cur.plays || 0) + m.plays; if (m.opened && !cur.openedAt) { if (!revealed(round, key)) throw new Core.OpError("HIDDEN", "The full song shows its title, so it opens once you've answered."); cur.openedAt = m.opened; }
  return cur; }
const revealed = (round, key) => { const x = round.ratings[key]; return versionOf(round) < 2 || round.cond !== "identity-hidden" || !!(x && x.revealAt); };
const rated = (round, key) => { const x = round.ratings[key]; if (versionOf(round) >= 2) return !!(x && x.fit0 != null && x.fam && (round.cond !== "identity-hidden" || x.rec != null));
  return !!(x && x.fit != null && x.fam && x.like != null); };
function progress(round) { const n = round.order.length, d = round.order.filter(k => rated(round, k)).length; return { n, done: d, left: n - d }; }
/* v2: sittings. The sitting a song belongs to, and how far the current one (the first with songs left) has got */
const sittingsOf = round => (Array.isArray(round.sittings) && round.sittings.length ? round.sittings : [round.setOrder || round.sets.map((_, i) => i)]);
function sittingOf(round, key) { const it = round.items[key]; return it ? sittingsOf(round).findIndex(l => l.includes(it.set)) : -1; }
function sitting(round) { const L = sittingsOf(round); const keys = L.map(l => round.order.filter(k => l.includes(round.items[k].set)));
  let k = keys.findIndex(ks => ks.some(x => !rated(round, x))); const complete = k < 0; if (complete) k = L.length - 1;
  return { k, n: L.length, keys: keys[k], done: keys[k].filter(x => rated(round, x)).length, complete, finished: keys.map(ks => ks.every(x => rated(round, x))) }; }
function finish(round) { const p = progress(round); if (p.left) throw new Core.OpError("NOT_DONE", `${plural(p.left, "song")} still to rate.`);
  if (round.sealed) { for (const it of Object.values(round.items)) if (it.sealed) { Object.assign(it, JSON.parse(decodeB64(it.sealed))); delete it.sealed; } delete round.sealed; }
  round.status = "done"; round.doneAt = Date.now(); return round; }
const plural = (n, w) => `${n} ${n === 1 ? w : w + "s"}`;

/* ---------- statistics ---------- */
/* v2's sign-flip test over sets (two-sided: how often flipping the signs of the per-set differences gives a mean at least as far from 0).
   Exact, over every sign pattern, up to exactUpTo sets; beyond that, mcDraws random patterns from a fixed seed, with p = (1 + hits) /
   (1 + draws) and its Monte Carlo standard error */
function signFlip(ds, P = PROTOCOL_V2) {
  const S = ds.length; if (!S) return null; const obs = Math.abs(ds.reduce((a, b) => a + b, 0)), tol = 1e-9 * Math.max(1, obs);
  if (S <= P.exactUpTo) { const sg = new Int8Array(S).fill(1); let s = ds.reduce((a, b) => a + b, 0), hits = Math.abs(s) >= obs - tol ? 1 : 0; const tot = 2 ** S;
    for (let m = 1; m < tot; m++) { const j = 31 - Math.clz32(m & -m); s -= 2 * sg[j] * ds[j]; sg[j] = -sg[j]; if (Math.abs(s) >= obs - tol) hits++; }
    return { p: hits / tot, method: "exact", patterns: tot }; }
  const r = rng(P.mcSeed), N = P.mcDraws; let hits = 0;
  for (let b = 0; b < N; b++) { let s = 0; for (let i = 0; i < S; i++) s += r() < .5 ? -ds[i] : ds[i]; if (Math.abs(s) >= obs - tol) hits++; }
  const p = (1 + hits) / (1 + N); return { p, method: "monte carlo", draws: N, se: Math.sqrt(p * (1 - p) / N) };
}
/* Student's t: the regularized incomplete beta function (continued fraction), the t distribution's CDF, and its quantile by bisection */
function lgamma(x) { const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, .1208650973866179e-2, -.5395239384953e-5];
  let y = x, tmp = x + 5.5; tmp -= (x + .5) * Math.log(tmp); let ser = 1.000000000190015; for (const v of c) ser += v / ++y; return -tmp + Math.log(2.5066282746310005 * ser / x); }
function betacf(a, b, x) { const FP = 1e-300; let qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - qab * x / qap; if (Math.abs(d) < FP) d = FP; d = 1 / d; let h = d;
  for (let m = 1; m <= 300; m++) { const m2 = 2 * m; let aa = m * (b - m) * x / ((qam + m2) * (a + m2)); d = 1 + aa * d; if (Math.abs(d) < FP) d = FP; c = 1 + aa / c; if (Math.abs(c) < FP) c = FP; d = 1 / d; h *= d * c;
    aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2)); d = 1 + aa * d; if (Math.abs(d) < FP) d = FP; c = 1 + aa / c; if (Math.abs(c) < FP) c = FP; d = 1 / d; const del = d * c; h *= del; if (Math.abs(del - 1) < 3e-16) break; }
  return h; }
function ibeta(x, a, b) { if (x <= 0) return 0; if (x >= 1) return 1; const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? bt * betacf(a, b, x) / a : 1 - bt * betacf(b, a, 1 - x) / b; }
const tCdf = (t, df) => { const x = df / (df + t * t), tail = .5 * ibeta(x, df / 2, .5); return t >= 0 ? 1 - tail : tail; };
function tQuantile(q, df) { let lo = 0, hi = 1e4; if (q === .5) return 0; const want = q > .5 ? q : 1 - q; for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2; if (tCdf(m, df) < want) lo = m; else hi = m; } const v = (lo + hi) / 2; return q > .5 ? v : -v; }
/* v2's interval: mean ± t(S − 1) × SD / √S over sets, kept within −100 to +100 points. "degenerate" when every set's difference is the
   same, so the interval has no width; that is not evidence the lists are alike */
function tInterval(ds, level = .95) { const S = ds.length; if (S < 2) return null; const m = ds.reduce((a, b) => a + b, 0) / S, sd = Math.sqrt(ds.reduce((a, d) => a + (d - m) ** 2, 0) / (S - 1));
  const h = tQuantile(1 - (1 - level) / 2, S - 1) * sd / Math.sqrt(S); return { ci: [Math.max(-1, m - h), Math.min(1, m + h)], df: S - 1, level, degenerate: sd < 1e-12 }; }

/* ---------- analysis ---------- */
/* v1, as registered: primary: songs new to the rater, "fits" (well or probably) = 1, "doesn't" (probably or not) = 0, unsure left out.
   Per set, E's share that fits minus A's (a song both found counts for both); B minus A beside it. Test: exact sign-flip over sets;
   interval: bootstrap over sets (4,000 resamples, fixed seed) */
function contrast(per, m1, m2) {
  const ds = per.filter(x => x[m1] && x[m2]).map(x => x[m1].p - x[m2].p), S = ds.length, mean = S ? ds.reduce((a, b) => a + b, 0) / S : null;
  let p = null; if (S && S <= 16) { let hits = 0; const tot = 1 << S; for (let m = 0; m < tot; m++) { let s = 0; for (let i = 0; i < S; i++) s += (m >> i) & 1 ? -ds[i] : ds[i]; if (Math.abs(s / S) >= Math.abs(mean) - 1e-12) hits++; } p = hits / tot; }
  let ci = null; if (S >= 2) { const r = rng(12345), bs = []; for (let b = 0; b < 4000; b++) { let s = 0; for (let i = 0; i < S; i++) s += ds[Math.floor(r() * S)]; bs.push(s / S); } bs.sort((x, y) => x - y); ci = [bs[Math.floor(.025 * bs.length)], bs[Math.floor(.975 * bs.length) - 1]]; }
  return { sets: S, diff: mean, p, ci, ds };
}
/* v2: the same estimate (mean over sets of the per-set difference in fit share), with v2's test and interval. A set is left out of a
   contrast, and counted, when either list had no eligible song at build ("noEligible") or has no answered song in the group being
   analysed ("noAnswers") */
function contrast2(per, m1, m2, P = PROTOCOL_V2) {
  const used = [], noEligible = [], noAnswers = [];
  for (const x of per) { if ((x.none || []).includes(m1) || (x.none || []).includes(m2)) noEligible.push(x.set); else if (!x[m1] || !x[m2]) noAnswers.push(x.set); else used.push(x); }
  const ds = used.map(x => x[m1].p - x[m2].p), S = ds.length, mean = S ? ds.reduce((a, b) => a + b, 0) / S : null;
  const test = signFlip(ds, P), iv = tInterval(ds, P.level);
  return { sets: S, diff: mean, p: test ? test.p : null, test, ci: iv ? iv.ci : null, interval: iv ? { method: "t", df: iv.df, level: iv.level, degenerate: iv.degenerate } : null, ds, leftOut: { noEligible, noAnswers } };
}
function analyze(round, o = {}) {
  /* who counts: "new" = songs the rater didn't know (artist known or not; v1's main group), "newartist" = neither song nor artist known,
     "known" = songs the rater knew, "all". In v2's identity-hidden rounds a song recognised while listening counts as known */
  const v = versionOf(round), P = protocolOf(round), fam = o.fam || "new", items = Object.values(round.items), R = round.ratings;
  /* the first fit answer counts; v2's answer: "revised" reads the latest one instead (in identity-hidden rounds, the answer given once
     the title showed), reported on its own and never pooled with the first answers */
  const revised = v >= 2 && o.answer === "revised", fitOf = x => (revised ? x.fit : x.fit0 != null ? x.fit0 : x.fit);
  const knew = x => x.fam === "song" || (v >= 2 && x.rec === "yes");
  const inPop = x => x && x.fam && (fam === "all" || (fam === "new" && !knew(x)) || (fam === "newartist" && x.fam === "new" && !knew(x)) || (fam === "known" && knew(x)));
  const ok = it => { const x = R[it.key]; return inPop(x) && fitOf(x) != null && fitOf(x) !== 0; };
  const rateOf = l => { const vv = l.filter(ok).map(it => (fitOf(R[it.key]) > 0 ? 1 : 0)); return vv.length ? { p: vv.reduce((a, b) => a + b, 0) / vv.length, n: vv.length } : null; };
  const per = round.sets.map((s, si) => { const of = m => items.filter(it => it.set === si && it.from.includes(m));
    const row = { set: si, name: s.name, A: rateOf(of("A")), B: rateOf(of("B")), E: rateOf(of("E")), C: rateOf(of("control")), Pr: rateOf(of("probe")) }; if (v >= 2) row.none = s.none || []; return row; });
  const EA = v >= 2 ? contrast2(per, "E", "A", P) : contrast(per, "E", "A"), BA = v >= 2 ? contrast2(per, "B", "A", P) : contrast(per, "B", "A");
  const pooled = m => rateOf(items.filter(it => it.from.includes(m)));
  const unsure = m => { const l = items.filter(it => it.from.includes(m) && inPop(R[it.key]) && fitOf(R[it.key]) != null); return l.length ? l.filter(it => fitOf(R[it.key]) === 0).length / l.length : null; };
  /* the four corners the protocol asks about: near or far from the starting songs' listening community, and whether it fit */
  const corner = (cond) => { const l = items.filter(it => cond(it) && ok(it)); return { fits: l.filter(it => fitOf(R[it.key]) > 0).length, doesnt: l.filter(it => fitOf(R[it.key]) < 0).length }; };
  const nearC = corner(it => it.comm <= P.nearShare), farC = corner(it => it.comm >= P.farShare);
  /* fit and liking, kept apart: how often they disagree */
  const both = items.filter(it => ok(it) && R[it.key].like != null);
  const likeFit = { fitsDisliked: both.filter(it => fitOf(R[it.key]) > 0 && R[it.key].like < 0).length, likedNotFit: both.filter(it => fitOf(R[it.key]) < 0 && R[it.key].like > 0).length, n: both.length };
  const seen = Object.values(R).filter(x => x && x.fit0 != null), changed = seen.filter(x => x.changes && x.changes.length).length, notBlind = seen.filter(x => x.blind === false).length;
  const out = { v, fam, perSet: per, EA, BA, sets: EA.sets, diff: EA.diff, p: EA.p, ci: EA.ci, pooled: { A: pooled("A"), B: pooled("B"), E: pooled("E"), control: pooled("control"), probe: pooled("probe") }, unsure: { A: unsure("A"), B: unsure("B"), E: unsure("E"), control: unsure("control"), probe: unsure("probe") }, near: nearC, far: farC, likeFit, changed, notBlind, hideNames: round.hideNames !== false };
  if (v < 2) { out.method = { test: "exact sign-flip over sets (up to 16 sets)", interval: "95% percentile bootstrap over sets, 4,000 resamples", registered: true };
    /* beside the registered interval, for comparison only (not registered): v2's t interval on the same differences */
    for (const c of [EA, BA]) { const iv = tInterval(c.ds, .95); c.tci = iv ? iv.ci : null; } return out; }
  out.method = { test: `sign-flip over sets, exact up to ${P.exactUpTo} sets, else ${P.mcDraws.toLocaleString("en-US")} seeded random sign patterns`, interval: `${Math.round(P.level * 100)}% t interval over sets`, registered: false };
  out.answer = revised ? "revised" : "first"; out.cond = round.cond; out.likeSkipped = items.filter(it => ok(it) && R[it.key].like == null).length;
  out.noEligible = { A: round.sets.filter(s => (s.none || []).includes("A")).length, B: round.sets.filter(s => (s.none || []).includes("B")).length, E: round.sets.filter(s => (s.none || []).includes("E")).length };
  out.afterReveal = seen.filter(x => (x.changes || []).some(c => c.afterReveal)).length;
  out.time = timing(round);
  return out;
}
/* v2: time per song, measured: from first shown to the last required answer, seconds on screen while visible, seconds of sample played */
function timing(round) { const med = a => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
  const hidden = round.cond === "identity-hidden", R = Object.values(round.ratings).filter(x => x && x.fit0 != null);
  const toAnswer = R.map(x => { const need = ["fit", "fam"].concat(hidden ? ["rec"] : []); const last = Math.max(...need.map(k => { const e = (x.log || []).find(l => l[0] === k); return e ? e[2] : NaN; }));
    return x.seenAt && isFinite(last) ? (last - x.seenAt) / 1000 : null; }).filter(x => x != null && x >= 0);
  return { songs: R.length, toAnswer: med(toAnswer), dwell: med(R.filter(x => x.dwell).map(x => x.dwell / 1000)), played: med(R.map(x => x.played || 0)) }; }

/* the file a complete round is exported as. v1: the round as it was. v2 adds a summary: each contrast with its test, interval and the
   sets left out of it (and why), the sets where a list had no eligible song, and the build's timings */
function exportOf(round) {
  const out = Object.assign({ app: "prendete-mix", kind: "assessment" }, round); if (versionOf(round) < 2 || round.status !== "done") return out;
  const pick = c => ({ sets: c.sets, diff: c.diff, p: c.p, test: c.test, ci: c.ci, interval: c.interval, leftOut: c.leftOut });
  const groups = {}; for (const fam of ["new", "newartist", "known", "all"]) { const a = analyze(round, { fam }); groups[fam] = { EA: pick(a.EA), BA: pick(a.BA) }; }
  const a0 = analyze(round);
  out.summary = { cond: round.cond, method: a0.method, groups, noEligible: a0.noEligible, noEligibleSets: round.sets.map((s, i) => ({ set: i, name: s.name, none: s.none || [] })).filter(x => x.none.length),
    afterReveal: a0.afterReveal, likeSkipped: a0.likeSkipped, time: a0.time, build: buildSummary(round) };
  if (round.cond === "identity-hidden") { const r = analyze(round, { answer: "revised" }); out.summary.revised = { EA: pick(r.EA), BA: pick(r.BA) }; }
  return out;
}

/* ---------- sealing ---------- */
/* a round still being rated goes into backups with its sources sealed (not readable at a glance), so a backup file doesn't reveal them.
   v2 rounds are also kept sealed in this browser until every sitting is complete */
const SEAL = ["from", "ranks", "comm", "sound"];
function seal(round) { if (round.status === "done" || round.sealed) return round; const r = JSON.parse(JSON.stringify(round));
  for (const it of Object.values(r.items)) { const s = {}; for (const k of SEAL) if (k in it) { s[k] = it[k]; delete it[k]; } it.sealed = encodeB64(JSON.stringify(s)); } r.sealed = true; return r; }
function unseal(round) { if (!round || !round.sealed) return round; const r = JSON.parse(JSON.stringify(round));
  for (const it of Object.values(r.items)) { if (it.sealed) { Object.assign(it, JSON.parse(decodeB64(it.sealed))); delete it.sealed; } } delete r.sealed; return r; }
/* the form a round is saved in: v2 rounds being rated are sealed */
const stored = round => (round && versionOf(round) >= 2 && round.status !== "done" ? seal(round) : round);
const encodeB64 = t => (typeof btoa === "function" ? btoa(unescape(encodeURIComponent(t))) : Buffer.from(t, "utf8").toString("base64"));
const decodeB64 = t => (typeof atob === "function" ? decodeURIComponent(escape(atob(t))) : Buffer.from(t, "base64").toString("utf8"));
/* is this a round this app can show? (a backup can carry anything) */
const isRound = x => !!(x && typeof x.id === "string" && /^r[0-9a-z]+$/.test(x.id) && x.items && typeof x.items === "object" && Array.isArray(x.order) && Array.isArray(x.sets) && x.sets.length &&
  x.ratings && typeof x.ratings === "object" && (x.status === "rating" || x.status === "done") && typeof x.createdAt === "number" && x.order.every(k => x.items[k]) && (versionOf(x) < 2 || CONDITIONS.includes(x.cond)));

const API = { PROTOCOL, PROTOCOL_V1, PROTOCOL_V2, PROTOCOLS, CONDITIONS, versionOf, protocolOf, seal, unseal, stored, isRound, orderSample, rng, setSeed, shuffleWith, loadEmbedding, fromRows, orderMatches, scoreTable, centroid, cosAll, scoreEmb, ranked, closenessRank,
  creditsOf, mergeCredits, creditClash, firstPlayable, pickPlayable, gate, withTimeout, sheetKey, buildRound, buildSummary, FIT, rate, measure, revealed, rated, progress, sittingOf, sitting, finish,
  signFlip, tCdf, tQuantile, tInterval, contrast, contrast2, analyze, timing, exportOf };
G.Assess = API;
if (typeof module !== "undefined") module.exports = API;
})(typeof window !== "undefined" ? window : globalThis);
