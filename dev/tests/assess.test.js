// The blind assessment: both methods get the same inputs and rules, a round is frozen and reproducible from its seed, ratings never
// leak into the round, and the analysis follows the protocol (no network; the song table, embedding and Deezer are stand-ins).
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); require(APP + "/catalog.js"); const X = require(APP + "/assess.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;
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
  /* the shared rules */
  const names = i => ["Song " + i, "Artist " + (i % 4)], found = new Set([0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11]);
  const fp = await X.firstPlayable([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 3, { exclIds: new Set([1]), exclArtists: new Set(["artist 2"]), nameOf: async i => names(i), find: async (t, a) => (found.has(+t.split(" ")[1]) ? { t, a, dz: +t.split(" ")[1] } : null), examine: 50 });
  ok("rules: no starting song, no starting artist, one song per artist", fp.picks.map(p => p.id).join() === "0,3,5" || fp.picks.map(p => p.id).join() === "0,3,7", fp.picks.map(p => p.id));
  ok("…and the songs skipped are counted", fp.log.skipped >= 2, fp.log);
  /* a whole round, with stand-ins: 900 songs in 8 dimensions, 60 artists */
  const n = 900, d = 8, rows = new Int8Array(n * d); const rr = X.rng(99); for (let i = 0; i < n * d; i++) rows[i] = Math.round((rr() * 2 - 1) * 127);
  const E2 = X.fromRows({ songs: n, dims: d, order: "t", built: "test" }, rows);
  const nm = i => (i < n ? ["Track " + i, "Act " + (i % 60)] : null);
  const songOf = async (t, a) => { const id = +t.split(" ")[1]; if (!(id < n)) return null; const sim = []; for (let k = 1; k <= 40; k++) { const j = (id * 7 + k * 13) % n; sim.push({ id: j, score: 1 / k, t: nm(j)[0], a: nm(j)[1] }); } return { id, similar: sim }; };
  const find = async (t, a) => { const id = +t.split(" ")[1]; return id % 11 === 0 ? null : { t, a, dz: 1e6 + id, prev: "p" + id, isrc: "I" + id }; }; /* every 11th song isn't on Deezer */
  const features = async ts => t => ({ e: ((+String(t.t).split(" ")[1]) % 10) / 10, d: .5, v: .5 });
  const featSim = (f, g) => 1 - Math.abs(f.e - g.e);
  const sets = Array.from({ length: 6 }, (_, s) => ({ name: "Set " + s, intent: "intent " + s, seeds: [0, 1, 2, 3].map(k => ({ t: "Track " + (s * 100 + k * 3 + 1), a: "Act " + ((s * 100 + k * 3 + 1) % 60) })) }));
  const deps = { emb: E2, nameOf: async i => nm(i), songOf, find, features, featSim, seed: 4242 };
  const R1 = await X.buildRound(sets, deps), R2 = await X.buildRound(sets, deps);
  const items = Object.values(R1.items);
  ok("a round is the same when rebuilt from its seed (songs and order)", JSON.stringify(R1.order) === JSON.stringify(R2.order) && JSON.stringify(R1.items) === JSON.stringify(R2.items));
  const per = s => items.filter(it => it.set === s);
  ok("each set: 5 songs from each of A, B and E", R1.sets.every((x, s) => ["A", "B", "E"].every(m => per(s).filter(it => it.from.includes(m)).length === 5)), R1.sets.map(x => x.n));
  ok("each set: 2 random controls and 2 sound probes", R1.sets.every((x, s) => per(s).filter(it => it.from.includes("control")).length === 2 && per(s).filter(it => it.from.includes("probe")).length === 2), R1.sets.map(x => x.probeNote));
  const seedIds = s => new Set(R1.sets[s].seeds.map(x => x.id)), seedArt = s => new Set(R1.sets[s].seeds.map(x => Core.norm(x.a)));
  ok("no method gets a starting song or a starting artist", items.every(it => !seedIds(it.set).has(it.id) && !seedArt(it.set).has(Core.norm(it.a))));
  ok("one song per artist within each method's list", R1.sets.every((x, s) => ["A", "B", "E"].every(m => { const a = per(s).filter(it => it.from.includes(m)).map(it => it.a); return new Set(a).size === a.length; })));
  ok("songs not on Deezer were skipped by the same rule for every method", items.every(it => it.id % 11 !== 0) && R1.sets.every(x => ["A", "B", "E"].every(m => x.log[m].notFound >= 0)));
  ok("a song several methods found is shown once and counts for each", items.filter(it => it.from.length > 1).every(it => it.from.every(f => ["A", "B", "E"].includes(f))) && new Set(R1.order).size === R1.order.length);
  ok("the order covers every song once, set by set", R1.order.length === items.length && R1.setOrder.length === 6);
  ok("a round records its protocol, seed and data versions", R1.params.v === 1 && R1.seed === 4242 && R1.data.emb.order === "t");
  /* every song needs few of its starting songs in the table */
  let e3 = null; try { await X.buildRound([{ name: "Thin", intent: "x", seeds: [{ t: "Track 1", a: "Act 1" }, { t: "Nope", a: "None" }, { t: "Nope Again", a: "None" }] }], deps); } catch (e) { e3 = e; }
  ok("a set with fewer than 3 starting songs in the table is refused, and says which", e3 && e3.code === "FEW_SEEDS" && /1 of its/.test(e3.message), e3 && e3.message);
  /* ratings */
  const R = JSON.parse(JSON.stringify(R1)); const frozen = JSON.stringify(R.items);
  let e4 = null; try { X.finish(R); } catch (e) { e4 = e; } ok("a round can't be completed with songs left to rate", e4 && e4.code === "NOT_DONE");
  /* E's own songs fit, A's own songs don't, songs both found are unsure, the rest don't fit; every song new to the rater */
  for (const k of R.order) { const it = R.items[k], a = it.from.includes("A"), e = it.from.includes("E"); const fit = a && e ? 0 : e ? 2 : a ? -2 : -1; X.rate(R, k, { fit, fam: "new", like: 0 }); }
  ok("rating changes no song of the round", JSON.stringify(R.items) === frozen);
  const an = X.analyze(R);
  ok("analysis: E minus A is +1 in every set", an.EA.sets === 6 && an.EA.ds.every(d => d === 1), an.EA.ds);
  ok("analysis: B minus A is reported beside it", an.BA.sets >= 1 && an.BA.diff != null, an.BA);
  ok("analysis: the exact sign-flip test over 6 sets gives 2/64", near(an.p, 2 / 64), an.p);
  ok("analysis: A's own songs fit 0%, E's 100%", an.pooled.A.p === 0 && an.pooled.E.p === 1, an.pooled);
  { const Ru = JSON.parse(JSON.stringify(R1)); const k = Ru.order.find(k2 => Ru.items[k2].from.includes("A"));
    for (const kk of Ru.order) { const it = Ru.items[kk], a = it.from.includes("A"), e = it.from.includes("E"); X.rate(Ru, kk, { fit: kk === k ? 0 : a && e ? 0 : e ? 2 : a ? -2 : -1, fam: "new", like: 0 }); } const au = X.analyze(Ru);
    ok("analysis: an unsure rating is left out of the shares and counted apart", au.unsure.A > 0 && au.pooled.A.n === an.pooled.A.n - 1, [au.unsure, au.pooled.A]); }
  const an2 = X.analyze(R, { fam: "known" }); ok("analysis by familiarity: none known here, so no sets", an2.sets === 0 && an2.diff === null);
  X.finish(R); let e5 = null; try { X.rate(R, R.order[0], { fit: 2 }); } catch (e) { e5 = e; } ok("a completed round's ratings can't change", e5 && e5.code === "DONE" && R.status === "done");
  /* the first fit answer counts; a later change is kept beside it */
  { const Rf = JSON.parse(JSON.stringify(R1)); const k = Rf.order[0]; X.rate(Rf, k, { fit: -2 }); X.rate(Rf, k, { shown: true }); X.rate(Rf, k, { fit: 2, fam: "new", like: 0 });
    const x = Rf.ratings[k]; ok("a changed fit answer keeps the first one, marked blind, and lists the change", x.fit0 === -2 && x.blind === true && x.fit === 2 && x.changes.length === 1 && x.changes[0].fit === 2, x);
    const k2 = Rf.order[1]; X.rate(Rf, k2, { shown: true, shownBefore: true }); X.rate(Rf, k2, { fit: 1, fam: "new", like: 0 }); ok("an answer given after choosing to see the title is marked not blind", Rf.ratings[k2].blind === false, Rf.ratings[k2]);
    for (const kk of Rf.order) if (!X.rated(Rf, kk)) X.rate(Rf, kk, { fit: -1, fam: "new", like: 0 });
    const a = X.analyze(Rf, { fam: "all" }); ok("the analysis uses the first answers and counts changes and unblind answers", a.changed === 1 && a.notBlind === 1, { changed: a.changed, notBlind: a.notBlind });
    const it0 = Rf.items[k], m0 = it0.from[0]; const before = X.analyze(Rf, { fam: "all" }).pooled[m0];
    ok("the first answer, not the change, is what counts", before && before.p < 1, before); }
  /* who counts as "didn't know the song": knowing only the artist still counts */
  { const Rp = JSON.parse(JSON.stringify(R1)); Rp.order.forEach((k, i) => X.rate(Rp, k, { fit: 2, fam: ["new", "artist", "song"][i % 3], like: 0 }));
    const n = X.analyze(Rp).pooled.A.n + 0, na = X.analyze(Rp, { fam: "newartist" }).pooled.A.n, kn = X.analyze(Rp, { fam: "known" }).pooled.A.n, all = X.analyze(Rp, { fam: "all" }).pooled.A.n;
    ok("songs not known (artist known or not) + songs known = all; neither known is a subset", n + kn === all && na < n, { n, na, kn, all }); }
  /* one Deezer answer per song, shared by every list; failures counted apart and retried once */
  { let calls = 0; const tried = new Map(); const flaky = async (t, a) => { calls++; const id = +t.split(" ")[1]; tried.set(id, (tried.get(id) || 0) + 1); if (id % 7 === 0) throw new Error("network"); return find(t, a); };
    const Rr = await X.buildRound(sets.slice(0, 2), Object.assign({}, deps, { find: flaky, retryMs: 0 }));
    ok("a song is looked up once per round (plus one retry when it fails), whatever lists want it", [...tried.entries()].every(([id, c]) => c === (id % 7 === 0 ? 2 : 1)), [...tried.entries()].filter(([id, c]) => c > (id % 7 === 0 ? 2 : 1)));
    ok("lookups that failed are logged as failed, not as 'not on Deezer'", Rr.sets.some(x => x.log.A.failed + x.log.B.failed + x.log.E.failed > 0) && Object.values(Rr.items).every(it => it.id % 7 !== 0), Rr.sets.map(x => x.log)); }
  /* a set whose starting songs couldn't be checked says so, instead of "not in the table" */
  { let e6 = null; try { await X.buildRound([sets[0]], Object.assign({}, deps, { songOf: async () => { throw new Error("offline"); }, retryMs: 0 })); } catch (e) { e6 = e; }
    ok("starting songs that couldn't be checked give a 'couldn't reach the table' error", e6 && e6.code === "TABLE", e6 && e6.message); }
  /* backups: an unfinished round's sources are sealed, and come back intact */
  { const Rs = JSON.parse(JSON.stringify(R1)); const sealed = X.seal(Rs), txt = JSON.stringify(sealed);
    ok("a sealed round shows no sources", !/"from":/.test(txt) && !/"ranks":/.test(txt) && sealed.sealed === true, txt.slice(0, 200));
    const canon = v => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(y => [y, x[y]])) : x));
    ok("unsealing gives the round back exactly", canon(X.unseal(sealed)) === canon(Rs));
    const Rd = JSON.parse(JSON.stringify(R1)); Rd.status = "done"; ok("a finished round isn't sealed", X.seal(Rd) === Rd);
    ok("a well-formed round is recognised", X.isRound(R1));
    ok("malformed rounds are refused", !X.isRound({ id: "rbad1", items: {}, order: [] }) && !X.isRound(Object.assign({}, R1, { sets: [] })) && !X.isRound(Object.assign({}, R1, { order: ["nope"] }))); }
  /* liking and fit are kept apart */
  const R3 = JSON.parse(JSON.stringify(R1)); R3.order.forEach((k, i) => X.rate(R3, k, { fit: i % 2 ? 2 : -2, fam: "new", like: i % 2 ? -1 : 1 }));
  const an3 = X.analyze(R3); ok("songs that fit but aren't liked, and liked but don't fit, are counted", an3.likeFit.fitsDisliked > 0 && an3.likeFit.likedNotFit > 0, an3.likeFit);
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
})().catch(e => { console.log("FAIL crashed", e && e.stack); process.exitCode = 1; });
