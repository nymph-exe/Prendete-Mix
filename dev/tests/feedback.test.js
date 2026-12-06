// Rejection feedback is routed by its reason (ruleset §11, §12, §16). A rejection always keeps that recording out of that playlist; beyond
// that, each reason counts only for what it's about (tempo, energy, rhythm, momentum, mood, genre, atmosphere, vocals, production, the
// recording, popularity, songs per artist, redundancy, the version), as soft evidence weighed against approvals. No reason means nothing is
// inferred. An artist ranks lower only after 2+ of their songs were rejected here for musical compatibility and none approved; no rejection
// removes an artist. Songs removed to lower the capacity count for nothing. Offline, hypothetical fixtures only.
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); globalThis.Catalog = require(APP + "/catalog.js"); globalThis.Themes = require(APP + "/themes.js");
const C = globalThis.Core, E = require(APP + "/engines.js"), Cat = globalThis.Catalog;
let pass = 0, fail = 0;
const T = async (name, fn) => { try { const r = await fn(); if (r === true) { pass++; console.log("ok  ", name); } else { fail++; console.log("FAIL", name, JSON.stringify(r)); } } catch (e) { fail++; console.log("FAIL", name, "->", e.message); } };
/* no artist look-ups, lyrics or waits */
Cat.Deezer.artist = async () => null; Cat.Deezer.playlists = async () => []; Cat.themesOf = null; C.sleep = () => new Promise(() => {});

const tracks = {}; const get = id => tracks[id];
const F0 = { e: .6, d: .6, v: .5, ac: .3, sc: .1, ins: 0, bpm: 110 };
const mk = (n, a, f = {}, extra = {}) => { const id = "dz:" + n; tracks[id] = Object.assign({ id, dz: n, t: "Song " + n, a: "Artist " + a, aid: [a], dur: 200, isrc: "XXAAA26" + String(n).padStart(5, "0"), tg: [],
  f: Object.assign({}, F0, f) }, extra); return tracks[id]; };
const PL = (name = "Example_1", cap = 50) => C.createPlaylist({ name, method: "ARTISTS_AND_SONGS", direction: {}, capacity: cap });
let b = 0; const add = (pl, ts) => C.appendCandidates(pl, ts, { batchId: "b" + ++b }, get);
const prof = (pl, never = []) => E.buildProfile({ latest: () => pl, getTrack: get, never });
let n = 1000;
/* songs by one artist turned down with the same feedback (k of them; removed from the playlist when removed is set; approved: songs approved here) */
async function rej(fb, { f, removed, k = 2, approved = [], extra, dir } = {}) {
  const pl = PL(), a = ++n; if (dir) pl.direction = dir; const s = Array.from({ length: k }, (_, i) => mk(++n, a, f, typeof extra === "function" ? extra(i) : extra)), ap = approved.map(g => mk(++n, ++n, g));
  add(pl, s.concat(ap)); if (ap.length) C.approve(pl, ap.map(t => t.id)); if (removed) C.approve(pl, s.map(t => t.id));
  C.reject(pl, s.map(t => t.id), fb); const P = await prof(pl); return { pl, P, s, name: C.norm("Artist " + a), aid: a };
}
/* the only artist-level signal allowed: ranked lower (soft). Before: also a hard removal (avoid) and a penalty on their neighbours (negIds) */
const soft = x => x.P.doubt.has(x.name);
const hard = x => !!(x.P.avoid && x.P.avoid.has(x.name)), hood = x => (x.P.negIds || []).includes(x.aid);
const anyArtist = x => soft(x) || hard(x) || hood(x);
/* what the rejections say about a candidate: it only lowers its rank */
const cand = (f, extra) => Object.assign({ f: Object.assign({}, F0, f), rank: 300000 }, extra);
const pen = (P, f, extra) => E.rejPenalty(cand(f, extra), P);
const COMPAT = ["Incorrect mood", "Incorrect genre", "Incorrect atmosphere", "Unsuitable vocals", "Unsuitable production", "Doesn't match the playlist's identity"];

