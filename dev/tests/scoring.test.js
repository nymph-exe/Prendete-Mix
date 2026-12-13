// Representation defects in scoring (audit of 12 Dec 2026, §11): the same question encoded a little differently must not flip the answer.
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); globalThis.Catalog = require(APP + "/catalog.js"); globalThis.Themes = require(APP + "/themes.js");
globalThis.Reader = require(APP + "/reader.js"); const E = require(APP + "/engines.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
const fit = (bpms, b) => { const D = E.directionOf(bpms.map(x => ({ t: { f: { bpm: x } }, w: 1 }))); const r = E.dirFit({ f: { bpm: b } }, D); return r ? r.fit : null; };

// 1. tempo: adjacent BPMs stay adjacent (159 → 160 used to fall from 1 to 6e-20)
{ const xs = [158, 159, 160, 161, 162].map(b => fit([159, 159], b)); ok("two starting songs at 159 BPM: 158–162 all fit (≥ .95)", xs.every(x => x >= .95), xs); }
{ const xs = [79, 80, 81].map(b => fit([80, 80], b)); ok("…and at 80 BPM: 79–81 all fit", xs.every(x => x >= .95), xs); }
{ ok("half-time and double-time are still the same pulse (79.5 and 318 for 159)", fit([159, 159], 79.5) >= .95 && fit([159, 159], 318) >= .95, [fit([159, 159], 79.5), fit([159, 159], 318)]); }
{ ok("a genuinely different tempo still fits less (120 for 159)", fit([159, 159], 120) < .5, fit([159, 159], 120)); }
{ const D = E.directionOf([{ t: { f: { bpm: 158 } }, w: 1 }, { t: { f: { bpm: 82 } }, w: 1 }]), d = D.find(x => x.tr.k === "bpm");
  ok("starting songs at 158 and 82 BPM agree (they're 4% apart, not opposite ends)", d && d.agree > .8, d && { lo: d.lo, hi: d.hi, agree: d.agree }); }
{ const a = fit([100, 110], 105), b = fit([100, 110], 140); ok("an ordinary range still works (100–110: 105 fits, 140 doesn't)", a >= .99 && b < .5, [a, b]); }

// 2. an explicit energy target decides energy, not the mood's implied range ("sad songs with high energy")
{ const P = { tgt: { e: [.65, 1] }, moodT: [E.MOODS.Sad], prof: {} }, xs = [.65, .75, .9, 1].map(e => E.fitOf({ f: { e, v: .2 } }, P).fit);
  ok("sad + high energy: more energy inside the asked range never fits worse", xs.every((x, i) => i === 0 || x >= xs[i - 1] - 1e-9), xs);
  ok("…and a sad, very energetic song fits well (≥ .9)", xs[3] >= .9, xs); }
{ const P = { tgt: { e: [.65, 1] }, moodT: [E.MOODS.Sad], prof: {} }; const happy = E.fitOf({ f: { e: .9, v: .9 } }, P).fit, sad = E.fitOf({ f: { e: .9, v: .2 } }, P).fit;
  ok("…while the mood still decides its other traits (a happy song fits less)", happy < sad - .2, [happy, sad]); }
{ const P = { tgt: {}, moodT: [E.MOODS.Sad], prof: {} }; ok("with no energy target, Sad still prefers low energy", E.fitOf({ f: { e: .3, v: .2 } }, P).fit > E.fitOf({ f: { e: .95, v: .2 } }, P).fit, null); }

// 3. era: the first release decides, in eligibility as in eraVerdict (a 1995 song reissued in 2020 is in the 90s)
{ const R = E.rules({ direction: { form: { era: [1990, 1999] } } }, []), t = { id: "s1", t: "Song 1", a: "Artist 1", aid: [1], y: 2020, firstY: 1995 };
  ok("a 1995 song reissued in 2020 is eligible for 1990–1999", E.eligible(t, R, () => null) === null && E.eraVerdict(t, 1980, [1990, 1999], true) === "in", E.eligible(t, R, () => null));
  ok("…and a 2020 song first released in 2020 isn't", E.eligible(Object.assign({}, t, { firstY: 2020 }), R, () => null) === "era", null); }

// 4. language: a lookup that found nothing adds no evidence, so the verdict is the one before the lookup
{ E.ART.set(992222, { v: [["jazz", 1]], area: "Mexico", at: Date.now() }); const R = E.rules({ direction: { form: { langs: ["en"] } } }, []), t = { id: "s1", t: "Song 1", a: "Artist 1", aid: [992222] };
  const before = E.langVerdict(t, R), after = E.langVerdict(Object.assign({}, t, { lang: { src: "unknown" } }), R);
  /* 13 Dec 2026 (owner): language is a requirement admitted on evidence; the artist's other lyrics are checked first (language.test.js) */
  ok("English asked, Mexican artist: to be checked before looking; after looking with only that clue, not admitted", before === "check" && after === "no", [before, after]);
  ok("…while lyrics actually read in Spanish still rule it out", E.langVerdict(Object.assign({}, t, { lang: { src: "lyrics", main: "es", langs: ["es"] } }), R) === "no", null); }

/* register O07 §8.2: a trait's range from weighted values. A starting song with a negligible weight used to stretch the range to itself
   (the fit of a candidate far from the others jumped); now its effect goes to nothing with its weight. Equal weights keep [min, max]. */
{ const T = e => ({ f: { e } }), fitE = (A, x) => (E.dirFit(T(x), E.directionOf(A)) || {}).fit, two = [{ t: T(.82), w: 1 }, { t: T(.85), w: 1 }];
  const f0 = fitE(two, .32), f1 = fitE(two.concat([{ t: T(.10), w: .001 }]), .32);
  ok("a starting song at weight .001 barely moves the fit (.82 and .85, candidate .32)", Math.abs(f1 - f0) < .01, [f0, f1]);
  const lo = w => E.directionOf(two.concat([{ t: T(.10), w }])).find(d => d.tr.k === "e").lo, ws = [0, .001, .01, .05, .1, .2, 1].map(lo);
  ok("…and the range widens smoothly with its weight, reaching it once it holds 5% of the weight", ws.every((x, i) => !i || x <= ws[i - 1] + 1e-9) && Math.abs(ws[1] - .82) < .02 && Math.abs(ws[6] - .10) < 1e-9, ws);
  const D3 = E.directionOf([.2, .5, .9].map(x => ({ t: T(x), w: 1 }))).find(d => d.tr.k === "e");
  ok("three starting songs of equal weight keep the full range", D3.lo === .2 && D3.hi === .9, [D3.lo, D3.hi]);
  const Db = E.directionOf([{ t: { f: { bpm: 172 } }, w: 1 }, { t: { f: { bpm: 176 } }, w: 1 }, { t: { f: { bpm: 90 } }, w: .001 }]).find(d => d.tr.k === "bpm");
  ok("tempo too (along the circle): a negligible 90 bpm next to 172 and 176 barely stretches the range", Db.hi - Db.lo < .05, [Db.lo, Db.hi]); }

console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
