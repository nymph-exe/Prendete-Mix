// "No reggaetón" decided by the song's own sound (Dec 2026): for a ruled-out style that has passed its own
// test, a song's preview decides when it can be heard; the artist's reading decides only when it can't. Offline: artist readings are
// set by hand and the audio model is a stand-in.
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); globalThis.Catalog = require(APP + "/catalog.js"); globalThis.Themes = require(APP + "/themes.js");
const E = require(APP + "/engines.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
(async () => {
  const has = ["earDecides", "earVerdict", "earListen"].filter(k => typeof E[k] !== "function");
  ok("the steps exist (earDecides, earVerdict, earListen)", !has.length, has);
  if (has.length) { console.log(`\n${pass} passed, ${fail} failed`); process.exitCode = 1; return; }
  const S = notS => ({ want: [], broad: [], notS, taste: [], ref: .3, strict: false, info: false });

  /* which ruled-out styles the sound may decide: only those that passed a test of their own */
  ok("“no reggaetón”: the sound decides", E.earDecides(S(["reggaeton"])) === true);
  ok("…spelled with the accent too", E.earDecides(S(["reggaetón"])) === true);
  ok("“no trap”: not tested, so the artist's reading still decides", E.earDecides(S(["trap"])) === false);
  /* changed 12 Dec (audit GEN-03): each ruled-out style is its own clause, so an untested one no longer switches the tested one off */
  ok("“no reggaetón, no trap”: the sound still decides reggaetón; trap keeps the artist's reading", E.earDecides(S(["reggaeton", "trap"])) === true && JSON.stringify(E.earClauses(S(["reggaeton", "trap"]))) === '["reggaeton"]');
  ok("nothing ruled out: nothing to decide", E.earDecides(S([])) === false);

  /* the verdict: the ruled-out style is the song's top style, at a score of at least 0.25 */
  const REG = [{ genre: "Latin", style: "Reggaeton", p: .82 }, { genre: "Hip Hop", style: "Trap", p: .1 }], TRP = [{ genre: "Hip Hop", style: "Trap", p: .7 }, { genre: "Latin", style: "Reggaeton", p: .12 }];
  ok("sounds like reggaetón: present", E.earVerdict(REG, S(["reggaeton"])) === "present");
  ok("sounds like trap: clear", E.earVerdict(TRP, S(["reggaeton"])) === "clear");
  ok("no reading: null (the artist decides)", E.earVerdict(null, S(["reggaeton"])) === null);
  /* the rule, revised after a fresh test: the style must be the song's top style, at a score of at least 0.25. For styles the
     model has no class for (bachata, afrobeats), reggaetón is often the nearest class at a low score; that no longer counts */
  ok("a bachata song whose nearest class is reggaetón at a low score: clear (it used to be flagged)",
    E.earVerdict([{ genre: "Latin", style: "Vallenato", p: .297 }, { genre: "Latin", style: "Bolero", p: .235 }, { genre: "Latin", style: "Reggaeton", p: .118 }], S(["reggaeton"])) === "clear");
  ok("reggaetón on top but weak (0.15): clear", E.earVerdict([{ genre: "Latin", style: "Reggaeton", p: .15 }, { genre: "Latin", style: "Merengue", p: .14 }], S(["reggaeton"])) === "clear");
  ok("reggaetón on top at 0.25 or more: present", E.earVerdict([{ genre: "Latin", style: "Reggaeton", p: .3 }, { genre: "Hip Hop", style: "Trap", p: .29 }], S(["reggaeton"])) === "present");
  ok("“no country”: a song whose top style sits under the umbrella genre “Folk, World, & Country” isn't flagged for it",
    E.earVerdict([{ genre: "Folk, World, & Country", style: "Flamenco", p: .6 }], S(["country"])) === "clear");
  ok("trap on top, reggaetón close behind: clear", E.earVerdict([{ genre: "Hip Hop", style: "Trap", p: .56 }, { genre: "Latin", style: "Reggaeton", p: .5 }], S(["reggaeton"])) === "clear");

  /* evidence and decision: the sound outranks the artist's reading, both ways */
  E.ART.set(993001, { v: [["reggaeton", 1]], at: Date.now() }); E.ART.set(993002, { v: [["latin trap", 1]], at: Date.now() });
  const ev = (aid, rec) => E.styleEvidence({ id: "dz:" + aid, aid: [aid] }, S(["reggaeton"]), new Map(rec ? [["dz:" + aid, rec]] : []));
  const a = ev(993001, { present: false, audio: true });
  ok("artist read as reggaetón, the song doesn't sound like it: absent, from the recording's sound; kept", a.state === "absent" && a.source === "recording-audio" && a.prior === "present" && !E.exclusionOut(a), a);
  const b = ev(993002, { present: true, audio: true });
  ok("artist read as Latin trap, the song sounds like reggaetón: conflict from the sound; out", b.state === "conflict" && b.source === "recording-audio" && E.exclusionOut(b), b);
  const d = ev(993001, { present: false, audio: true, via: "artist" });
  ok("no preview anywhere, the artist's other songs don't sound like it: absent, from the artist's sound (not the recording); kept", d.state === "absent" && d.source === "artist-audio" && !E.exclusionOut(d), d);
  const c = ev(993001);
  ok("not heard: the artist's reading still decides (out)", c.state === "indeterminate" && E.exclusionOut(c), c);

  /* listening: budget, no preview, failures, stop; one verdict per song, in order */
  let calls = 0; const snd = { ready: async () => true, fromUrl: async u => { calls++; if (u === "bad") throw new Error("decode"); return u === "regg" ? REG : TRP; } };
  const TR = E.runTrace(null, "test"), budget = { n: 3 };
  const v = await E.earListen([{ prev: "regg" }, { prev: null }, { prev: "trap" }, { prev: "bad" }, { prev: "trap" }], S(["reggaeton"]), TR, snd, budget);
  ok("verdicts in order: present, not heard (no preview), clear, not heard (failed), not heard (over budget)", JSON.stringify(v) === JSON.stringify(["present", null, "clear", null, null]), v);
  const cn = TR.get().counts;
  ok("the trace counts what was heard and what wasn't", cn["ear: heard"] === 2 && cn["ear: no preview"] === 1 && cn["ear: failed"] === 1 && cn["ear: over budget"] === 1 && typeof cn["ear ms"] === "number", cn);
  ok("the budget is shared across calls (3 listens, then none)", budget.n === 0 && calls === 3, [budget.n, calls]);
  const v2 = await E.earListen([{ prev: "regg" }], S(["reggaeton"]), E.runTrace(null, "test"), snd, { n: 5, stop: () => true });
  ok("a stopped run listens to nothing more", JSON.stringify(v2) === "[null]" && calls === 3, [v2, calls]);
  const v3 = await E.earListen([{ prev: "regg" }], S(["reggaeton"]), E.runTrace(null, "test"), null, { n: 5 });
  ok("no audio model: nothing heard, the artist decides", JSON.stringify(v3) === "[null]", v3);
  /* songs that would get in unheard are heard first; songs by artists read as the style only with what's left, up to their own cap */
  calls = 0; const heardOrder = []; const snd2 = { fromUrl: async u => { calls++; heardOrder.push(u); return u.startsWith("r") ? REG : TRP; } };
  const TR2 = E.runTrace(null, "test");
  const v4 = await E.earListen([{ prev: "r1", rescue: true }, { prev: "t1" }, { prev: "r2", rescue: true }, { prev: "t2" }], S(["reggaeton"]), TR2, snd2, { n: 3, rescue: 1 });
  ok("ordinary songs first, then one rescue (its cap), verdicts still in the songs' order", heardOrder.join() === "t1,t2,r1" && JSON.stringify(v4) === JSON.stringify(["present", "clear", null, "clear"]), [heardOrder, v4]);
  ok("…and the rescue left unheard is counted", TR2.get().counts["ear: rescue over budget"] === 1, TR2.get().counts);
  /* review, 9 Dec: a model that can't load is tried once, not once per song */
  { let tries = 0, fetched = 0; const dead = { ready: async () => { tries++; throw new Error("wasm blocked"); }, fromUrl: async () => { fetched++; return TRP; } };
    const B = { n: 10, rescue: 3 }, T5 = E.runTrace(null, "test");
    await E.earListen([{ id: "x1", prev: "a" }, { id: "x2", prev: "b" }], S(["reggaeton"]), T5, dead, B);
    await E.earListen([{ id: "x3", prev: "c" }], S(["reggaeton"]), T5, dead, B);
    ok("no model: no preview is fetched, and the second batch doesn't try to load it again", fetched === 0 && tries === 1 && T5.get().counts["ear: no model"] >= 1, [fetched, tries, T5.get().counts]); }

  /* review, 9 Dec: a verdict is kept for the rest of the session, so another part of the run, or a later run, doesn't need to hear
     the song again (and can't let a song already heard as reggaetón in unheard) */
  { let n = 0; const s1 = { fromUrl: async u => { n++; return u === "regg" ? REG : TRP; } };
    await E.earListen([{ id: "dz:777001", prev: "regg" }, { id: "dz:777002", prev: "trap" }], S(["reggaeton"]), E.runTrace(null, "test"), s1, { n: 5 });
    const T6 = E.runTrace(null, "test"), B6 = { n: 0 };
    const v6 = await E.earListen([{ id: "dz:777001", prev: null }, { id: "dz:777002", prev: "trap" }], S(["reggaeton"]), T6, s1, B6);
    ok("a song heard before keeps its verdict: no preview needed, no budget spent, no second listen", JSON.stringify(v6) === '["present","clear"]' && n === 2 && T6.get().counts["ear: known"] === 2, [v6, n, T6.get().counts]);
    ok("a verdict is kept per ruled-out style", JSON.stringify(await E.earListen([{ id: "dz:777001", prev: null }], S(["trap"]), E.runTrace(null, "test"), s1, { n: 0 })) === "[null]"); }
  /* more ways to hear a song with no Deezer preview: Apple's preview of the same song, then the artist's other songs */
  { const heardU = []; const s3 = { fromUrl: async u => { heardU.push(u); return /^r/.test(u) ? REG : TRP; } };
    const more = { apple: async (t, a) => (t === "On Apple" ? "r-apple" : null), tops: async aid => (aid === 501 ? [{ id: "x", prev: "r-a1" }, { id: "y", prev: "r-a2" }, { id: "z", prev: "t-a3" }] : aid === 502 ? [{ id: "x", prev: "t-b1" }, { id: "y", prev: "r-b2" }] : [{ id: "x", prev: "r-c1" }]) };
    const T7 = E.runTrace(null, "test"), B7 = { n: 20 };
    const v7 = await E.earListen([{ id: "s1", t: "On Apple", a: "A", aid: 500 }, { id: "s2", t: "Nowhere", a: "B", aid: 501 }, { id: "s3", t: "Nowhere", a: "C", aid: 502 }, { id: "s4", t: "Nowhere", a: "D", aid: 503 }],
      S(["reggaeton"]), T7, s3, B7, more);
    ok("no Deezer preview: Apple's preview is heard", v7[0] === "present" && heardU.includes("r-apple"), [v7, heardU]);
    ok("no preview anywhere: most of the artist's other songs sound like reggaetón → present", v7[1] === "present", v7);
    ok("…half or fewer → clear", v7[2] === "clear", v7);
    ok("…fewer than two of the artist's songs heard → not heard (the artist reading decides)", v7[3] === null, v7);
    ok("where each verdict came from is kept", JSON.stringify(v7.via) === JSON.stringify(["apple", "artist", "artist", null]), v7.via);
    ok("every listen spends the budget (1 Apple + 3 + 2 + 1)", B7.n === 20 - 7, B7.n);
    const n0 = heardU.length; await E.earListen([{ id: "s5", t: "Nowhere", a: "B", aid: 501 }], S(["reggaeton"]), E.runTrace(null, "test"), s3, B7, more);
    ok("an artist's sound is heard once per session", heardU.length === n0, heardU.length - n0); }
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
})().catch(e => { console.log("FAIL crashed", e && e.stack); process.exitCode = 1; });
