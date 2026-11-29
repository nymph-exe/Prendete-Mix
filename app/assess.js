/* MIXER — blind assessment, an opt-in research mode (Settings → Research). It compares ways of finding songs that belong with a set
   of starting songs: A, the built-in song table as Classic uses it; B, the same table plus a song embedding learned from the same
   listening data; E, the embedding alone. (B's top songs are mostly A's: on 300 held-out listening sessions they shared 4.1 of 5,
   while A and E shared 0.2. So E carries the comparison, and B is reported beside it.) The person rating hears each song without
   knowing which method found it (or its title, until it's rated).

   The protocol is fixed in PROTOCOL and recorded with every round:
   - every method gets the same starting songs, the same song universe, the same exclusions (the starting songs and their artists),
     one song per artist, and the same number of songs, found on Deezer the same way;
   - a round is built once and then frozen: its songs, order and data versions are stored; rating changes nothing in a playlist and
     nothing a recommender reads; adding a song to a playlist from here is recorded and doesn't alter the round;
   - two popularity-matched random songs per set (controls) and two songs far from the starting songs' listening community but close
     in sound (probes) are mixed in, for the questions the comparison alone can't answer;
   - which method found a song is shown only once the round is complete. */
"use strict";
(function (G) {
const Core = G.Core || require("./core.js"), Cat = G.Catalog || require("./catalog.js");
const BROWSER = typeof document !== "undefined";
const PROTOCOL = Object.freeze({ v: 1, perMethod: 5, controls: 2, probes: 2, minSets: 6, maxSets: 12, seedsMin: 3, seedsMax: 5, embWeight: 1, rankDiscount: .06, listLen: 40,
  nearShare: .02, farShare: .5, probePool: 24, examine: 60 });

/* ---------- seeded randomness: a round's order and its random songs follow from its seed ---------- */
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function shuffleWith(a, r) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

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

/* the first `need` songs of a ranking that pass the round's rules and are found on Deezer. Rules, the same for every method: not a
   starting song, not by a starting song's artist, one song per artist, not already in the round's other list for this set when
   `taken` says so (it never does for A and B: a song both find is shown once and counts for both) */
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

/* ---------- building a round (frozen once built) ---------- */
/* sets: [{ name, intent, seeds: [track] }]. o: onProgress, seed, kind, curator, hideNames, tableVersion; and what it uses, replaceable in
   tests: emb, nameOf, songOf, find, features (tracks → a function giving each track's sound features, or null), featSim */
async function buildRound(sets, o = {}) {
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

/* ---------- ratings ---------- */
const FIT = { yes: 2, prob: 1, unsure: 0, probnot: -1, no: -2 };
/* the first fit answer is the one analysed: it's given before the title shows (unless the rater chose to see it first, recorded as
   "shownBefore"). A later change is kept in "changes", so a second opinion is never mistaken for the blind one */
function rate(round, key, patch) { if (round.status === "done") throw new Core.OpError("DONE", "This round is complete; its ratings are kept as they were."); if (!round.items[key]) throw new Core.OpError("NO_ITEM", "That song isn't in this round.");
  const cur = round.ratings[key] || { at: Date.now() }; const p = Object.assign({}, patch);
  if (p.fit != null) { if (cur.fit0 == null) { cur.fit0 = p.fit; cur.blind = !cur.shownBefore; } else if (p.fit !== cur.fit) (cur.changes = cur.changes || []).push({ fit: p.fit, at: Date.now() }); }
  round.ratings[key] = Object.assign(cur, p, { upd: Date.now() }); return round.ratings[key]; }
const rated = (round, key) => { const x = round.ratings[key]; return !!(x && x.fit != null && x.fam && x.like != null); };
function progress(round) { const n = round.order.length, d = round.order.filter(k => rated(round, k)).length; return { n, done: d, left: n - d }; }
function finish(round) { const p = progress(round); if (p.left) throw new Core.OpError("NOT_DONE", `${plural(p.left, "song")} still to rate.`); round.status = "done"; round.doneAt = Date.now(); return round; }
const plural = (n, w) => `${n} ${n === 1 ? w : w + "s"}`;

/* ---------- analysis, as fixed in the protocol ---------- */
/* primary: songs new to the rater, "fits" (well or probably) = 1, "doesn't" (probably or not) = 0, unsure left out. Per set, E's share
   that fits minus A's (a song both found counts for both); B minus A beside it. Test: exact sign-flip over sets; interval: bootstrap
   over sets */
function contrast(per, m1, m2) {
  const ds = per.filter(x => x[m1] && x[m2]).map(x => x[m1].p - x[m2].p), S = ds.length, mean = S ? ds.reduce((a, b) => a + b, 0) / S : null;
  let p = null; if (S && S <= 16) { let hits = 0; const tot = 1 << S; for (let m = 0; m < tot; m++) { let s = 0; for (let i = 0; i < S; i++) s += (m >> i) & 1 ? -ds[i] : ds[i]; if (Math.abs(s / S) >= Math.abs(mean) - 1e-12) hits++; } p = hits / tot; }
  let ci = null; if (S >= 2) { const r = rng(12345), bs = []; for (let b = 0; b < 4000; b++) { let s = 0; for (let i = 0; i < S; i++) s += ds[Math.floor(r() * S)]; bs.push(s / S); } bs.sort((x, y) => x - y); ci = [bs[Math.floor(.025 * bs.length)], bs[Math.floor(.975 * bs.length) - 1]]; }
  return { sets: S, diff: mean, p, ci, ds };
}
function analyze(round, o = {}) {
  /* who counts: "new" = songs the rater didn't know (artist known or not; the protocol's main group), "newartist" = neither song nor
     artist known, "known" = songs the rater knew, "all" */
  const fam = o.fam || "new", items = Object.values(round.items), R = round.ratings;
  const fitOf = x => (x.fit0 != null ? x.fit0 : x.fit);
  const inPop = x => x && x.fam && (fam === "all" || (fam === "new" && x.fam !== "song") || (fam === "newartist" && x.fam === "new") || (fam === "known" && x.fam === "song"));
  const ok = it => { const x = R[it.key]; return inPop(x) && fitOf(x) != null && fitOf(x) !== 0; };
  const rateOf = l => { const v = l.filter(ok).map(it => (fitOf(R[it.key]) > 0 ? 1 : 0)); return v.length ? { p: v.reduce((a, b) => a + b, 0) / v.length, n: v.length } : null; };
  const per = round.sets.map((s, si) => { const of = m => items.filter(it => it.set === si && it.from.includes(m));
    return { set: si, name: s.name, A: rateOf(of("A")), B: rateOf(of("B")), E: rateOf(of("E")), C: rateOf(of("control")), Pr: rateOf(of("probe")) }; });
  const EA = contrast(per, "E", "A"), BA = contrast(per, "B", "A");
  const pooled = m => rateOf(items.filter(it => it.from.includes(m)));
  const unsure = m => { const l = items.filter(it => it.from.includes(m) && inPop(R[it.key]) && fitOf(R[it.key]) != null); return l.length ? l.filter(it => fitOf(R[it.key]) === 0).length / l.length : null; };
  /* the four corners the protocol asks about: near or far from the starting songs' listening community, and whether it fit */
  const corner = (cond) => { const l = items.filter(it => cond(it) && ok(it)); return { fits: l.filter(it => fitOf(R[it.key]) > 0).length, doesnt: l.filter(it => fitOf(R[it.key]) < 0).length }; };
  const nearC = corner(it => it.comm <= PROTOCOL.nearShare), farC = corner(it => it.comm >= PROTOCOL.farShare);
  /* fit and liking, kept apart: how often they disagree */
  const both = items.filter(it => ok(it) && R[it.key].like != null);
  const likeFit = { fitsDisliked: both.filter(it => fitOf(R[it.key]) > 0 && R[it.key].like < 0).length, likedNotFit: both.filter(it => fitOf(R[it.key]) < 0 && R[it.key].like > 0).length, n: both.length };
  const seen = Object.values(R).filter(x => x && x.fit0 != null), changed = seen.filter(x => x.changes && x.changes.length).length, notBlind = seen.filter(x => x.blind === false).length;
  return { fam, perSet: per, EA, BA, sets: EA.sets, diff: EA.diff, p: EA.p, ci: EA.ci, pooled: { A: pooled("A"), B: pooled("B"), E: pooled("E"), control: pooled("control"), probe: pooled("probe") }, unsure: { A: unsure("A"), B: unsure("B"), E: unsure("E"), control: unsure("control"), probe: unsure("probe") }, near: nearC, far: farC, likeFit, changed, notBlind, hideNames: round.hideNames !== false };
}

/* a round still being rated goes into backups with its sources sealed (not readable at a glance), so a backup file doesn't reveal them */
const SEAL = ["from", "ranks", "comm", "sound"];
function seal(round) { if (round.status === "done") return round; const r = JSON.parse(JSON.stringify(round));
  for (const it of Object.values(r.items)) { const s = {}; for (const k of SEAL) if (k in it) { s[k] = it[k]; delete it[k]; } it.sealed = encodeB64(JSON.stringify(s)); } r.sealed = true; return r; }
function unseal(round) { if (!round || !round.sealed) return round; const r = JSON.parse(JSON.stringify(round));
  for (const it of Object.values(r.items)) { if (it.sealed) { Object.assign(it, JSON.parse(decodeB64(it.sealed))); delete it.sealed; } } delete r.sealed; return r; }
const encodeB64 = t => (typeof btoa === "function" ? btoa(unescape(encodeURIComponent(t))) : Buffer.from(t, "utf8").toString("base64"));
const decodeB64 = t => (typeof atob === "function" ? decodeURIComponent(escape(atob(t))) : Buffer.from(t, "base64").toString("utf8"));
/* is this a round this app can show? (a backup can carry anything) */
const isRound = x => !!(x && typeof x.id === "string" && /^r[0-9a-z]+$/.test(x.id) && x.items && typeof x.items === "object" && Array.isArray(x.order) && Array.isArray(x.sets) && x.sets.length &&
  x.ratings && typeof x.ratings === "object" && (x.status === "rating" || x.status === "done") && typeof x.createdAt === "number" && x.order.every(k => x.items[k]));

const API = { PROTOCOL, seal, unseal, isRound, orderSample, rng, shuffleWith, loadEmbedding, fromRows, orderMatches, scoreTable, centroid, cosAll, scoreEmb, ranked, closenessRank, firstPlayable, buildRound, FIT, rate, rated, progress, finish, analyze };
G.Assess = API;
if (typeof module !== "undefined") module.exports = API;
})(typeof window !== "undefined" ? window : globalThis);
