// The blind assessment: both methods get the same inputs and rules, a round is frozen and reproducible from its seed, ratings never
// leak into the round, and the analysis follows the protocol the round was built under (no network; the song table, embedding and
// Deezer are stand-ins). Rounds built under v1 keep v1's rules; v2's changes each have their own checks below.
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); require(APP + "/catalog.js"); const X = require(APP + "/assess.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
const near = (a, b, e = 1e-6) => a != null && b != null && Math.abs(a - b) < e;
/* each group of checks runs on its own, so a missing function fails its checks without stopping the rest */
const sec = async (name, f) => { try { await f(); } catch (e) { fail++; console.log("FAIL", name, "crashed:", e && e.message); } };
const clone = x => JSON.parse(JSON.stringify(x));
(async () => {
  /* seeded randomness */
  const r1 = X.rng(7), r2 = X.rng(7); ok("the same seed gives the same numbers", [r1(), r1(), r1()].join() === [r2(), r2(), r2()].join());
  /* A: the app's rule for table lists */
  const tab = X.scoreTable([[{ id: 1, score: .5 }, { id: 2, score: .25 }], [{ id: 2, score: .2 }, { id: 3, score: .1 }]]);
  ok("A: each list scaled to its best, discounted by rank, summed", near(tab.get(1), 1) && near(tab.get(2), .5 / 1.06 + 1) && near(tab.get(3), .5 / 1.06), [...tab]);
  /* a tiny embedding: 6 songs in 2 dimensions */
  const E = X.fromRows({ songs: 6, dims: 2, order: "x" }, Int8Array.from([127, 0, 120, 30, 0, 127, -127, 0, 90, 90, 0, 0]));
  const c = X.centroid(E, [0, 1]), cos = X.cosAll(E, c);
  ok("the centre of the starting songs is a unit vector", near(Math.hypot(c[0], c[1]), 1, 1e-5), [...c]);
  ok("closeness is a cosine (opposite song -1-ish, a song with no vector 0)", cos[3] < -.9 && cos[5] === 0 && cos[0] > .9, [...cos]);
  const emb = X.scoreEmb(new Map([[2, 4], [4, 2]]), cos, 1);
  ok("B: the table's scores scaled to their best plus (closeness + 1)", near(emb[2], 1 + cos[2] + 1, 1e-5) && near(emb[4], .5 + cos[4] + 1, 1e-5) && near(emb[0], cos[0] + 1, 1e-5), [...emb]);
  const rk = X.closenessRank(cos); ok("closeness rank: the closest song is 0, the farthest near 1", rk(cos[0]) === 0 && rk(cos[3]) > .8, [rk(cos[0]), rk(cos[3])]);
  /* the shared rules (v1) */
  const names = i => ["Song " + i, "Artist " + (i % 4)], found = new Set([0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11]);
  const fp = await X.firstPlayable([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 3, { exclIds: new Set([1]), exclArtists: new Set(["artist 2"]), nameOf: async i => names(i), find: async (t, a) => (found.has(+t.split(" ")[1]) ? { t, a, dz: +t.split(" ")[1] } : null), examine: 50 });
  ok("rules: no starting song, no starting artist, one song per artist", fp.picks.map(p => p.id).join() === "0,3,5" || fp.picks.map(p => p.id).join() === "0,3,7", fp.picks.map(p => p.id));
  ok("…and the songs skipped are counted", fp.log.skipped >= 2, fp.log);
  /* a whole round, with stand-ins: 900 songs in 8 dimensions, 60 artists */
  const n = 900, d = 8, rows = new Int8Array(n * d); const rr = X.rng(99); for (let i = 0; i < n * d; i++) rows[i] = Math.round((rr() * 2 - 1) * 127);
  const E2 = X.fromRows({ songs: n, dims: d, order: "t", built: "test" }, rows);
  const nm = i => (i < n ? ["Track " + i, "Act " + (i % 60)] : null);
  const idOf = t => +String(t).split(" ")[1];
  const songOf = async (t, a) => { const id = idOf(t); if (!(id < n)) return null; const sim = []; for (let k = 1; k <= 40; k++) { const j = (id * 7 + k * 13) % n; sim.push({ id: j, score: 1 / k, t: nm(j)[0], a: nm(j)[1] }); } return { id, similar: sim }; };
  const find = async (t, a) => { const id = idOf(t); return id % 11 === 0 ? null : { t, a, dz: 1e6 + id, prev: "p" + id, isrc: "I" + id }; }; /* every 11th song isn't on Deezer */
  const features = async ts => t => ({ e: (idOf(t.t) % 10) / 10, d: .5, v: .5 });
  const featSim = (f, g) => 1 - Math.abs(f.e - g.e);
  const sets = Array.from({ length: 6 }, (_, s) => ({ name: "Set " + s, intent: "intent " + s, seeds: [0, 1, 2, 3].map(k => ({ t: "Track " + (s * 100 + k * 3 + 1), a: "Act " + ((s * 100 + k * 3 + 1) % 60) })) }));
  const deps = { v: 1, emb: E2, nameOf: async i => nm(i), songOf, find, features, featSim, seed: 4242 };
  const deps2 = { emb: E2, nameOf: async i => nm(i), songOf, find, credits: null, features, featSim, seed: 4242, cond: "identity-visible", retryMs: 0 };
  const manySets = k => Array.from({ length: k }, (_, s) => ({ name: "Set " + s, intent: "intent " + s, seeds: [0, 1, 2].map(j => ({ t: "Track " + ((s * 37 + j * 5 + 2) % n), a: "Act " + (((s * 37 + j * 5 + 2) % n) % 60) })) }));

  /* ===== v1 rounds: built, rated and analysed by the registered rules ===== */
  const R1 = await X.buildRound(sets, deps), R2 = await X.buildRound(sets, deps);
  const items = Object.values(R1.items);
  ok("v1: a round is the same when rebuilt from its seed (songs and order)", JSON.stringify(R1.order) === JSON.stringify(R2.order) && JSON.stringify(R1.items) === JSON.stringify(R2.items));
  const per = s => items.filter(it => it.set === s);
  ok("v1: each set: 5 songs from each of A, B and E", R1.sets.every((x, s) => ["A", "B", "E"].every(m => per(s).filter(it => it.from.includes(m)).length === 5)), R1.sets.map(x => x.n));
  ok("v1: each set: 2 random controls and 2 sound probes", R1.sets.every((x, s) => per(s).filter(it => it.from.includes("control")).length === 2 && per(s).filter(it => it.from.includes("probe")).length === 2), R1.sets.map(x => x.probeNote));
  const seedIds = s => new Set(R1.sets[s].seeds.map(x => x.id)), seedArt = s => new Set(R1.sets[s].seeds.map(x => Core.norm(x.a)));
  ok("v1: no method gets a starting song or a starting artist", items.every(it => !seedIds(it.set).has(it.id) && !seedArt(it.set).has(Core.norm(it.a))));
  ok("v1: one song per artist within each method's list", R1.sets.every((x, s) => ["A", "B", "E"].every(m => { const a = per(s).filter(it => it.from.includes(m)).map(it => it.a); return new Set(a).size === a.length; })));
  ok("v1: songs not on Deezer were skipped by the same rule for every method", items.every(it => it.id % 11 !== 0) && R1.sets.every(x => ["A", "B", "E"].every(m => x.log[m].notFound >= 0)));
  ok("v1: a song several methods found is shown once and counts for each", items.filter(it => it.from.length > 1).every(it => it.from.every(f => ["A", "B", "E"].includes(f))) && new Set(R1.order).size === R1.order.length);
  ok("v1: the order covers every song once, set by set", R1.order.length === items.length && R1.setOrder.length === 6);
  ok("v1: a round records its protocol, seed and data versions", R1.params.v === 1 && R1.params.maxSets === 12 && R1.seed === 4242 && R1.data.emb.order === "t");
  let e3 = null; try { await X.buildRound([{ name: "Thin", intent: "x", seeds: [{ t: "Track 1", a: "Act 1" }, { t: "Nope", a: "None" }, { t: "Nope Again", a: "None" }] }], deps); } catch (e) { e3 = e; }
  ok("v1: a set with fewer than 3 starting songs in the table is refused, and says which", e3 && e3.code === "FEW_SEEDS" && /1 of its/.test(e3.message), e3 && e3.message);
  const R = clone(R1); const frozen = JSON.stringify(R.items);
  let e4 = null; try { X.finish(R); } catch (e) { e4 = e; } ok("v1: a round can't be completed with songs left to rate", e4 && e4.code === "NOT_DONE");
  /* E's own songs fit, A's own songs don't, songs both found are unsure, the rest don't fit; every song new to the rater */
  for (const k of R.order) { const it = R.items[k], a = it.from.includes("A"), e = it.from.includes("E"); const fit = a && e ? 0 : e ? 2 : a ? -2 : -1; X.rate(R, k, { fit, fam: "new", like: 0 }); }
  ok("v1: rating changes no song of the round", JSON.stringify(R.items) === frozen);
  const an = X.analyze(R);
  ok("v1: analysis: E minus A is +1 in every set", an.EA.sets === 6 && an.EA.ds.every(d => d === 1), an.EA.ds);
  ok("v1: analysis: B minus A is reported beside it", an.BA.sets >= 1 && an.BA.diff != null, an.BA);
  ok("v1: analysis: the exact sign-flip test over 6 sets gives 2/64", near(an.p, 2 / 64), an.p);
  ok("v1: analysis: A's own songs fit 0%, E's 100%", an.pooled.A.p === 0 && an.pooled.E.p === 1, an.pooled);
  { const Ru = clone(R1); const k = Ru.order.find(k2 => Ru.items[k2].from.includes("A"));
    for (const kk of Ru.order) { const it = Ru.items[kk], a = it.from.includes("A"), e = it.from.includes("E"); X.rate(Ru, kk, { fit: kk === k ? 0 : a && e ? 0 : e ? 2 : a ? -2 : -1, fam: "new", like: 0 }); } const au = X.analyze(Ru);
    ok("v1: analysis: an unsure rating is left out of the shares and counted apart", au.unsure.A > 0 && au.pooled.A.n === an.pooled.A.n - 1, [au.unsure, au.pooled.A]); }
  const an2 = X.analyze(R, { fam: "known" }); ok("v1: analysis by familiarity: none known here, so no sets", an2.sets === 0 && an2.diff === null);
  X.finish(R); let e5 = null; try { X.rate(R, R.order[0], { fit: 2 }); } catch (e) { e5 = e; } ok("v1: a completed round's ratings can't change", e5 && e5.code === "DONE" && R.status === "done");
  { const Rf = clone(R1); const k = Rf.order[0]; X.rate(Rf, k, { fit: -2 }); X.rate(Rf, k, { shown: true }); X.rate(Rf, k, { fit: 2, fam: "new", like: 0 });
    const x = Rf.ratings[k]; ok("v1: a changed fit answer keeps the first one, marked blind, and lists the change", x.fit0 === -2 && x.blind === true && x.fit === 2 && x.changes.length === 1 && x.changes[0].fit === 2, x);
    ok("v1: a rating keeps exactly v1's fields", Object.keys(x).sort().join() === "at,blind,changes,fam,fit,fit0,like,shown,upd", Object.keys(x));
    const k2 = Rf.order[1]; X.rate(Rf, k2, { shown: true, shownBefore: true }); X.rate(Rf, k2, { fit: 1, fam: "new", like: 0 }); ok("v1: an answer given after choosing to see the title is marked not blind", Rf.ratings[k2].blind === false, Rf.ratings[k2]);
    for (const kk of Rf.order) if (!X.rated(Rf, kk)) X.rate(Rf, kk, { fit: -1, fam: "new", like: 0 });
    const a = X.analyze(Rf, { fam: "all" }); ok("v1: the analysis uses the first answers and counts changes and unblind answers", a.changed === 1 && a.notBlind === 1, { changed: a.changed, notBlind: a.notBlind });
    const it0 = Rf.items[k], m0 = it0.from[0]; const before = X.analyze(Rf, { fam: "all" }).pooled[m0];
    ok("v1: the first answer, not the change, is what counts", before && before.p < 1, before); }
  { const Rp = clone(R1); Rp.order.forEach((k, i) => X.rate(Rp, k, { fit: 2, fam: ["new", "artist", "song"][i % 3], like: 0 }));
    const nn = X.analyze(Rp).pooled.A.n + 0, na = X.analyze(Rp, { fam: "newartist" }).pooled.A.n, kn = X.analyze(Rp, { fam: "known" }).pooled.A.n, all = X.analyze(Rp, { fam: "all" }).pooled.A.n;
    ok("v1: songs not known (artist known or not) + songs known = all; neither known is a subset", nn + kn === all && na < nn, { nn, na, kn, all }); }
  { let calls = 0; const tried = new Map(); const flaky = async (t, a) => { calls++; const id = idOf(t); tried.set(id, (tried.get(id) || 0) + 1); if (id % 7 === 0) throw new Error("network"); return find(t, a); };
    const Rr = await X.buildRound(sets.slice(0, 2), Object.assign({}, deps, { find: flaky, retryMs: 0 }));
    ok("v1: a song is looked up once per round (plus one retry when it fails), whatever lists want it", [...tried.entries()].every(([id, c]) => c === (id % 7 === 0 ? 2 : 1)), [...tried.entries()].filter(([id, c]) => c > (id % 7 === 0 ? 2 : 1)));
    ok("v1: lookups that failed are logged as failed, not as 'not on Deezer'", Rr.sets.some(x => x.log.A.failed + x.log.B.failed + x.log.E.failed > 0) && Object.values(Rr.items).every(it => it.id % 7 !== 0), Rr.sets.map(x => x.log)); }
  { let e6 = null; try { await X.buildRound([sets[0]], Object.assign({}, deps, { songOf: async () => { throw new Error("offline"); }, retryMs: 0 })); } catch (e) { e6 = e; }
    ok("v1: starting songs that couldn't be checked give a 'couldn't reach the table' error", e6 && e6.code === "TABLE", e6 && e6.message); }
  { const Rs = clone(R1); const sealed = X.seal(Rs), txt = JSON.stringify(sealed);
    ok("a sealed round shows no sources", !/"from":/.test(txt) && !/"ranks":/.test(txt) && sealed.sealed === true, txt.slice(0, 200));
    const canon = v => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(y => [y, x[y]])) : x));
    ok("unsealing gives the round back exactly", canon(X.unseal(sealed)) === canon(Rs));
    ok("sealing a sealed round changes nothing (the sources aren't lost)", canon(X.unseal(X.seal(sealed))) === canon(Rs));
    const Rd = clone(R1); Rd.status = "done"; ok("a finished round isn't sealed", X.seal(Rd) === Rd);
    ok("a well-formed round is recognised", X.isRound(R1));
    ok("malformed rounds are refused", !X.isRound({ id: "rbad1", items: {}, order: [] }) && !X.isRound(Object.assign({}, R1, { sets: [] })) && !X.isRound(Object.assign({}, R1, { order: ["nope"] }))); }
  const R3 = clone(R1); R3.order.forEach((k, i) => X.rate(R3, k, { fit: i % 2 ? 2 : -2, fam: "new", like: i % 2 ? -1 : 1 }));
  const an3 = X.analyze(R3); ok("v1: songs that fit but aren't liked, and liked but don't fit, are counted", an3.likeFit.fitsDisliked > 0 && an3.likeFit.likedNotFit > 0, an3.likeFit);
  /* v1's numbers, pinned: a fixed round with varied answers gives exactly what the registered code gave (bootstrap interval included) */
  await sec("v1 pinned", async () => { const Rv = clone(R1);
    Rv.order.forEach(k => { const it = Rv.items[k]; const h = (it.id * 2654435761 >>> 0) % 97; X.rate(Rv, k, { fit: [2, 1, 0, -1, -2][h % 5], fam: ["new", "artist", "song"][(h >> 3) % 3], like: (h % 3) - 1 }); });
    const a = X.analyze(Rv), k = X.analyze(Rv, { fam: "known" }), al = X.analyze(Rv, { fam: "all" });
    ok("v1 pinned: E − A over songs not known: +6.9 points, p 0.375, bootstrap −2.8 to +15.3", a.EA.sets === 6 && near(a.EA.diff, 0.06944444444444443, 1e-12) && a.EA.p === .375 && near(a.EA.ci[0], -0.0277777777777778, 1e-12) && near(a.EA.ci[1], 0.15277777777777776, 1e-12), a.EA);
    ok("v1 pinned: B − A over songs not known: −13.9 points, p 0.1875, bootstrap −30.6 to −1.4", near(a.BA.diff, -0.13888888888888892, 1e-12) && a.BA.p === .1875 && near(a.BA.ci[0], -0.3055555555555555, 1e-12) && near(a.BA.ci[1], -0.013888888888888886, 1e-12), a.BA);
    ok("v1 pinned: known songs: E − A over 2 sets is 0 with a zero-width bootstrap interval", k.EA.sets === 2 && k.EA.diff === 0 && k.EA.p === 1 && k.EA.ci[0] === 0 && k.EA.ci[1] === 0, k.EA);
    ok("v1 pinned: the method is labelled as registered (bootstrap), with v2's t interval beside it for comparison", a.method.registered === true && /bootstrap/.test(a.method.interval) && Array.isArray(a.EA.tci), a.method);
    ok("v1 pinned: all songs analysed over 6 sets", al.EA.sets === 6 && al.BA.sets === 6, [al.EA.sets, al.BA.sets]); });

  /* ===== v2 ===== */
  /* 1. p-values for any number of sets */
  await sec("p-values", async () => {
    const brute = ds => { const S = ds.length, obs = Math.abs(ds.reduce((a, b) => a + b, 0)); let hits = 0; for (let m = 0; m < 2 ** S; m++) { let s = 0; for (let i = 0; i < S; i++) s += (m / 2 ** i) % 2 >= 1 ? -ds[i] : ds[i]; if (Math.abs(s) >= obs - 1e-9) hits++; } return hits / 2 ** S; };
    const rnd = X.rng(5), dsOf = S => Array.from({ length: S }, () => Math.round((rnd() * 2 - .8) * 6) / 6);
    const d12 = dsOf(12), d18 = dsOf(18);
    ok("sign-flip, 12 sets: exact, as a brute-force count", X.signFlip(d12).method === "exact" && near(X.signFlip(d12).p, brute(d12), 1e-12), [X.signFlip(d12), brute(d12)]);
    ok("sign-flip, 18 sets: exact, not missing", X.signFlip(d18).method === "exact" && near(X.signFlip(d18).p, brute(d18), 1e-12), [X.signFlip(d18), brute(d18)]);
    const d20 = Array(20).fill(.2); ok("sign-flip, 20 sets all the same way: exact, 2 / 2^20", X.signFlip(d20).method === "exact" && near(X.signFlip(d20).p, 2 / 2 ** 20, 1e-15), X.signFlip(d20));
    const d22 = dsOf(22), mc = X.signFlip(d22), exact = brute(d22);
    ok("sign-flip, 22 sets: 200,000 seeded random patterns, with its Monte Carlo error", mc.method === "monte carlo" && mc.draws === 200000 && mc.se > 0 && mc.se < .0012, mc);
    ok("…within 4 Monte Carlo errors of the exact value", Math.abs(mc.p - exact) < 4 * mc.se, { mc: mc.p, exact, se: mc.se });
    ok("…and the same every time (fixed seed)", X.signFlip(d22).p === mc.p);
    const all = [1, 2, 5, 16, 17, 21, 40, 64].map(S => X.signFlip(dsOf(S))); ok("a p-value for every size from 1 to 64 sets", all.every(x => x && typeof x.p === "number" && x.p > 0 && x.p <= 1), all.map(x => x && x.p));
    /* through the whole analysis: an 18-set round where E beats A in every set */
    const R18 = await X.buildRound(manySets(18), deps2); for (const k of R18.order) { const it = R18.items[k], a = it.from.includes("A"), e = it.from.includes("E"); X.rate(R18, k, { fit: a && e ? 0 : e ? 2 : a ? -2 : -1, fam: "new" }); }
    const a18 = X.analyze(R18); ok("analysis of an 18-set round: E − A has a p-value (exact, 2 / 2^18)", a18.EA.sets === 18 && near(a18.EA.p, 2 / 2 ** 18, 1e-15) && a18.EA.test.method === "exact", a18.EA);
    const R24 = await X.buildRound(manySets(24), deps2); for (const k of R24.order) { const it = R24.items[k], a = it.from.includes("A"), e = it.from.includes("E"); X.rate(R24, k, { fit: a && e ? 0 : e ? 2 : a ? -2 : -1, fam: "new" }); }
    const a24 = X.analyze(R24); ok("analysis of a 24-set round: E − A has a Monte Carlo p-value and its error", a24.EA.sets === 24 && a24.EA.p > 0 && a24.EA.p < 1e-4 && a24.EA.test.draws === 200000 && a24.EA.test.se > 0, a24.EA.test); });
  /* 2. intervals */
  await sec("intervals", async () => {
    ok("t quantiles: 12.706 (1 df), 2.571 (5), 2.042 (30), 1.998 (63)", near(X.tQuantile(.975, 1), 12.7062, 1e-3) && near(X.tQuantile(.975, 5), 2.570582, 1e-5) && near(X.tQuantile(.975, 30), 2.042272, 1e-5) && near(X.tQuantile(.975, 63), 1.998341, 1e-5));
    const iv = X.tInterval([.1, .2, .3, .4, .5, .6]); ok("t interval over 6 sets: mean ± 2.571 × SD / √6", near(iv.ci[0], .35 - 2.570582 * Math.sqrt(.035) / Math.sqrt(6), 1e-5) && near(iv.ci[1], .35 + 2.570582 * Math.sqrt(.035) / Math.sqrt(6), 1e-5) && iv.df === 5, iv);
    const z = X.tInterval([0, 0, 0, 0, 0, 0]); ok("every set the same: a zero-width interval, flagged as such", z.degenerate === true && z.ci[0] === 0 && z.ci[1] === 0, z);
    ok("an interval stays within −100 to +100 points", (() => { const w = X.tInterval([1, -1, 1]); return w.ci[0] >= -1 && w.ci[1] <= 1; })());
    const Rt = await X.buildRound(sets, deps2); Rt.order.forEach(k => { const it = Rt.items[k]; const h = (it.id * 2654435761 >>> 0) % 97; X.rate(Rt, k, { fit: [2, 1, 0, -1, -2][h % 5], fam: ["new", "artist", "song"][(h >> 3) % 3] }); });
    const a = X.analyze(Rt, { fam: "all" }), tv = X.tInterval(a.EA.ds);
    ok("v2 rounds use the t interval over sets, not the bootstrap", a.EA.interval.method === "t" && near(a.EA.ci[0], tv.ci[0], 1e-12) && near(a.EA.ci[1], tv.ci[1], 1e-12) && a.method.registered === false && /t interval/.test(a.method.interval), [a.EA, a.method]); });
  /* 3. blinding conditions */
  await sec("conditions", async () => {
    let e = null; try { await X.buildRound(sets.slice(0, 1), Object.assign({}, deps2, { cond: undefined })); } catch (x) { e = x; } ok("a v2 round needs its blinding condition chosen at build", e && e.code === "COND", e && e.message);
    const Rv = await X.buildRound(sets.slice(0, 2), deps2), Rh = await X.buildRound(sets.slice(0, 2), Object.assign({}, deps2, { cond: "identity-hidden" }));
    ok("the condition is stored with the round, for the whole round", Rv.cond === "identity-visible" && Rh.cond === "identity-hidden" && Rv.v === 2 && X.isRound(Rv) && X.isRound(Rh) && !X.isRound(Object.assign({}, Rv, { cond: "mixed" })));
    const k = Rh.order[0]; ok("identity hidden: not revealed before any answer", X.revealed(Rh, k) === false);
    X.rate(Rh, k, { fit: -1 }); ok("…nor after the fit answer alone (whether you recognised it is asked first)", X.revealed(Rh, k) === false);
    let eh = null; try { X.rate(Rh, k, { fam: "new" }); } catch (x) { eh = x; } ok("…and 'did you know it before' waits for the reveal", eh && eh.code === "HIDDEN");
    X.rate(Rh, k, { rec: "no" }); const x = Rh.ratings[k]; ok("identity hidden: fit and recognition answered → revealed, with the time", X.revealed(Rh, k) && x.revealAt >= x.fitAt && x.fit0 === -1);
    let er = null; try { X.rate(Rh, k, { rec: "yes" }); } catch (y) { er = y; } ok("recognition can't change once the title shows", er && er.code === "REVEALED" && Rh.ratings[k].rec === "no");
    X.rate(Rh, k, { fit: 2 }); X.rate(Rh, k, { fam: "artist" });
    ok("a revised answer after the reveal is kept apart; the first one counts", x.fit0 === -1 && x.fit === 2 && x.changes.length === 1 && x.changes[0].afterReveal === true && X.rated(Rh, k));
    const kv = Rv.order[0]; ok("identity visible: shown from the start (no reveal step)", X.revealed(Rv, kv) === true);
    let ev = null; try { X.rate(Rv, kv, { rec: "yes" }); } catch (y) { ev = y; } ok("identity visible: no 'recognised while listening' question", ev && ev.code === "ANSWER");
    X.rate(Rv, kv, { fit: 1, fam: "new" }); ok("identity visible: fit and familiarity are enough to go on", X.rated(Rv, kv));
    const kh2 = Rh.order[1]; X.rate(Rh, kh2, { fit: 1 }); ok("identity hidden: a song isn't done without the recognition answer", !X.rated(Rh, kh2));
    let eo = null; try { X.measure(Rh, kh2, { opened: Date.now() }); } catch (y) { eo = y; } ok("identity hidden: the full song (which shows the title) can't be opened before the answers", eo && eo.code === "HIDDEN" && !Rh.ratings[kh2].openedAt);
    X.measure(Rh, k, { opened: 123 }); X.measure(Rv, kv, { opened: 456 }); ok("…and once revealed (or in identity-visible rounds) opening it is recorded", Rh.ratings[k].openedAt === 123 && Rv.ratings[kv].openedAt === 456);
    /* the answers given once the title showed are analysed on their own; the first answers stay the main result */
    for (const kk of Rh.order) if (!X.rated(Rh, kk)) { const it = X.unseal(X.stored(Rh)).items[kk]; X.rate(Rh, kk, { fit: it.from.includes("E") ? 2 : -2, rec: "no" }); X.rate(Rh, kk, { fam: "new" }); if (it.from.includes("A")) X.rate(Rh, kk, { fit: 2 }); }
    X.finish(Rh); const first = X.analyze(Rh), rev = X.analyze(Rh, { answer: "after" });
    ok("identity hidden: first answers and answers after the reveal give separate results", first.answer === "first" && rev.answer === "after" && rev.pooled.A.p > first.pooled.A.p, [first.pooled.A, rev.pooled.A]);
    const ex = X.exportOf(Rh); ok("…and the export carries both, labelled", ex.summary.after && ex.summary.after.EA && ex.summary.groups.new.EA.sets === first.EA.sets && ex.summary.cond === "identity-hidden", ex.summary && ex.summary.after); });
  /* 4. answers */
  await sec("answers", async () => {
    const Ra = await X.buildRound(sets.slice(0, 2), deps2), k = Ra.order[0], k2 = Ra.order[1];
    X.rate(Ra, k, { fit: 2 }); X.rate(Ra, k, { fam: "song" });
    ok("liking is optional: fit and familiarity complete a song, liking skipped", X.rated(Ra, k) && Ra.ratings[k].like === undefined);
    X.rate(Ra, k2, { fit: -2, fam: "new", like: 1 }); X.rate(Ra, k2, { like: null });
    ok("a liking answer can be taken back to 'skip'", Ra.ratings[k2].like === null && X.rated(Ra, k2));
    let eb = null; try { X.rate(Ra, k2, { like: 5 }); } catch (x) { eb = x; } ok("only the offered answers are taken", eb && eb.code === "ANSWER");
    const lg = Ra.ratings[k].log; ok("every answer is logged with its time", lg.length === 2 && lg[0][0] === "fit" && lg[1][0] === "fam" && lg.every(l => typeof l[2] === "number"), lg);
    X.measure(Ra, k, { seen: Ra.ratings[k].at - 4000 }); X.measure(Ra, k, { played: 12.34, plays: 1 }); X.measure(Ra, k, { played: 5, dwell: 9000 });
    const m = Ra.ratings[k]; ok("seconds of sample played and time on screen are recorded", m.played === 17.3 && m.plays === 1 && m.dwell === 9000 && m.seenAt > 0, m);
    const t = X.timing(Ra); ok("time per song is measured from those records", t.songs === 2 && t.toAnswer >= 4 && t.played >= 0, t);
    for (const kk of Ra.order) if (!X.rated(Ra, kk)) X.rate(Ra, kk, { fit: 1, fam: "new" });
    const k3 = Ra.order[2], k4 = Ra.order[3], k5 = Ra.order[4]; X.rate(Ra, k3, { like: -1 }); X.rate(Ra, k4, { like: 0 }); X.rate(Ra, k5, { like: null });
    const a = X.analyze(Ra, { fam: "all" }), counted = kk => Ra.ratings[kk].fit0 !== 0;
    const pressed = Ra.order.filter(kk => counted(kk) && Ra.ratings[kk].like === null).length, untouched = Ra.order.filter(kk => counted(kk) && !("like" in Ra.ratings[kk])).length;
    ok("enjoyment: 'Skip' pressed, never answered, and 'neither' (a real answer) are counted apart", a.likeSkipped === pressed && pressed === 2 && a.likeUnanswered === untouched && untouched > 0 && a.likeFit.n === 2 && a.likeFit.fitsDisliked === 1, [a.likeSkipped, pressed, a.likeUnanswered, untouched, a.likeFit]);
    const Rh = await X.buildRound(sets.slice(0, 1), Object.assign({}, deps2, { cond: "identity-hidden" })); const kh = Rh.order[0];
    X.rate(Rh, kh, { fit: 2, rec: "yes" }); X.rate(Rh, kh, { fam: "artist" }); for (const kk of Rh.order) if (!X.rated(Rh, kk)) { X.rate(Rh, kk, { fit: 2, rec: "no" }); X.rate(Rh, kk, { fam: "new" }); }
    ok("a song recognised while listening counts as known", X.analyze(Rh, { fam: "known" }).pooled.A != null || X.analyze(Rh, { fam: "known" }).pooled.B != null || X.analyze(Rh, { fam: "known" }).pooled.E != null || X.analyze(Rh, { fam: "known" }).pooled.control != null || X.analyze(Rh, { fam: "known" }).pooled.probe != null); });
  /* 5. credited artists */
  await sec("credits", async () => {
    const C = (a, t, c) => X.creditsOf(a, t, c), has = (cr, k) => cr.whole.has(k), clash = (a, b) => X.creditClash(a, b);
    const f1 = C("Artist 1 feat. Artist 2", "Song A"); ok("credits: 'feat.' in the artist field marks two artists", has(f1, "artist 1") && has(f1, "artist 2"), [...f1.whole]);
    const f2 = C("Artist 1", "Song A (feat. Artist 3 & Artist 4)"); ok("credits: a bracketed feat. in the title, its '&' read both ways", has(f2, "artist 1") && has(f2, "artist 3 and artist 4") && f2.maybe.has("artist 3") && f2.maybe.has("artist 4"), [[...f2.whole], [...f2.maybe]]);
    const f3 = C("Artist 1", "Song A ft. Artist 5"); ok("credits: an unbracketed 'ft.' in the title", has(f3, "artist 5"));
    const f4 = C("Artist 1", "Song A [with Artist 6]"); ok("credits: '(with …)' in brackets is a credit", has(f4, "artist 6"));
    const f5 = C("Artist 1", "Stay With Me"); ok("credits: a bare 'with' in a title is part of the title", f5.whole.size === 1 && !f5.maybe.size, [...f5.whole]);
    const f6 = C("Artist 7 x Artist 8", "Song B"), f7 = C("Artist 9, Artist 10", "Song C"), f8 = C("Artist 11 with Artist 12", "Song D");
    ok("credits: ' x ', commas and ' with ' in an artist field give maybe names", f6.maybe.has("artist 8") && f7.maybe.has("artist 10") && f8.maybe.has("artist 12") && has(f7, "artist 9 artist 10"), [[...f6.maybe], [...f7.maybe], [...f8.maybe]]);
    const f9 = C("Artist 1; Artist 13", "Song E"); ok("credits: Deezer's contributor list (joined with ';') is read as it is", has(f9, "artist 13") && !f9.maybe.size);
    const f10 = C("Artist 1", "Song F", ["Artist 1", "Artist 14 & Artist 15"]); ok("credits: contributors are whole names, never split", has(f10, "artist 14 and artist 15") && !f10.maybe.has("artist 15"));
    const jp = C("アーティスト1 feat. 歌手2", "曲"), ru = C("Исполнитель 1 & Исполнитель 2", "Песня"), ko = C("가수1×가수2", "노래"), ar = C("فنان 1", "أغنية (feat. فنان 2)");
    /* names are compared in the app's normal form (Hangul syllables, for one, are split into their letters by it, on both sides alike) */
    const N = Core.norm;
    ok("credits: non-Latin names keep their letters (Japanese, Cyrillic, Korean, Arabic)", has(jp, N("歌手2")) && has(jp, N("アーティスト1")) && ru.maybe.has(N("Исполнитель 2")) && ko.maybe.has(N("가수2")) && has(ar, N("فنان 2")), [[...jp.whole], [...ru.maybe], [...ko.maybe], [...ar.whole]]);
    ok("exclusion: a Korean seed credit excludes a song by the same name, written precomposed", !!clash(C("가수2", "노래 2"), X.mergeCredits([ko])) && !clash(C("가수3", "노래 2"), X.mergeCredits([C("가수1", "노래")])));
    const seeds = X.mergeCredits([C("Artist 1 feat. Artist 2", "Seed 1"), C("Duo One & Duo Two", "Seed 2"), C("Тест Артист", "Сид", ["Тест Артист", "Гость"])]);
    ok("exclusion: a song by a featured seed artist", !!clash(C("Artist 2", "Other"), seeds));
    ok("exclusion: a song featuring a seed artist in its title", !!clash(C("Artist 20", "Other (feat. Artist 1)"), seeds));
    ok("exclusion: a song by one half of a seed's '&' credit", !!clash(C("Duo Two", "Other"), seeds));
    ok("no guess: a song by 'Duo Two & Artist 21' isn't excluded by a seed 'Duo One & Duo Two' (both sides ambiguous)", !clash(C("Duo Two & Artist 21", "Other"), seeds));
    ok("exclusion: a seed's contributor (non-Latin)", !!clash(C("Гость", "Песня 2"), seeds) && !clash(C("Гостья", "Песня 2"), seeds));
    ok("no exclusion for a merely similar name", !clash(C("Artist 22", "Other"), seeds) && !clash(C("Artist 1 Tribute Band", "Other"), seeds));
    /* in a build: the same rule for A, B, E, the controls and the probes, and seeds missing from the table count too */
    const feat = async (t, a) => { const id = idOf(t); if (id % 11 === 0) return null; return { t: id % 13 === 0 ? t + " (feat. Act 4)" : t, a, dz: 1e6 + id, prev: "p" + id, isrc: "I" + id }; };
    const contrib = async x => { const id = x.dz - 1e6; if (x.dz === 999) return ["Ghost Singer"]; return id % 17 === 0 ? [nm(id)[1], "Act 7"] : id % 19 === 0 ? [nm(id)[1], "Ghost Singer"] : [nm(id)[1]]; };
    const s0 = clone(sets[0]); s0.seeds.push({ t: "Not In Table", a: "Ghost Singer", dz: 999 });
    const V1 = await X.buildRound([s0, sets[1]], Object.assign({}, deps, { find: feat })), V2 = await X.buildRound([s0, sets[1]], Object.assign({}, deps2, { find: feat, credits: contrib }));
    const featIn = Rr => Object.values(Rr.items).filter(it => it.set === 0 && /feat\. Act 4/.test(it.t));
    ok("the stand-in round has songs featuring a seed artist under v1's first-artist rule", featIn(V1).length > 0, featIn(V1).map(it => it.t));
    ok("v2: no song in set 0 features a seed artist, in any list or control", featIn(V2).length === 0);
    const contribIn = Rr => Object.values(Rr.items).filter(it => it.set === 0 && ((it.id % 17 === 0) || (it.id % 19 === 0)));
    ok("v2: no song in set 0 has a seed artist (or a missing seed's artist) among its Deezer contributors", contribIn(V2).length === 0, contribIn(V2).map(it => [it.t, it.credits]));
    ok("v2: set 1's starting songs don't credit Act 4, so its songs featuring Act 4 stay eligible", Object.values(V2.items).some(it => it.set === 1 && /feat\. Act 4/.test(it.t)) || !Object.values(V1.items).some(it => it.set === 1 && /feat\. Act 4/.test(it.t)));
    ok("v2: songs passed over for a credit are counted in each list's log", V2.sets[0].log.A.credit + V2.sets[0].log.B.credit + V2.sets[0].log.E.credit + V2.sets[0].log.control.credit > 0, V2.sets[0].log);
    ok("v2: the credited names of every starting song are recorded with the set", V2.sets[0].credits.names.includes("ghost singer") && V2.sets[0].credits.names.includes("act 4"), V2.sets[0].credits);
    ok("v2: one song per first artist within each list, as before", V2.sets.every((x, s) => ["A", "B", "E"].every(m => { const a = Object.values(V2.items).filter(it => it.set === s && it.from.includes(m)).map(it => Core.norm(Core.firstArtist(it.a))); return new Set(a).size === a.length; }))); });
  /* 6. equal starting information */
  await sec("effective seeds", async () => {
    const s0 = clone(sets[0]); s0.seeds.push({ t: "Not In Table", a: "Ghost Singer", isrc: "GHOST1", dz: 999 }); let seen = null;
    const spy = async (ts, opt) => { seen = ts.map(t => t.t); return features(ts, opt); };
    const V1 = await X.buildRound([s0], Object.assign({}, deps, { features: async ts => { seen = ts.map(t => t.t); return features(ts); } })); const seen1 = seen;
    const V2 = await X.buildRound([s0], Object.assign({}, deps2, { features: spy }));
    ok("(v1 compared the probes' sound with a seed missing from the table)", seen1.includes("Not In Table") && V1.sets[0].probeInfo.seedsWithSound === 5, V1.sets[0].probeInfo);
    ok("v2: the probes' sound is compared only with the starting songs in the table", !seen.includes("Not In Table") && V2.sets[0].probeInfo.seedsWithSound === 4, [seen.slice(0, 6), V2.sets[0].probeInfo]);
    ok("v2: seeds missing from the table are recorded apart", V2.sets[0].missing.length === 1 && V2.sets[0].missing[0].t === "Not In Table" && V2.sets[0].seeds.length === 4); });
  /* 7. a list with no eligible song in a set */
  await sec("no eligible song", async () => {
    const ids2 = (await Promise.all(sets[2].seeds.map(x => songOf(x.t, x.a)))).map(e => e.id), eTop = new Set(X.ranked(X.cosAll(E2, X.centroid(E2, ids2))).slice(0, 80));
    const hole = async (t, a) => (eTop.has(idOf(t)) && idOf(t) % 1 === 0 && t.startsWith("Track") && !sets[2].seeds.some(x => x.t === t) ? null : find(t, a));
    const Rn = await X.buildRound(sets, Object.assign({}, deps2, { find: hole }));
    ok("build: a set where E found nothing eligible records it, with nothing put in its place", Rn.sets[2].none.includes("E") && Rn.sets[2].n.E === 0 && !Object.values(Rn.items).some(it => it.set === 2 && it.from.includes("E")) && Rn.sets[2].log.E.examined === 60, [Rn.sets[2].none, Rn.sets[2].n, Rn.sets[2].log.E]);
    for (const k of Rn.order) { const it = Rn.items[k]; X.rate(Rn, k, { fit: it.from.includes("E") ? 2 : -1, fam: "new" }); }
    const a = X.analyze(Rn);
    ok("analysis: that set is left out of E − A, and the count says why", a.EA.sets === 5 && a.EA.leftOut.noEligible.join() === "2" && a.noEligible.E === 1, [a.EA.sets, a.EA.leftOut, a.noEligible]);
    ok("analysis: B − A still uses it", a.BA.sets === 6 && !a.BA.leftOut.noEligible.length, a.BA.leftOut);
    const Rk = clone(Rn); for (const k of Rk.order) X.rate(Rk, k, { fam: Rk.items[k].set === 4 && Rk.items[k].from.includes("A") ? "song" : "new" });
    const b = X.analyze(Rk); ok("analysis: a set with no rated song of a list in the group is counted apart", b.EA.leftOut.noAnswers.includes(4) && b.EA.sets === 4, b.EA.leftOut);
    const Rx = clone(Rn); X.finish(Rx); const ex = X.exportOf(Rx);
    ok("export: the sets where a list had no eligible song, and each contrast's left-out sets", ex.summary.noEligible.E === 1 && ex.summary.noEligibleSets.length === 1 && ex.summary.noEligibleSets[0].none.join() === "E" && ex.summary.groups.new.EA.leftOut.noEligible.join() === "2" && ex.sets[2].none.join() === "E", ex.summary && [ex.summary.noEligible, ex.summary.noEligibleSets]);
    const R1d = clone(R1); R1d.order.forEach(k => X.rate(R1d, k, { fit: 1, fam: "new", like: 0 })); X.finish(R1d); const e1 = X.exportOf(R1d);
    ok("export: a v1 round is exported as it was, with nothing added", !("summary" in e1) && JSON.stringify(e1) === JSON.stringify(Object.assign({ app: "prendete-mix", kind: "assessment" }, R1d))); });
  /* 8. the build: timings, limits, checkpoints, the sound step */
  await sec("build", async () => {
    const Rb = await X.buildRound(sets, Object.assign({}, deps2, { credits: async x => [nm(x.dz - 1e6) ? nm(x.dz - 1e6)[1] : "x"] }));
    const p = Rb.build.parts[0], sb = Rb.sets[0].build;
    ok("timings: the embedding load and check, and the whole build, are stored", p.ms.emb >= 0 && p.ms.check >= 0 && p.ms.total >= 0 && Rb.build.ms === p.ms.total, p.ms);
    ok("timings: every step of every set (table, credits, scoring, each list's lookups, controls, pool, sound)", Rb.sets.every(s => ["table", "seedCredits", "score", "A", "B", "E", "control", "pool", "seedLookups", "sound", "probeCredits", "total"].every(k => typeof s.build.ms[k] === "number")), sb.ms);
    ok("requests: counts and durations per kind", sb.req.find.n > 0 && sb.req.credits.n > 0 && sb.req.table.n === 4 && sb.req.find.spread.reduce((a, b) => a + b, 0) === sb.req.find.n, sb.req);
    const sum = X.buildSummary(Rb); ok("a summary over the sets", sum.steps.A >= 0 && sum.req.find.n > 0 && sum.parts === 1, sum);
    { let hid = 0; const ev = []; const Rh = await X.buildRound(sets.slice(0, 3), Object.assign({}, deps2, { songOf: async (t, a) => { hid += 62.5; return songOf(t, a); }, hiddenMs: () => hid, events: ev })); ev.push({ ev: "hidden", at: 5 }, { ev: "visible", at: 9 }, { ev: "wake", at: 1 });
      const sh = X.buildSummary(Rh); ok("the time each set spent with the page hidden, and the page's visibility and wake-lock events, are stored", Rh.sets.every(s => s.build.hiddenMs === 250) && sh.hiddenMs === 750 && sh.hidden === 1 && sh.wake === "held", [Rh.sets.map(s => s.build.hiddenMs), sh]); }
    /* bounded concurrency, and the same songs as one lookup at a time */
    let active = 0, peak = 0; const slow = async (t, a) => { active++; peak = Math.max(peak, active); await new Promise(r => setTimeout(r, 3)); active--; return find(t, a); };
    const Rc4 = await X.buildRound(sets.slice(0, 3), Object.assign({}, deps2, { find: slow, ahead: 4 })), peak4 = peak; peak = 0;
    const Rc1 = await X.buildRound(sets.slice(0, 3), Object.assign({}, deps2, { find: slow, ahead: 1 })), peak1 = peak;
    ok("lookups run up to 4 at a time", peak4 > 1 && peak4 <= 4 && peak1 === 1, [peak4, peak1]);
    ok("…and give the same songs, order and logs as one at a time", JSON.stringify(Rc4.items) === JSON.stringify(Rc1.items) && JSON.stringify(Rc4.order) === JSON.stringify(Rc1.order) && JSON.stringify(Rc4.sets.map(s => [s.log, s.n])) === JSON.stringify(Rc1.sets.map(s => [s.log, s.n])));
    /* against the plain build (one lookup at a time, no time limit, nothing shared between lists), with answers arriving out of order
       (each lookup takes a different, seeded time) and contributors read for every song: the same seed gives the same lists */
    { const lat = X.rng(31); const delays = new Map(); const wait = k => { if (!delays.has(k)) delays.set(k, Math.floor(lat() * 8)); return new Promise(r => setTimeout(r, delays.get(k))); };
      let nFind = 0, nCred = 0; const jit = async (t, a) => { nFind++; await wait("f" + t); return find(t, a); }, cred = async x => { nCred++; await wait("c" + x.dz); return [nm(x.dz - 1e6)[1]].concat((x.dz - 1e6) % 29 === 0 ? ["Act 3"] : []); };
      const o2 = Object.assign({}, deps2, { find: jit, credits: cred, sets: undefined });
      const fast = await X.buildRound(sets, o2), fastN = [nFind, nCred]; nFind = nCred = 0;
      const ref = await X.buildRound(sets, Object.assign({}, o2, { plain: true })), refN = [nFind, nCred];
      const lists = Rr => JSON.stringify(Rr.sets.map((s, si) => ["A", "B", "E", "control", "probe"].map(m => Object.values(Rr.items).filter(it => it.set === si && it.from.includes(m)).map(it => [it.id, it.ranks[m]]).sort((a, b) => a[0] - b[0]))));
      ok("same seed, same lists (A, B, E, controls, probes, with ranks) with and without the faster build", lists(fast) === lists(ref) && JSON.stringify(fast.order) === JSON.stringify(ref.order), [lists(fast).slice(0, 120), lists(ref).slice(0, 120)]);
      ok("…the same songs passed over, by the same rules, in every list", JSON.stringify(fast.sets.map(s => [s.log, s.none, s.n])) === JSON.stringify(ref.sets.map(s => [s.log, s.none, s.n])));
      ok("…with fewer requests (each song looked up once per round)", fastN[0] < refN[0] && fastN[1] < refN[1], { fast: fastN, plain: refN }); }
    /* a lookup that never answers is tried again, then stops the set (kept for resuming) instead of passing the song over */
    { const stuck = async (t, a) => (idOf(t) % 23 === 0 ? new Promise(() => {}) : find(t, a)); const cpt = []; let et = null;
      try { await X.buildRound(sets.slice(0, 2), Object.assign({}, deps2, { find: stuck, timeoutMs: 20, checkpoint: async s => { cpt.push(s); } })); } catch (x) { et = x; }
      ok("a lookup that never answers is tried 5 times, then stops the set with the finished sets kept (not passed over)", et && et.code === "TIMEOUT" && /5 tries/.test(et.message) && cpt.length <= 1, [et && et.code, et && et.message, cpt.length]); }
    /* a lookup that times out once (a phone pausing the page mid-request) is tried again: the lists are those of a build without the delay,
       and the retry is counted */
    { const ref = await X.buildRound(sets.slice(0, 2), deps2); const second = Object.values(ref.items).filter(it => it.set === 0 && X.unseal(X.stored(ref)).items[it.key].from.includes("A"))[1];
      const sid = X.unseal(X.stored(ref)).items[second.key].id; let firstTry = true;
      const late = async (t, a) => { if (idOf(t) === sid && firstTry) { firstTry = false; return new Promise(r => setTimeout(() => r(find(t, a)), 200)); } return find(t, a); };
      const Rl = await X.buildRound(sets.slice(0, 2), Object.assign({}, deps2, { find: late, timeoutMs: 40 }));
      const lists = Rr => JSON.stringify(Rr.sets.map((s, si) => ["A", "B", "E", "control", "probe"].map(m => Object.values(Rr.items).filter(it => it.set === si && it.from.includes(m)).map(it => [it.id, it.ranks[m]]).sort((x, y) => x[0] - y[0]))));
      ok("a lookup that timed out is tried again: the same lists as without the delay, and the retry is recorded", lists(Rl) === lists(ref) && Rl.sets[0].build.req.find.retries === 1 && Rl.sets[0].build.req.find.timeouts === 1 && X.buildSummary(Rl).req.find.retries === 1, Rl.sets[0].build.req.find); }
    /* contributors that can't be read: the song is checked on its names alone, and recorded as such */
    { const flaky = async x => ((x.dz - 1e6) % 5 === 0 ? Promise.reject(new Error("offline")) : [nm(x.dz - 1e6)[1]]);
      const Ru = await X.buildRound(sets.slice(0, 1), Object.assign({}, deps2, { credits: flaky })), U = Object.values(Ru.items);
      ok("songs whose contributors couldn't be read are recorded as such (and counted in the list's log)", U.some(it => it.creditsRead === false) && U.every(it => (it.creditsRead === false) === ((it.dz - 1e6) % 5 === 0)) && Ru.sets[0].log.A.unchecked + Ru.sets[0].log.B.unchecked + Ru.sets[0].log.E.unchecked + Ru.sets[0].log.control.unchecked > 0, U.map(it => [it.dz, it.creditsRead])); }
    /* checkpoints: stop after two sets, resume, and get what an uninterrupted build gives */
    const cps = []; let e = null; try { await X.buildRound(sets, Object.assign({}, deps2, { checkpoint: async s => { cps.push(clone(s)); }, stop: () => cps.length >= 2 })); } catch (x) { e = x; }
    ok("a stopped build keeps a checkpoint after each finished set", e && e.code === "STOPPED" && cps.length === 2 && cps[1].done === 2 && cps[1].round.sealed === true && !/"from":/.test(JSON.stringify(cps[1].round)), e && e.message);
    const full = await X.buildRound(sets, deps2), res = await X.buildRound(sets, Object.assign({}, deps2, { resume: cps[1] }));
    /* compared field by field (a song's fields come back from its sealed checkpoint in another order, which means nothing) */
    const canon = v => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(y => [y, x[y]])) : x));
    const strip = Rr => canon({ items: Rr.items, order: Rr.order, sets: Rr.sets.map(s => Object.assign({}, s, { build: null })), sittings: Rr.sittings });
    ok("resuming gives exactly the round an uninterrupted build gives", strip(res) === strip(full) && res.build.parts.length === 2 && res.id === cps[1].round.id);
    const res2 = await X.buildRound(sets, Object.assign({}, deps2, { resume: cps[1], find: async (t, a) => (idOf(t) % 2 ? null : find(t, a)) }));
    ok("resuming never changes the sets already finished", JSON.stringify(res2.sets.slice(0, 2).map(s => Object.assign({}, s, { build: null }))) === JSON.stringify(full.sets.slice(0, 2).map(s => Object.assign({}, s, { build: null }))) && Object.values(res2.items).filter(it => it.set < 2).length === Object.values(full.items).filter(it => it.set < 2).length);
    let ed = null; try { await X.buildRound(sets, Object.assign({}, deps2, { resume: cps[1], emb: X.fromRows({ songs: n, dims: d, order: "other", built: "test" }, rows) })); } catch (x) { ed = x; }
    ok("a build can't resume on different song data", ed && ed.code === "RESUME_DATA");
    const changed = clone(sets); changed[0].intent = "another intent"; let es = null; try { await X.buildRound(changed, Object.assign({}, deps2, { resume: cps[1] })); } catch (x) { es = x; }
    ok("…nor on sets that changed since it stopped", es && es.code === "RESUME" && full.sheet === X.sheetKey(sets) && X.sheetKey(changed) !== full.sheet, es && es.message);
    /* a song table name that can't be read stops the set (kept for resuming), instead of passing that song over by chance */
    { const cps2 = []; let en = null, broken = false; const badName = async i => { if (broken) throw new Error("offline"); return nm(i); };
      try { await X.buildRound(sets.slice(0, 2), Object.assign({}, deps2, { nameOf: badName, checkpoint: async s => { cps2.push(s); broken = true; } })); } catch (x) { en = x; }
      ok("a song table name that can't be read stops the build with the finished sets kept, not skipped silently", en && en.message === "offline" && cps2.length === 1 && cps2[0].done === 1, [en && en.message, cps2.length]); }
    /* the in-browser sound step is off unless asked for */
    let asked = null; const fsp = async (ts, opt) => { asked = opt; return features(ts, opt); };
    const Rs0 = await X.buildRound(sets.slice(0, 1), Object.assign({}, deps2, { features: fsp })); const off = asked;
    const Rs1 = await X.buildRound(sets.slice(0, 1), Object.assign({}, deps2, { features: fsp, sound: true }));
    ok("the in-browser sound step is off by default and recorded; it can be switched on", off && off.analyse === false && Rs0.sound === false && asked.analyse === true && Rs1.sound === true && Rs0.sets[0].probeInfo.analysed === false);
    const none = async () => t => null; const Rp = await X.buildRound(sets.slice(0, 1), Object.assign({}, deps2, { features: none }));
    ok("without sound data, probes are marked unavailable, not filled in", !Object.values(Rp.items).some(it => it.from.includes("probe")) && /sound data/.test(Rp.sets[0].probeNote), Rp.sets[0].probeNote); });
  /* 9. up to 64 sets, over several sittings */
  await sec("sittings", async () => {
    ok("v2 allows up to 64 sets; v1's limit stays 12", X.PROTOCOL.maxSets === 64 && X.PROTOCOL_V1.maxSets === 12 && X.PROTOCOLS[1] === X.PROTOCOL_V1);
    let e = null; try { await X.buildRound(manySets(65), deps2); } catch (x) { e = x; } ok("65 sets are refused", e && e.code === "MANY_SETS");
    const Rm = await X.buildRound(manySets(13), Object.assign({}, deps2, { sittingSets: 6 }));
    ok("13 sets at 6 per sitting: sittings of 6, 6 and 1, in the round's set order", Rm.sittings.map(x => x.length).join() === "6,6,1" && Rm.sittings.flat().join() === Rm.setOrder.join());
    const order = Rm.order.map(k => X.sittingOf(Rm, k)); ok("songs are ordered sitting by sitting", order.every((x, i) => i === 0 || x >= order[i - 1]));
    let st = X.sitting(Rm); ok("progress is per sitting", st.k === 0 && st.n === 3 && st.done === 0 && !st.complete);
    for (const k of st.keys) X.rate(Rm, k, { fit: 1, fam: "new" }); st = X.sitting(Rm); ok("finishing the first sitting moves on to the second", st.k === 1 && st.finished[0] === true && st.done === 0);
    const kept = X.stored(Rm), txt = JSON.stringify(kept);
    ok("mid-round the round is saved with its sources sealed, ratings intact", kept.sealed === true && !/"from":/.test(txt) && Object.keys(kept.ratings).length === Object.keys(Rm.ratings).length && X.isRound(kept));
    let ef = null; try { X.finish(kept); } catch (x) { ef = x; } ok("it can't be finished before every sitting is done", ef && ef.code === "NOT_DONE");
    for (const k of kept.order) if (!X.rated(kept, k)) X.rate(kept, k, { fit: -1, fam: "new" });
    X.finish(kept); ok("finishing unseals the sources", kept.status === "done" && !kept.sealed && Object.values(kept.items).every(it => Array.isArray(it.from)) && X.analyze(kept).EA.sets > 0); });

  /* 10. the sealed form says nothing about the sources (review finding 1) */
  await sec("seal: sources", async () => {
    const SRC = ["from", "ranks", "comm", "sound", "id", "pop", "prev"], ORDER = ["A", "B", "E", "control", "probe"];
    /* the same songs, found by other lists: within each set, every song's source fields go to another song of the set, and the songs are
       put in the order a build would have found them in under those sources. Everything else stays with the song */
    const relabel = (Rr, shift) => { const out = clone(Rr), items = {};
      for (let si = 0; si < Rr.sets.length; si++) { const ks = Object.keys(Rr.items).filter(k => Rr.items[k].set === si);
        ks.forEach((k, i) => { const from = Rr.items[ks[(i + shift) % ks.length]]; for (const f of SRC) { delete out.items[k][f]; if (f in from) out.items[k][f] = clone(from[f]); } });
        const rk = it => { const m = ORDER.findIndex(x => it.from.includes(x)); return m * 1000 + (it.ranks[ORDER[m]] || 0); };
        ks.slice().sort((x, y) => rk(out.items[x]) - rk(out.items[y])).forEach(k => { items[k] = out.items[k]; }); }
      out.items = items; return out; };
    const blobless = Rr => JSON.stringify(X.stored(Rr), (k, v) => (k === "sealed" ? undefined : v));
    for (const cond of ["identity-visible", "identity-hidden"]) {
      const Rs = await X.buildRound(sets, Object.assign({}, deps2, { cond, credits: async x => [nm(x.dz - 1e6)[1]] }));
      Rs.order.slice(0, 7).forEach((k, i) => { if (cond === "identity-hidden") { X.rate(Rs, k, { fit: i % 2 ? 2 : -1, rec: "no" }); X.rate(Rs, k, { fam: "new" }); } else X.rate(Rs, k, { fit: 1, fam: "new" }); });
      const alt1 = relabel(Rs, 1), alt2 = relabel(Rs, 3);
      ok(`${cond}: the stand-in really has other sources (the unsealed rounds differ)`, JSON.stringify(alt1.items) !== JSON.stringify(Rs.items) && JSON.stringify(Object.keys(alt1.items)) !== JSON.stringify(Object.keys(Rs.items)));
      ok(`${cond}: a sealed round's text, apart from the sealed blobs, is the same whatever the sources (order, popularity, sample addresses)`, blobless(Rs) === blobless(alt1) && blobless(Rs) === blobless(alt2));
      const sealed = X.stored(Rs), txt = JSON.stringify(sealed), its = Object.values(sealed.items);
      ok(`${cond}: sealed: no source, rank, popularity or song-table number in plain, and no sample address at all`, its.every(it => !SRC.some(f => f in it) && typeof it.sealed === "string") && !/"prev":/.test(txt) && !/"pop":/.test(txt), its[0]);
      ok(`${cond}: songs are kept in the order they're rated in, with keys that carry no song-table number`, JSON.stringify(Object.keys(sealed.items)) === JSON.stringify(Rs.order) && Rs.order.every(k => /^s\d+-\d+$/.test(k) && +k.split("-")[1] <= Rs.order.filter(x => Rs.items[x].set === Rs.items[k].set).length), Rs.order.slice(0, 5));
      const canon = v => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(y => [y, x[y]])) : x));
      ok(`${cond}: unsealing gives the round back exactly, and sealing twice changes nothing`, canon(X.unseal(sealed)) === canon(Rs) && JSON.stringify(X.stored(sealed)) === txt);
      /* the review's rule: the first n.A songs stored in a set are A's, then B's own, then E's own */
      let right = 0, tot = 0; for (let si = 0; si < sets.length; si++) { const ks = Object.keys(sealed.items).filter(k => sealed.items[k].set === si), n = sealed.sets[si].n;
        ks.forEach((k, i) => { const g = i < n.A ? "A" : i < n.A + n.B - n.AB ? "B" : i < n.A + n.B - n.AB + n.E - n.AE ? "E" : "other", truth = Rs.items[k].from; tot++; if (truth.includes(g) || (g === "other" && !truth.some(f => ["A", "B", "E"].includes(f)))) right++; }); }
      ok(`${cond}: the storage-order rule no longer names the sources (it named 82 of 89 before)`, right / tot < .6, [right, tot]);
      /* the stopped build's checkpoint is sealed the same way */
      const cps = []; try { await X.buildRound(sets, Object.assign({}, deps2, { cond, checkpoint: async x => cps.push(x), stop: () => cps.length >= 2 })); } catch {}
      const cpi = Object.values(cps[1].round.items); ok(`${cond}: a stopped build's checkpoint is sealed alike`, cpi.every(it => !SRC.some(f => f in it)) && JSON.stringify(Object.keys(cps[1].round.items)) === JSON.stringify(Object.keys(cps[1].round.items).slice().sort((x, y) => cps[1].round.items[x].set - cps[1].round.items[y].set || +x.split("-")[1] - +y.split("-")[1]))); } });
  /* 11. titles-hidden rounds: upcoming songs sealed in storage and backups (finding 6) */
  await sec("seal: titles", async () => {
    const Rh = await X.buildRound(sets.slice(0, 2), Object.assign({}, deps2, { cond: "identity-hidden", credits: async x => [nm(x.dz - 1e6)[1], "Guest " + x.dz] }));
    const k0 = Rh.order[0], k1 = Rh.order[1], open = clone(Rh.items);
    let S1 = X.stored(Rh); X.rate(S1, k0, { fit: 1, rec: "no" });
    const S2 = X.stored(S1), txt = JSON.stringify(S2), shown = S2.items[k0], rest = Object.values(S2.items).filter(it => it.key !== k0);
    ok("mid-round: no unrevealed song's title, artist, cover, link, Deezer number or credits in plain", rest.every(it => !["t", "a", "cov", "link", "dz", "credits", "dur", "exp"].some(f => f in it) && typeof it.hid === "string") && rest.every(it => !txt.includes('"' + open[it.key].t + '"') && !txt.includes(String(open[it.key].dz)) && !txt.includes("Guest " + open[it.key].dz)), rest[0]);
    ok("…the song whose title has shown is in plain, as on the screen", shown.t === open[k0].t && shown.dz === open[k0].dz && !shown.hid);
    ok("…and the rating screen can read the Deezer number of the song on screen in memory", X.identity(S2, k1).dz === open[k1].dz && !("dz" in S2.items[k1]));
    ok("a titles-shown round keeps its titles in plain (shown from the start)", Object.values(X.stored(await X.buildRound(sets.slice(0, 1), deps2)).items).every(it => typeof it.t === "string" && !it.hid));
    for (const k of S2.order) if (!X.rated(S2, k)) { X.rate(S2, k, { fit: 1, rec: "no" }); X.rate(S2, k, { fam: "new" }); } X.finish(S2);
    ok("finishing opens every song again, exactly", Object.values(S2.items).every(it => !it.hid && !it.sealed && it.t === open[it.key].t && JSON.stringify(it.credits) === JSON.stringify(open[it.key].credits) && Array.isArray(it.from))); });
  /* 12. titles-hidden answers (findings 2 and 3) */
  await sec("hidden answers", async () => {
    const Rb = await X.buildRound(sets.slice(0, 2), Object.assign({}, deps2, { cond: "identity-hidden" })); const [k0, k1, k2, k3] = Rb.order;
    /* a correction before the title shows: the last answer before the reveal is the blind one (what the screen showed) */
    X.rate(Rb, k0, { fit: 2 }); X.rate(Rb, k0, { fit: -2 }); X.rate(Rb, k0, { rec: "no" });
    const x0 = Rb.ratings[k0]; ok("a fit answer corrected before the reveal: the last one before the reveal is the blind answer", x0.fit0 === -2 && x0.revealAt && !(x0.changes || []).length && x0.fitAfter == null && x0.log.filter(l => l[0] === "fit").length === 2, x0);
    /* can't judge: a first answer of its own, that reveals the song and needs the answer given after */
    let e1 = null; try { X.rate(Rb, k1, { cant: true, fit: 1 }); } catch (e) { e1 = e; } ok("'can't judge' is an answer of its own, not a fit answer", e1 && e1.code === "ANSWER");
    X.rate(Rb, k1, { fit: 1 }); X.rate(Rb, k1, { cant: true }); ok("'can't judge' after a fit answer replaces it (no blind answer)", Rb.ratings[k1].cant === true && Rb.ratings[k1].fit0 == null && !X.revealed(Rb, k1));
    X.rate(Rb, k1, { rec: "no" }); ok("…with recognition answered, the title shows", X.revealed(Rb, k1));
    let e2 = null; try { X.rate(Rb, k1, { cant: true }); } catch (e) { e2 = e; } ok("'can't judge' can't be given once the title shows", e2 && e2.code === "REVEALED");
    X.rate(Rb, k1, { fam: "new" }); ok("a 'can't judge' song isn't done until it's judged with the title showing", !X.rated(Rb, k1));
    X.rate(Rb, k1, { fit: 2 }); ok("…then it is, recorded as judged after the reveal", X.rated(Rb, k1) && Rb.ratings[k1].fitAfter === 2 && Rb.ratings[k1].fit0 == null && Rb.ratings[k1].changes[0].afterReveal === true);
    let e3 = null; const Rv = await X.buildRound(sets.slice(0, 1), deps2); try { X.rate(Rv, Rv.order[0], { cant: true }); } catch (e) { e3 = e; } ok("'can't judge' is offered only with titles hidden", e3 && e3.code === "ANSWER");
    /* no sample */
    X.measure(Rb, k2, { noSample: "address" }); X.measure(Rb, k2, { noSample: "playback" });
    ok("a sample that couldn't be played is recorded per song, with when and why", Rb.ratings[k2].noSample.length === 2 && Rb.ratings[k2].noSample[0].why === "address" && Rb.ratings[k2].noSample[1].why === "playback" && Rb.ratings[k2].noSample[0].before === true);
    /* the rest: E's songs fit blind, A's don't; nobody answers again after the reveal */
    for (const k of Rb.order) if (!X.rated(Rb, k)) { const it = Rb.items[k]; if (!X.revealed(Rb, k)) X.rate(Rb, k, { fit: it.from.includes("E") ? 2 : -2, rec: "no" }); X.rate(Rb, k, { fam: "new" }); }
    const Rn = clone(Rb); X.finish(Rn); const m0 = X.analyze(Rn), a0 = X.analyze(Rn, { answer: "after" });
    ok("the first-answer result leaves out 'can't judge' songs, and reports their share", m0.cantJudge.n === 1 && m0.cantJudge.of > 1 && Object.values(m0.pooled).reduce((u, x) => u + (x ? x.n : 0), 0) >= 1 && Rn.items[k1].from.every(f => m0.cantJudge[f] > 0), m0.cantJudge);
    ok("the after-the-reveal result uses only answers given after the reveal (here one song's), not the blind answers of the rest", a0.afterReveal.n === 1 && a0.afterReveal.judgedAfter === 1 && a0.afterReveal.reanswered === 0 && Object.values(a0.pooled).every(x => !x || x.n === 1) && a0.EA.sets <= 1, [a0.afterReveal, a0.pooled, a0.EA.sets]);
    ok("…so with (almost) no answers after the reveal it isn't the main result over again", a0.EA.sets !== m0.EA.sets || a0.EA.diff !== m0.EA.diff, [a0.EA, m0.EA]);
    /* answers given after the reveal, where they exist, are all the after-reveal result holds */
    const Ra = clone(Rb); const A = Ra.order.filter(k => Ra.items[k].from.includes("A") && !Ra.items[k].from.includes("E") && Ra.ratings[k].fit0 != null).slice(0, 4); A.forEach(k => X.rate(Ra, k, { fit: 2 })); X.finish(Ra);
    const a1 = X.analyze(Ra, { answer: "after" }), m1 = X.analyze(Ra);
    ok("re-answers after the reveal are counted apart and analysed on their own; the first answers don't move", a1.afterReveal.reanswered === 4 && a1.afterReveal.changed === 4 && a1.pooled.A.n === 4 && a1.pooled.A.p === 1 && m1.pooled.A.p === m0.pooled.A.p, [a1.afterReveal, a1.pooled.A, m1.pooled.A, m0.pooled.A]);
    const ex = X.exportOf(Ra); ok("the export says how many songs the after-reveal result holds, and its kinds", ex.summary.after.n === 5 && ex.summary.after.judgedAfter === 1 && ex.summary.after.reanswered === 4 && ex.summary.cantJudge.n === 1, ex.summary.after); });
  /* 13. ending a round early (finding 7) */
  await sec("ending early", async () => {
    const Re = await X.buildRound(sets, deps2); const setsOf = Re.setOrder;
    let e0 = null; const R1x = clone(R1); try { X.endEarly(R1x, "x"); } catch (e) { e0 = e; } ok("v1 rounds can't be ended early (completed as registered)", e0 && e0.code === "V1");
    /* the first three sets in the order they're rated, all of them; one song of the fourth */
    const keysOf = si => Re.order.filter(k => Re.items[k].set === si); for (const si of setsOf.slice(0, 3)) for (const k of keysOf(si)) X.rate(Re, k, { fit: Re.items[k].from.includes("E") ? 2 : -1, fam: "new" });
    X.rate(Re, keysOf(setsOf[3])[0], { fit: 2, fam: "new" }); const S = X.stored(Re); X.endEarly(S, "Ran out of time this week");
    ok("ending early records the reason, time and how far it got, and unseals", S.status === "done" && S.ended.reason === "Ran out of time this week" && S.ended.sets === 3 && S.ended.ofSets === 6 && S.ended.rated === 3 * 0 + Re.order.filter(k => X.rated(S, k)).length && !S.sealed && Object.values(S.items).every(it => Array.isArray(it.from)), S.ended);
    const a = X.analyze(S); ok("…the analysis uses only the sets rated completely, labelled truncated, and says which were left out", a.truncated && a.truncated.sets === 3 && a.truncated.of === 6 && a.EA.sets === 3 && a.EA.leftOut.notRated.length === 3 && !a.EA.leftOut.notRated.includes(setsOf[0]) && a.EA.leftOut.notRated.includes(setsOf[3]) && a.EA.ds.every(d => d > 0), [a.truncated, a.EA.sets, a.EA.leftOut]);
    const Sx = clone(S); delete Sx.ratings[keysOf(setsOf[3])[0]]; const ax = X.analyze(Sx);
    ok("…the song rated in the unfinished set isn't counted anywhere", JSON.stringify([a.pooled, a.unsure, a.likeFit, a.perSet]) === JSON.stringify([ax.pooled, ax.unsure, ax.likeFit, ax.perSet]) && a.perSet[setsOf[3]].cut === true, [a.pooled, ax.pooled]);
    let e1 = null; try { X.rate(S, Re.order[Re.order.length - 1], { fit: 1 }); } catch (e) { e1 = e; } ok("an ended round's ratings can't change", e1 && e1.code === "DONE");
    ok("the export carries the truncation", X.exportOf(S).summary.truncated.sets === 3);
    /* the operational checks, on blinded answers */
    const Rc = await X.buildRound(sets.slice(0, 1), deps2); Rc.order.forEach((k, i) => X.rate(Rc, k, { fit: i % 2 ? 0 : 1, fam: "new" })); const c = X.checks(X.stored(Rc));
    ok("the operational checks after a sitting use no source: unsure + can't judge share, flagged above 25%", c.answered === Rc.order.length && c.unsureCant > .25 && c.flags.includes("unsure"), c); });
  /* 14. stopping, editing and resuming a build (finding 8) */
  await sec("stop and resume", async () => {
    const cps = []; let e = null; try { await X.buildRound(sets, Object.assign({}, deps2, { checkpoint: async s => { cps.push(clone(s)); }, stop: () => cps.length >= 3 })); } catch (x) { e = x; }
    const Rc = X.closeBuild(cps[2]); const full = await X.buildRound(sets, deps2);
    ok("'stop after this set' leaves a round that can be rated with the sets finished", e && e.code === "STOPPED" && X.isRound(Rc) && Rc.status === "rating" && Rc.sets.length === 3 && Rc.order.length === Object.keys(Rc.items).length && Rc.sittings.flat().length === 3 && Rc.build.stopped.done === 3 && Rc.build.stopped.of === 6, Rc.build.stopped);
    ok("…its sets are those an uninterrupted build makes", JSON.stringify(Rc.sets.map(s => [s.name, s.n, s.log])) === JSON.stringify(full.sets.slice(0, 3).map(s => [s.name, s.n, s.log])));
    for (const k of Rc.order) X.rate(Rc, k, { fit: 1, fam: "new" }); X.finish(Rc); ok("…and it can be rated to the end and analysed", Rc.status === "done" && X.analyze(Rc).EA.sets >= 0 && X.analyze(Rc, { fam: "all" }).EA.sets === 3);
    /* editing a set not built yet keeps the checkpoint */
    const edited = clone(sets); edited[4].intent = "a new intent"; edited[5].seeds = sets[2].seeds; edited.push(clone(sets[1])); edited[6].name = "Set extra";
    ok("editing, adding or removing sets not built yet keeps the stopped build resumable", X.canResume(cps[2], edited) && X.canResume(cps[2], sets.slice(0, 4)));
    const res = await X.buildRound(edited, Object.assign({}, deps2, { resume: cps[2] }));
    ok("…and resuming keeps the finished sets and builds the edited ones", res.sets.length === 7 && JSON.stringify(res.sets.slice(0, 3).map(s => [s.name, s.n, s.log])) === JSON.stringify(full.sets.slice(0, 3).map(s => [s.name, s.n, s.log])) && res.sets[4].intent === "a new intent" && res.sheet === X.sheetKey(edited));
    const touched = clone(sets); touched[1].intent = "changed after it was built"; let et = null; try { await X.buildRound(touched, Object.assign({}, deps2, { resume: cps[2] })); } catch (x) { et = x; }
    ok("editing a set already built can't be resumed", !X.canResume(cps[2], touched) && et && et.code === "RESUME");
    /* resuming with another condition is refused, not silently ignored */
    let ec = null; try { await X.buildRound(sets, Object.assign({}, deps2, { resume: cps[2], cond: "identity-hidden" })); } catch (x) { ec = x; }
    let es = null; try { await X.buildRound(sets, Object.assign({}, deps2, { resume: cps[2], sound: true })); } catch (x) { es = x; }
    const same = await X.buildRound(sets, Object.assign({}, deps2, { resume: cps[2], cond: "identity-visible" })), unsaid = await X.buildRound(sets, Object.assign({}, deps2, { resume: cps[2], cond: undefined }));
    ok("resuming with a different condition or sound setting is refused; the same or none given resumes", ec && ec.code === "RESUME_COND" && es && es.code === "RESUME_COND" && same.cond === "identity-visible" && unsaid.cond === "identity-visible"); });
  /* 15. the results' tests are worked out once, when the round is complete (finding 10) */
  await sec("stored tests", async () => {
    const Rm = await X.buildRound(manySets(24), deps2); Rm.order.forEach(k => { const it = Rm.items[k], h = (it.id * 2654435761 >>> 0) % 97; X.rate(Rm, k, { fit: [2, 1, 0, -1, -2][h % 5], fam: ["new", "artist", "song"][(h >> 3) % 3] }); });
    const t0 = Date.now(); X.finish(Rm); const tFinish = Date.now() - t0; const keys = Object.keys(Rm.tests.map);
    ok("finishing stores the sign-flip tests of every result shown (seeded)", keys.length >= 4 && keys.every(k => /^\d+:[0-9a-f]{16}$/.test(k)) && Object.values(Rm.tests.map).some(t => t.method === "monte carlo"), keys.length);
    const t1 = Date.now(); const rp = X.report(Rm); X.exportOf(Rm); const tRead = Date.now() - t1;
    const fresh = clone(Rm); delete fresh.tests; const rp2 = X.report(fresh);
    ok("the results screen and the export read them back: same numbers as working them out again, much faster", JSON.stringify(rp) === JSON.stringify(rp2) && tRead * 3 < tFinish, { tFinish, tRead });
    const fake = clone(Rm); for (const t of Object.values(fake.tests.map)) t.p = .123; ok("…and really read them (a stored value is what's shown)", X.analyze(fake, { fam: "all" }).EA.p === .123); });

  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
})().catch(e => { console.log("FAIL crashed", e && e.stack); process.exitCode = 1; });