(async () => {
  /* ---------- unchanged ---------- */
  await T("“Prefer another song” says nothing about the artist", async () => { const x = await rej({ reason: "Prefer another song" }); return !anyArtist(x) || [...x.P.doubt]; });
  await T("songs removed from the playlist with no reason say nothing about the artist", async () => { const x = await rej({}, { removed: true }); return !anyArtist(x) || [...x.P.doubt]; });
  for (const reason of COMPAT) await T(`two of an artist's songs rejected for “${reason}”, none approved: the artist ranks lower`, async () => { const x = await rej({ reason }); return soft(x) || [...x.P.doubt]; });
  await T("approvals outweigh compatibility rejections", async () => { const x = await rej({ reason: "Incorrect genre" }, { approved: [] }); const pl = x.pl;
    const more = [mk(++n, x.aid), mk(++n, x.aid), mk(++n, x.aid)]; add(pl, more); C.approve(pl, more.map(t => t.id)); const P = await prof(pl); return !P.doubt.has(x.name) || [...P.doubt]; });
  await T("“Too slow” and “Too fast” still feed the tempo patterns", async () => { const x = await rej({ reason: "Too slow" }, { f: { bpm: 80 } }), y = await rej({ reason: "Too fast" }, { f: { bpm: 150 } });
    return (x.P.pat.slow.join() === "80,80" && y.P.pat.fast.join() === "150,150") || [x.P.pat.slow, y.P.pat.fast]; });
  await T("“Too mellow” and “Too energetic” still feed the energy patterns", async () => { const x = await rej({ reason: "Too mellow" }, { f: { e: .3 } }), y = await rej({ reason: "Too energetic" }, { f: { e: .9 } });
    return (x.P.pat.mellow.join() === "0.3,0.3" && y.P.pat.hot.join() === "0.9,0.9") || [x.P.pat.mellow, y.P.pat.hot]; });
  await T("“Redundant selection” goes to the mix, not the artist", async () => { const x = await rej({ reason: "Redundant selection" }); return (!anyArtist(x) && x.P.pat.similar === 2) || x.P.pat.similar; });
  await T("a rejected song stays out of its playlist, with or without a reason", async () => { const x = await rej({}); const r = add(x.pl, x.s.map(t => Object.assign({}, t, { id: t.id + "b" }))); return (r.rejectedSkip === 2 && !r.added.length) || r; });
  await T("an artist on the global Never-suggest list is still blocked in every playlist", async () => {
    const t = mk(++n, 77), never = [{ name: "Artist 77", dz: [77] }];
    return ["Example_1", "Example_2"].every(nm => E.eligible(t, E.rules(PL(nm), never), get) === "blocked") && E.eligible(t, E.rules(PL(), []), get) === null; });
  await T("a removal with no reason reads to the AI as before", async () => { const x = await rej({}, { removed: true }); return E.stateBlock(x.pl, get).includes("[removed from the playlist, no reason given; not a judgment of its sound]"); });
  await T("rejections in one playlist don't reach another", async () => {
    const x = await rej({ reason: "Incorrect genre" }), y = await rej({ reason: "Too slow" }, { f: { bpm: 80 } }), B = PL("Example_2"), other = mk(++n, ++n); add(B, [other]); C.approve(B, [other.id]);
    const PB = await prof(B), r = add(B, x.s);
    return (soft(x) && !PB.doubt.has(x.name) && pen(y.P, { bpm: 75 }) > 0 && pen(PB, { bpm: 75 }) === 0 && !PB.pat.slow.length && r.added.length === 2) || { B: [...PB.doubt], r }; });

  /* ---------- no reason: an exclusion and nothing else (FB-006) ---------- */
  await T("recommendations turned down with no reason say nothing about the artist", async () => { const x = await rej({}); return !anyArtist(x) || { doubt: [...x.P.doubt] }; });
  await T("…nor with written feedback that names nothing, or “Other reason” alone", async () => { const x = await rej({ text: "not feeling it" }), y = await rej({ reason: "Other reason" }), z = await rej({ reason: "Other reason" }, { removed: true });
    return (!anyArtist(x) && !anyArtist(y) && !anyArtist(z)) || [[...x.P.doubt], [...y.P.doubt], [...z.P.doubt]]; });
  await T("…and the AI is told not to guess a reason", async () => { const x = await rej({}, { k: 1 }); return E.stateBlock(x.pl, get).includes(`${x.s[0].t} — Artist ${x.aid} [no reason given; read nothing into it]`); });

  /* ---------- an artist-level signal only from a supported pattern, and only soft ---------- */
  for (const reason of COMPAT) await T(`one song rejected for “${reason}” says nothing about its artist`, async () => { const x = await rej({ reason }, { k: 1 }); return !anyArtist(x) || [...x.P.doubt]; });
  await T("two compatibility rejections rank the artist lower but never remove them or their neighbours", async () => { const x = await rej({ reason: "Incorrect genre" });
    return (soft(x) && !hard(x) && !hood(x)) || { avoid: x.P.avoid && [...x.P.avoid], neg: x.P.negIds }; });

  /* ---------- each compatibility reason: its own part of the song, not the artist ---------- */
  const dimCase = (reason, own, near, far, extra) => T(`“${reason}”: songs close to the rejected one on that part rank lower; songs close on everything else don't`, async () => {
    const x = await rej({ reason }, { k: 1, f: own, extra }); const a = pen(x.P, near.f, near.x), z = pen(x.P, far.f, far.x);
    return (!anyArtist(x) && a > .1 && z === 0) || { near: a, far: z }; });
  await dimCase("Incorrect mood", { v: .15, e: .3 }, { f: { v: .15, e: .3, d: .95, ac: .95, sc: .5, bpm: 160 } }, { f: { v: .85, e: .95 } });
  await dimCase("Incorrect atmosphere", { ac: .85, v: .2 }, { f: { ac: .85, v: .2, e: .95, d: .95, sc: .5, bpm: 160 } }, { f: { ac: .05, v: .9 } });
  await dimCase("Unsuitable vocals", { sc: .45, ins: 0 }, { f: { sc: .45, ins: 0, e: .95, d: .95, v: .95, ac: .95, bpm: 160 } }, { f: { sc: .03, ins: .9 } });
  await dimCase("Unsuitable production", { ac: .9, e: .2 }, { f: { ac: .9, e: .2, d: .95, v: .95, sc: .5, bpm: 160 } }, { f: { ac: .05, e: .9 } });
  await dimCase("Incorrect genre", {}, { f: { e: .95, d: .95, v: .95, ac: .95 }, x: { tg: [["reggaeton", 1]] } }, { f: {}, x: { tg: [["jazz", 1]] } }, { tg: [["reggaeton", 1]] });
  await T("“Incorrect genre” doesn't count against a song in a style the direction names, or one an approved song shares", async () => {
    const tg = [["reggaeton", 1]], none = await rej({ reason: "Incorrect genre" }, { k: 1, extra: { tg } }), named = await rej({ reason: "Incorrect genre" }, { k: 1, extra: { tg }, dir: { form: { keywords: ["reggaeton"] } } });
    const pl = PL(), a = ++n, s = mk(++n, a, {}, { tg }), ok1 = mk(++n, ++n, {}, { tg }); add(pl, [s, ok1]); C.approve(pl, [ok1.id]); C.reject(pl, [s.id], { reason: "Incorrect genre" }); const Pa = await prof(pl);
    const c = [none.P, named.P, Pa].map(P => pen(P, { e: .95, d: .95 }, { tg }));
    return (c[0] > .1 && c[1] === 0 && c[2] === 0) || c; });
  /* the re-check's gaps (Dec 2026): a picked genre backs its main style; an approved song backs its main style even with other tags */
  await T("a genre picked in the form backs its main style: “Rap/Hip Hop” protects a hip-hop song from an “Incorrect genre” rejection's tags", async () => {
    const tg = [["hip hop", 1]], none = await rej({ reason: "Incorrect genre" }, { k: 1, extra: { tg } }), chip = await rej({ reason: "Incorrect genre" }, { k: 1, extra: { tg }, dir: { form: { genres: [{ name: "Rap/Hip Hop" }] } } });
    const c = [none.P, chip.P].map(P => pen(P, { e: .95, d: .95 }, { tg })); return (c[0] > .1 && c[1] === 0) || c; });
  await T("a broad genre doesn't back every style under it: “Latin Music” leaves a reggaeton rejection in force", async () => {
    const tg = [["reggaeton", 1]], chip = await rej({ reason: "Incorrect genre" }, { k: 1, extra: { tg }, dir: { form: { genres: [{ name: "Latin Music" }] } } });
    const c = pen(chip.P, { e: .95, d: .95 }, { tg }); return c > .1 || c; });
  await T("a broad tag on the candidate doesn't cancel the rejection: reggaeton songs tagged latin too, with “Latin Music” picked", async () => {
    const tg = [["reggaeton", 1], ["latin", .6]], chip = await rej({ reason: "Incorrect genre" }, { k: 3, extra: { tg }, dir: { form: { genres: [{ name: "Latin Music" }] } } });
    const c = pen(chip.P, { e: .95, d: .95 }, { tg }); return c > .1 || c; });
  await T("a narrower style isn't backed by its family: trap rejected under “Rap/Hip Hop”, reggaeton rejected while pop songs are approved", async () => {
    const tr = [["trap", 1], ["hip hop", .7]], x = await rej({ reason: "Incorrect genre" }, { k: 1, extra: { tg: tr }, dir: { form: { genres: [{ name: "Rap/Hip Hop" }] } } });
    const rg = [["reggaeton", 1], ["latin", .6]], pl = PL(), s1 = mk(++n, ++n, {}, { tg: rg }), ok = [0, 1].map(() => mk(++n, ++n, {}, { tg: [["pop", 1], ["latin", .6]] }));
    add(pl, [s1, ...ok]); C.approve(pl, ok.map(t => t.id)); C.reject(pl, [s1.id], { reason: "Incorrect genre" }); const P = await prof(pl);
    const c = [pen(x.P, { e: .95, d: .95 }, { tg: tr }), pen(P, { e: .95, d: .95 }, { tg: rg })]; return c.every(v => v > .1) || c; });
  await T("one song rejected as “Redundant selection” with the words “too similar” counts once for variety", async () => {
    const x = await rej({ reason: "Redundant selection", text: "too similar to what's here" }, { k: 1 }), y = await rej({ reason: "Redundant selection" }, { k: 1 });
    return (x.P.pat.similar === 1 && y.P.pat.similar === 1) || [x.P.pat.similar, y.P.pat.similar]; });
  await T("approved songs back their main style even when they carry other tags too", async () => {
    const tg = [["reggaeton", 1]], app = [["reggaeton", 1], ["latin", .6]];
    const pl = PL(), s = mk(++n, ++n, {}, { tg }), ok = [0, 1, 2].map(() => mk(++n, ++n, {}, { tg: app })); add(pl, [s, ...ok]); C.approve(pl, ok.map(t => t.id)); C.reject(pl, [s.id], { reason: "Incorrect genre" });
    const P = await prof(pl), c = pen(P, { e: .95, d: .95 }, { tg }); return c === 0 || c; });
  await T("written feedback that names no version isn't read as a version complaint", async () => {
    const v = t => E.reasonsOf({ reason: "Other reason", text: t }).includes("Incorrect version");
    const no = ["another one please", "I'd rather have another one", "the other one was better", "a different one would fit", "wrong one for this mood", "a different take on reggaeton", "not the original feel I wanted", "lo vi en vivo y me aburrió", "the beat sped up too much"];
    const yes = ["wrong version", "the live version", "this is a remix", "the sped up one", "I want the original.", "prefer the original version", "otra versión por favor", "la versión en vivo no", "quiero la original", "the acoustic one", "a karaoke track", "la de estudio"];
    const bad = no.filter(v).concat(yes.filter(t => !v(t)).map(t => "missed: " + t)); return !bad.length || bad; });
  await T("“Doesn't match the playlist's identity”: only songs very close to that recording rank a little lower, unless they're as close to an approved song", async () => {
    const own = { e: .25, d: .3, v: .2, ac: .8, sc: .05, bpm: 72 }, x = await rej({ reason: "Doesn't match the playlist's identity" }, { k: 1, f: own });
    const y = await rej({ reason: "Doesn't match the playlist's identity" }, { k: 1, f: own, approved: [own] });
    const same = pen(x.P, own), half = pen(x.P, { e: .4, d: .45, v: .35, ac: .6, sc: .1, bpm: 84 }), apd = pen(y.P, own);
    return (!anyArtist(x) && same > .1 && same <= .45 && half === 0 && apd === 0) || { same, half, apd }; });

  /* ---------- energy, tempo, rhythm and momentum ---------- */
  await T("“Too slow” and “Too fast” push in opposite directions, on tempo only", async () => { const x = await rej({ reason: "Too slow" }, { k: 1, f: { bpm: 90 } }), y = await rej({ reason: "Too fast" }, { k: 1, f: { bpm: 140 } });
    const s = [pen(x.P, { bpm: 75 }), pen(x.P, { bpm: 120 }), pen(x.P, { bpm: 75, e: .1 })], q = [pen(y.P, { bpm: 155 }), pen(y.P, { bpm: 100 })];
    return (!anyArtist(x) && !anyArtist(y) && s[0] > 0 && s[1] === 0 && s[2] === s[0] && q[0] > 0 && q[1] === 0) || { s, q }; });
  await T("“Too mellow” and “Too energetic” push in opposite directions, on energy only", async () => { const x = await rej({ reason: "Too mellow" }, { k: 1, f: { e: .3 } }), y = await rej({ reason: "Too energetic" }, { k: 1, f: { e: .9 } });
    const s = [pen(x.P, { e: .2 }), pen(x.P, { e: .7 }), pen(x.P, { e: .2, bpm: 60 })], q = [pen(y.P, { e: .95 }), pen(y.P, { e: .5 })];
    return (!anyArtist(x) && !anyArtist(y) && s[0] > 0 && s[1] === 0 && s[2] === s[0] && q[0] > 0 && q[1] === 0) || { s, q }; });
  await T("“Insufficient momentum” is about the rhythm's drive, not energy", async () => { const x = await rej({ reason: "Insufficient momentum" }, { k: 2, f: { d: .35, e: .6 } });
    const low = pen(x.P, { d: .3, e: .9 }), high = pen(x.P, { d: .85, e: .2 });
    return (!anyArtist(x) && !x.P.pat.mellow.length && low > 0 && high === 0) || { mellow: x.P.pat.mellow, low, high }; });
  await T("“Incorrect rhythm”: songs with the same tempo and groove rank lower, others and ones as close to an approved song don't", async () => {
    const x = await rej({ reason: "Incorrect rhythm" }, { k: 1, f: { bpm: 96, d: .8 } }), y = await rej({ reason: "Incorrect rhythm" }, { k: 1, f: { bpm: 96, d: .8 }, approved: [{ bpm: 96, d: .8 }] });
    const same = pen(x.P, { bpm: 96, d: .8, e: .1, v: .9 }), other = pen(x.P, { bpm: 128, d: .3 }), apd = pen(y.P, { bpm: 96, d: .8 });
    return (!anyArtist(x) && same > .1 && other === 0 && apd === 0) || { same, other, apd }; });
  await T("no rigid boundary: one rejection leans gradually, and approvals on that side weigh against it", async () => {
    const x = await rej({ reason: "Too slow" }, { k: 1, f: { bpm: 90 } }), y = await rej({ reason: "Too slow" }, { k: 2, f: { bpm: 90 }, approved: [{ bpm: 70 }, { bpm: 72 }, { bpm: 68 }] });
    const near = pen(x.P, { bpm: 88 }), mid = pen(x.P, { bpm: 82 }), far = pen(x.P, { bpm: 72 }), withAp = pen(y.P, { bpm: 72 }), noAp = (await rej({ reason: "Too slow" }, { k: 2, f: { bpm: 90 } })).P;
    return (near > 0 && near < mid && mid <= far && far <= .3 && withAp < .5 * pen(noAp, { bpm: 72 })) || { near, mid, far, withAp, noAp: pen(noAp, { bpm: 72 }) }; });

  await T("repeated tempo and energy rejections lower a song's rank but never make it ineligible (Classic and random fill)", async () => {
    const pl = PL(), a = ++n, ss = Array.from({ length: 6 }, () => mk(++n, a, { e: .3, bpm: 90 })); add(pl, ss);
    C.reject(pl, ss.slice(0, 3).map(t => t.id), { reason: "Too slow" }); C.reject(pl, ss.slice(3).map(t => t.id), { reason: "Too mellow" }); const P = await prof(pl);
    const r = E.penalties(cand({ e: .2, bpm: 70 }), P);
    const y = await rej({ reason: "Incorrect mood", text: "too slow and mellow, overplayed" }, { k: 1, f: { e: .3, bpm: 85, v: .2 }, extra: { rank: 900000 }, dir: { form: { langs: ["es"] } } });
    const q = E.penalties(cand({ e: .3, bpm: 70, v: .2 }, { rank: 900000 }), y.P);
    return (r.rp > 1.2 && r.ok && q.rp > .9 && q.pen > 0 && q.ok) || { r, q }; });

  /* ---------- popularity ---------- */
  await T("“Overplayed” leans toward less saturated picks, in proportion, weighed against approved hits", async () => {
    const x = await rej({ reason: "Overplayed" }, { k: 1 }), y = await rej({ reason: "Overplayed" }, { k: 1, approved: [{}, {}, {}].map(() => ({})) });
    y.pl.order.forEach(id => (get(id).rank = 950000)); const Py = await prof(y.pl);
    const big = pen(x.P, {}, { rank: 950000 }), mid = pen(x.P, {}, { rank: 700000 }), small = pen(x.P, {}, { rank: 100000 }), big2 = pen(Py, {}, { rank: 950000 });
    return (!anyArtist(x) && big > mid && mid > 0 && small === 0 && big2 < big) || { big, mid, small, big2 }; });
  await T("“Excessively niche” leans the other way, from one rejection on", async () => { const x = await rej({ reason: "Excessively niche" }, { k: 1 });
    const tiny = pen(x.P, {}, { rank: 20000 }), hit = pen(x.P, {}, { rank: 900000 }); return (!anyArtist(x) && tiny > 0 && hit === 0) || { tiny, hit }; });

  /* ---------- distribution and redundancy ---------- */
  await T("“Excessive artist repetition” tightens songs per artist without judging the artist", async () => { const x = await rej({ reason: "Excessive artist repetition" }); return (!anyArtist(x) && x.P.pat.repetition === true) || [...x.P.doubt]; });
  await T("“Too similar to existing songs” goes to the mix, not the artist (as written feedback too)", async () => { const x = await rej({ reason: "Too similar to existing songs" }), y = await rej({ text: "muy parecida a otra" });
    return (!anyArtist(x) && !anyArtist(y) && x.P.pat.similar === 2 && y.P.pat.similar === 2) || [[...x.P.doubt], y.P.pat.similar]; });

  /* ---------- the version ---------- */
  await T("“Incorrect version” is a preset reason under Curation balance", async () => { const g = C.REASONS.find(([k]) => k === "Curation balance"); return (!!g && g[1].includes("Incorrect version")) || C.REASONS; });
  await T("written feedback about the version, in English or Spanish, counts as “Incorrect version”", async () => {
    const xs = ["wrong version, I want the original", "the live one", "sped up", "es la versión en vivo, quiero la de estudio", "no es la original"].map(text => E.reasonsOf({ text }));
    return xs.every(r => r.includes("Incorrect version")) || xs; });
  await T("“Incorrect version”: no judgment of the artist or the song", async () => { const x = await rej({ reason: "Incorrect version" }, { f: { ac: .9, e: .2 } });
    return (!anyArtist(x) && pen(x.P, { ac: .9, e: .2 }) === 0) || [...x.P.doubt]; });
  await T("written feedback naming the version doesn't cancel the preset reason picked with it", async () => {
    const x = await rej({ reason: "Unsuitable vocals", text: "the remix ruins it" }, { f: { sc: .45, ins: 0 } }), near = pen(x.P, { sc: .45, ins: 0, e: .95, v: .95 });
    return (E.routesOf({ reason: "Unsuitable vocals", text: "the remix ruins it" }).has("version") && soft(x) && near > .1) || { doubt: [...x.P.doubt], near }; });
  await T("…and text that only mentions a version isn't a version complaint", async () => {
    const xs = ["his vocals in this version are weak", "this version is fine but the genre is wrong", "no me gusta la versión de la letra"].map(text => E.reasonsOf({ reason: "Unsuitable vocals", text }));
    const x = await rej({ reason: "Unsuitable vocals", text: "his vocals in this version are weak" }, { k: 1, f: { sc: .45, ins: 0 } });
    return (xs.every(r => r.join() === "Unsuitable vocals") && pen(x.P, { sc: .45, ins: 0, e: .95, v: .95 }) > .1) || xs; });
  await T("“Incorrect version” keeps the song's other versions possible; that recording stays out", async () => {
    const pl = PL(), a = ++n, live = mk(++n, a, {}, { t: "Song 9 (Live)" }), other = mk(++n, a, {}, { t: "Song 8 (Live)" }); add(pl, [live, other]);
    C.reject(pl, [live.id], { reason: "Incorrect version" }); C.reject(pl, [other.id], { reason: "Incorrect genre" });
    const keys = E.takenKeys(pl, get), studio = Object.assign({}, live, { id: "dz:" + ++n, t: "Song 9", isrc: "XXBBB2600009" }), again = Object.assign({}, live, { id: "dz:" + ++n });
    const k9 = "song 9|" + C.norm("Artist " + a), k8 = "song 8|" + C.norm("Artist " + a);
    return (!keys.has(k9) && keys.has(k8) && !C.findDuplicate(pl, studio, get) && C.findDuplicate(pl, again, get) === live.id) || { keys: [...keys] }; });
  await T("a kind of version rejected as the wrong one leans away only when it repeats, and approvals of that kind weigh against it", async () => {
    const one = await rej({ reason: "Incorrect version" }, { k: 1, extra: i => ({ t: `Song ${i} (Live)` }) }), two = await rej({ reason: "Incorrect version" }, { k: 2, extra: i => ({ t: `Song ${i} (Live)` }) });
    const liked = await rej({ reason: "Incorrect version" }, { k: 2, extra: i => ({ t: `Song ${i} (Live)` }) }); const lv = [mk(++n, ++n, {}, { t: "Other (Live)" }), mk(++n, ++n, {}, { t: "More (Live)" })];
    add(liked.pl, lv); C.approve(liked.pl, lv.map(t => t.id)); const PL2 = await prof(liked.pl);
    const live = { t: "Next (Live)" }, p1 = pen(one.P, {}, live), p2 = pen(two.P, {}, live), p3 = pen(PL2, {}, live), studio = pen(two.P, {}, { t: "Next" });
    return (p1 === 0 && p2 > 0 && p2 <= .5 && p3 < p2 && studio === 0) || { p1, p2, p3, studio }; });

  /* ---------- lowering the capacity ---------- */
  const cutCase = async (reason, legacy) => {
    const pl = PL("Example_1", 20), a = ++n, keep = Array.from({ length: 10 }, () => mk(++n, ++n + 5000)), cut = [mk(++n, a, { bpm: 80 }), mk(++n, a, { bpm: 80 })];
    add(pl, keep.concat(cut)); C.approve(pl, keep.concat(cut).map(t => t.id)); C.setCapacity(pl, 10, cut.map(t => t.id), { reason });
    if (legacy) { cut.forEach(t => delete pl.rels[t.id].cut); pl.history.forEach(h => { delete h.cut; delete h.removed; }); } /* a save from before the mark */
    return { pl, cut, P: await prof(pl), name: C.norm("Artist " + a), aid: a };
  };
  await T("songs removed to lower the capacity are marked and say nothing, whatever reason was picked", async () => { const x = await cutCase("Incorrect genre"), y = await cutCase("Too slow");
    return (x.cut.every(t => x.pl.rels[t.id].cut === true && x.pl.rels[t.id].reason === "Incorrect genre") && !anyArtist(x) && !y.P.pat.slow.length && C.evidence(x.pl, get).rejected.every(r => r.cut)) || { doubt: [...x.P.doubt], slow: y.P.pat.slow }; });
  await T("…and they stay out of that playlist", async () => { const x = await cutCase(null); const r = add(x.pl, x.cut.map(t => Object.assign({}, t, { id: t.id + "b" })));
    const keys = E.takenKeys(x.pl, get); return (r.rejectedSkip === 2 && r.added.length === 0 && x.cut.every(t => keys.has("song " + t.dz + "|" + x.name))) || r; });
  await T("saves from before the mark: capacity cuts are found in the history", async () => { const x = await cutCase("Incorrect genre", true);
    return (x.cut.every(t => !x.pl.rels[t.id].cut) && C.cutIds(x.pl).size === 2 && !anyArtist(x)) || { cut: [...C.cutIds(x.pl)], doubt: [...x.P.doubt] }; });
  await T("…but a rejection made apart from a capacity change isn't one", async () => {
    const pl = PL("Example_1", 20), s = Array.from({ length: 4 }, () => mk(++n, 5)); add(pl, s); C.approve(pl, s.map(t => t.id)); C.reject(pl, [s[0].id], { reason: "Incorrect genre" });
    const at = pl.history[pl.history.length - 1].at; C.setCapacity(pl, 10); pl.history[pl.history.length - 1].at = at + 60000;
    return C.cutIds(pl).size === 0 || [...C.cutIds(pl)]; });
  await T("…nor, on new records, a removal right before a capacity change that needed none", async () => {
    const pl = PL("Example_1", 20), s = Array.from({ length: 4 }, () => mk(++n, 5)); add(pl, s); C.approve(pl, s.map(t => t.id));
    C.reject(pl, [s[0].id], { reason: "Incorrect genre" }); C.setCapacity(pl, 10); return C.cutIds(pl).size === 0 || [...C.cutIds(pl)]; });
  await T("restoring a capacity cut clears the mark", async () => { const x = await cutCase(null); C.restore(x.pl, x.cut[0].id, "PENDING"); C.reject(x.pl, [x.cut[0].id], { reason: "Incorrect genre" });
    return (!x.pl.rels[x.cut[0].id].cut && !C.cutIds(x.pl).has(x.cut[0].id)) || x.pl.rels[x.cut[0].id]; });

  /* ---------- what the AI is told ---------- */
  await T("the AI hears what each reason is about, and that none is a judgment of the artist", async () => {
    const pl = PL(), s = Array.from({ length: 5 }, () => mk(++n, 6)); add(pl, s);
    C.reject(pl, [s[0].id], { reason: "Incorrect genre" }); C.reject(pl, [s[1].id], { reason: "Too slow" }); C.reject(pl, [s[2].id], { reason: "Incorrect version" }); C.reject(pl, [s[3].id], { reason: "Excessive artist repetition" });
    const L = E.stateBlock(pl, get).split("\n"), at = t => L.find(l => l.startsWith(t.t + " ")) || "";
    return (at(s[0]).endsWith("[Incorrect genre (about its genre or style here; not a judgment of its artist)]") && /about its tempo here; not a judgment of its artist/.test(at(s[1]))
      && /another version of this song is fine/.test(at(s[2])) && /artist is still welcome/.test(at(s[3]))) || L; });
  await T("…and to read nothing into “Prefer another song” or unclassified “Other reason” text", async () => {
    const pl = PL(), s = [mk(++n, 7), mk(++n, 7)]; add(pl, s); C.reject(pl, [s[0].id], { reason: "Prefer another song" }); C.reject(pl, [s[1].id], { reason: "Other reason", text: "not feeling it" });
    const L = E.stateBlock(pl, get); return (L.includes(`${s[0].t} — Artist 7 [Prefer another song (says nothing about the song's sound or its artist; read nothing into it)]`)
      && L.includes(`${s[1].t} — Artist 7 [Other reason: not feeling it (says nothing about the song's sound or its artist; read nothing into it)]`)) || L; });
  await T("…and that capacity cuts aren't a judgment", async () => { const x = await cutCase("Incorrect genre"); const L = E.stateBlock(x.pl, get);
    return x.cut.every(t => L.includes(`${t.t} — Artist ${x.aid} [removed to shorten the playlist; not a judgment of the song]`)) || L; });

  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
})().catch(e => { console.log("FAIL crashed", e && e.stack); process.exitCode = 1; });
