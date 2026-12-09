// Run trace, ruled-out styles and suggested songs' reasons (no network). Each case failed before this change.
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); globalThis.Catalog = require(APP + "/catalog.js"); globalThis.Themes = require(APP + "/themes.js");
const E = require(APP + "/engines.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
(async () => {
  /* a ruled-out style is applied even when nothing else in the direction describes a style ("algo para bailar, sin reggaetón") */
  E.ART.set(990001, { v: [["reggaeton", 1], ["latin", .8], ["urbano latino", .7]], at: Date.now() });
  E.ART.set(990002, { v: [["latin trap", 1], ["trap", .9], ["hip hop", .6]], at: Date.now() });
  const only = { want: [], broad: [], notS: ["reggaeton"], taste: [], ref: .3, strict: false, info: false };
  const sfR = E.styleFit(990001, only), sfT = E.styleFit(990002, only);
  ok("only \"no reggaetón\": a reggaetón artist is ruled out (it passed: the check was skipped)", sfR.no === true, sfR);
  ok("…a trap artist is checked and clear", !sfT.no && sfT.clear === true, sfT);
  ok("…an artist nothing tags stays unchecked", E.styleFit(990003, only).known === false && !E.styleFit(990003, only).clear);
  /* review: an artist's tags can arrive after the song was picked; the checks drop it then, in every mode, and never count it as checked */
  const loose = { want: [], broad: [], notS: ["reggaeton"], taste: [["latin", 1]], ref: .3, strict: false, info: true };
  const tR = { id: "dz:1", aid: [990001] }, tT = { id: "dz:2", aid: [990002] }, tU = { id: "dz:3", aid: [990003] };
  ok("at the checks, a reggaetón lead artist is out without named styles too", E.styleOkAt && E.styleOkAt(tR, loose) === false && E.styleOkAt(tT, loose) === true);
  ok("…and with only \"no reggaetón\"", E.styleOkAt && E.styleOkAt(tR, only) === false && E.styleOkAt(tU, only) === true);
  const ev = t => E.styleEvidence(t, only, new Map());
  ok("evidence: the artist is that style → its prior says present, and the song is out", ev(tR).prior === "present" && E.exclusionOut(ev(tR)), ev(tR));
  ok("evidence: the artist only → a prior, not a check of the song; nothing known → not checked", ev(tT).state === "indeterminate" && ev(tT).source === "artist-prior" && ev(tU).state === "not-checked", [ev(tT), ev(tU)]);
  const none = { want: [], broad: [], notS: [], taste: [], ref: .3, strict: false, info: false };
  ok("no style anywhere: nothing is checked, as before", E.styleFit(990001, none).known === false && !E.styleFit(990001, none).clear);

  /* the trace: one per playlist, the last run's only; IDs and counts, nothing else */
  ok("the engine keeps a trace of its last run", typeof E.runTrace === "function" && typeof E.traceOf === "function");
  if (E.runTrace) {
    const a = E.runTrace("pl-1"); a.add("checked", 5); a.add("drop:years", 2); a.add("passed", 3); a.added([{ id: "dz:1", src: "artist", ss: .9, s: 2 }]); a.done(1, 10);
    const T = E.traceOf("pl-1");
    ok("counts and the added songs are kept", T.counts.checked === 5 && T.counts.passed === 3 && T.added.length === 1 && T.found === 1 && T.target === 10, T);
    ok("checked = dropped + passed", T.counts.checked === T.counts["drop:years"] + T.counts.passed);
    ok("timings are kept", typeof T.ms === "number" && typeof T.firstAddedMs === "number", T);
    const b = E.runTrace("pl-1"); b.add("checked", 1);
    ok("a new run replaces the last one", E.traceOf("pl-1").counts.checked === 1 && !E.traceOf("pl-1").added.length);
    ok("other playlists keep theirs", E.traceOf("pl-2") === null);
    const c = E.runTrace("pl-3"); c.note("sources", { radio: 3 }); c.note("sources", { radio: 4 });
    ok("a run made of parts keeps each part's sources", Array.isArray(E.traceOf("pl-3").sources) && E.traceOf("pl-3").sources.length === 2, E.traceOf("pl-3").sources);
    const d = E.runTrace("pl-4", "fill search"); d.note("sources", { radio: 1 });
    ok("one part: still a list; a fill's search says so", Array.isArray(E.traceOf("pl-4").sources) && E.traceOf("pl-4").kind === "fill search" && E.traceOf("pl-3").kind === "run", E.traceOf("pl-4"));
    ok("a playlist's trace can be dropped (deleted playlist, AI run)", E.dropTrace && (E.dropTrace("pl-4"), E.traceOf("pl-4") === null));
  }
  /* audit 2.9: a suggested song's reason counts its sources for one starting song, not across all of them */
  if (typeof E.simWhy !== "function") ok("the reason for a suggested song can be checked", false, "no simWhy");
  else {
    const g = (...xs) => ({ by: new Map(xs.map(([from, srcs]) => [from, { from: { id: from, t: from }, srcs: new Set(srcs) }])) });
    const two = E.simWhy(g(["Song 1", ["table"]], ["Song 2", ["lb"]]));
    ok("two starting songs, one source each: no \"found by 2 sources\" for either", !/found by 2/.test(two) && /Song 1/.test(two) && /Song 2/.test(two), two);
    ok("one starting song, two sources: found by 2 sources", /“Song 1” also play it \(found by 2 sources\)/.test(E.simWhy(g(["Song 1", ["table", "lb"]]))), E.simWhy(g(["Song 1", ["table", "lb"]])));
    ok("one source: worded as before", E.simWhy(g(["Song 1", ["table"]])) === "Listeners who love “Song 1” also love it" && E.simWhy(g(["Song 1", ["lfm"]])) === "Last.fm listeners of “Song 1” also play it");
  }
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
})().catch(e => { console.log("FAIL crashed", e && e.stack); process.exitCode = 1; });
