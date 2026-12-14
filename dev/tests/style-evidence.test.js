// Evidence about a recording vs the decision made with it (audit of 9 Dec 2026, R2). No network: artist readings are set by hand.
// (evidence.test.js holds the older checks on what counts as evidence.)
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); globalThis.Catalog = require(APP + "/catalog.js"); globalThis.Themes = require(APP + "/themes.js");
const E = require(APP + "/engines.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
(async () => {
  E.ART.set(991001, { v: [["reggaeton", 1]], at: Date.now() }); E.ART.set(991002, { v: [["jazz", 1]], at: Date.now() });
  const only = { want: [], broad: [], notS: ["reggaeton"], taste: [], ref: .3, strict: false, info: false };
  const named = { want: ["latin trap"], broad: [], notS: ["reggaeton"], taste: [], ref: .3, strict: true, info: true };
  const none = { want: [], broad: [], notS: [], taste: [], ref: .3, strict: false, info: false };

  /* which checks the song's own tags run */
  ok("the song-tag check exists as its own rule", typeof E.recTagChecks === "function");
  if (E.recTagChecks) {
    ok("only \"no reggaetón\": the song's tags are checked for it (they weren't: R2)", E.recTagChecks(only, false).exclude === true);
    ok("…but not for fitting a style, since none was named", E.recTagChecks(only, false).fit === false);
    ok("named styles: both checks", E.recTagChecks(named, false).exclude && E.recTagChecks(named, false).fit);
    ok("nothing ruled out, nothing named: no tag check", !E.recTagChecks(none, false).exclude && !E.recTagChecks(none, false).fit);
  }

  /* evidence states, kept apart from the decision */
  const ev = (aid, present) => E.styleEvidence({ id: "dz:" + aid, aid: [aid] }, only, new Map(present ? [["dz:" + aid, { present: true }]] : []));
  ok("evidence comes as a state with its source", ev(991002) && typeof ev(991002) === "object" && "state" in ev(991002) && "source" in ev(991002), ev(991002));
  if (ev(991002) && typeof ev(991002) === "object") {
    ok("artist tagged jazz, the song's own tags carry reggaetón: a conflict from the recording, and the song is out (it was allowed: R2)",
      ev(991002, true).state === "conflict" && ev(991002, true).source === "recording-tags" && E.exclusionOut(ev(991002, true)), ev(991002, true));
    ok("artist tagged reggaetón, nothing about the song: the artist's prior speaks, and the song is out (today's policy)",
      ev(991001).state === "indeterminate" && ev(991001).prior === "present" && E.exclusionOut(ev(991001)), ev(991001));
    ok("artist tagged jazz, nothing about the song: indeterminate, not \"checked\"; allowed",
      ev(991002).state === "indeterminate" && ev(991002).source === "artist-prior" && !E.exclusionOut(ev(991002)), ev(991002));
    ok("nobody knows the artist: not checked; allowed", ev(991003).state === "not-checked" && !E.exclusionOut(ev(991003)), ev(991003));
    ok("silence in a song's tags is never \"absent\"", [ev(991001), ev(991002), ev(991003), ev(991002, true)].every(e => e.state !== "absent"));
    /* review, 9 Dec: a song whose own tags were read and don't mention the style isn't "no information": it was looked at */
    const silent = E.styleEvidence({ id: "dz:991003", aid: [991003] }, only, new Map([["dz:991003", { present: false, silent: true }]]));
    ok("unknown artist, the song's tags read and silent about the style: indeterminate from the recording, not \"not checked\"",
      silent && silent.state === "indeterminate" && silent.source === "recording-tags" && !E.exclusionOut(silent), silent);
    ok("no ruled-out style: no evidence to report", E.styleEvidence({ id: "dz:1", aid: [991001] }, none, new Map()) === null);
  }
  /* compendium GEN-09: "no salsa, no bachata" and a song whose own tags show bachata: the bachata clause has that evidence; the salsa
     clause doesn't (the tags were read and don't name salsa), so the song is out for bachata, and said to be */
  { const two = { want: [], broad: [], notS: ["salsa", "bachata"], taste: [], ref: .3, strict: false, info: false }, t = { id: "dz:9", aid: [991099] }; /* an artist nothing is known about */
    const ev = E.styleEvidence(t, two, new Map([["dz:9", { present: true, styles: ["bachata"] }]])), c = k => ev.clauses.find(x => x.style === k);
    ok("tags showing one ruled-out style credit that clause only", c("bachata").state === "present" && c("salsa").state !== "present" && ev.out && ev.clauses.find(x => x.state === "present").style === "bachata", ev);
    const old = E.styleEvidence(t, two, new Map([["dz:9", { present: true }]]));
    ok("a verdict that doesn't say which style still counts for each (as before)", old.clauses.every(x => x.state === "present") && old.out, old); }
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
})().catch(e => { console.log("FAIL crashed", e && e.stack); process.exitCode = 1; });
