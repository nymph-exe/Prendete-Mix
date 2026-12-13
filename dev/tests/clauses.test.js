// Each ruled-out style decided on its own evidence (audit of 12 Dec 2026, GEN-03): adding an untested exclusion ("no salsa") used to
// switch off the tested sound check for "no reggaetón", so a reggaetón-sounding song by a jazz artist got in. Now the sound decides
// the clauses it was tested for and the artist reading decides the rest; a song out on any clause stays out. Offline.
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); globalThis.Catalog = require(APP + "/catalog.js"); globalThis.Themes = require(APP + "/themes.js");
const E = require(APP + "/engines.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
const S = notS => ({ want: [], broad: [], notS, taste: [], ref: .3, strict: false, info: false });
const has = ["earClauses", "earDecides", "earVerdict", "styleEvidence", "exclusionOut"].filter(k => typeof E[k] !== "function");
ok("the steps exist", !has.length, has);
if (!has.length) {
  ok("which clauses the sound decides: reggaetón in “no reggaetón, no salsa”", JSON.stringify(E.earClauses(S(["reggaeton", "salsa"]))) === '["reggaeton"]', E.earClauses(S(["reggaeton", "salsa"])));
  ok("the sound decides something whenever a tested clause is present", E.earDecides(S(["reggaeton", "salsa"])) === true);
  ok("…and nothing for untested clauses alone", E.earDecides(S(["salsa"])) === false);
  ok("the verdict looks only at the tested clauses (a salsa-sounding song isn't “present” for reggaetón)",
    E.earVerdict([{ genre: "Latin", style: "Salsa", p: .8 }], S(["reggaeton", "salsa"])) === "clear");
  ok("…and still catches reggaetón with salsa also ruled out", E.earVerdict([{ genre: "Latin", style: "Reggaeton", p: .88 }], S(["reggaeton", "salsa"])) === "present");
  /* register O04 / GEN-NEW-03: a weak top style (a vague excerpt, near silence) is no evidence either way, so the song isn't cleared on it */
  ok("a weak reading isn't a clearance: reggaetón on top at .08 says nothing", E.earVerdict([{ genre: "Latin", style: "Reggaeton", p: .078 }], S(["reggaeton"])) === null);
  ok("…nor does another style on top at .09", E.earVerdict([{ genre: "Hip Hop", style: "Trap", p: .09 }], S(["reggaeton"])) === null);
  ok("…while a clear reading of another style still clears", E.earVerdict([{ genre: "Hip Hop", style: "Trap", p: .5 }], S(["reggaeton"])) === "clear");
  /* the research's fixture: a jazz artist, no decisive tags, a preview whose top style is reggaetón at .88 */
  E.ART.set(994001, { v: [["jazz", 1]], at: Date.now() }); E.ART.set(994002, { v: [["salsa", 1]], at: Date.now() }); E.ART.set(994003, { v: [["reggaeton", 1]], at: Date.now() });
  const ev = (aid, notS, rec) => E.styleEvidence({ id: "dz:" + aid, aid: [aid] }, S(notS), new Map(rec ? [["dz:" + aid, rec]] : []));
  const a = ev(994001, ["reggaeton"], { present: true, audio: true }), b = ev(994001, ["reggaeton", "salsa"], { present: true, audio: true });
  ok("“no reggaetón”: the reggaetón-sounding song by a jazz artist is out", E.exclusionOut(a), a);
  ok("“no reggaetón, no salsa”: still out (it used to get in)", E.exclusionOut(b), b);
  ok("adding a clause never lets in a song that was out (same evidence)", !(E.exclusionOut(a) && !E.exclusionOut(b)));
  const c = ev(994002, ["reggaeton", "salsa"], { present: false, audio: true });
  ok("a salsa artist whose song doesn't sound like reggaetón: out on the salsa clause (the sound only clears reggaetón)", E.exclusionOut(c), c);
  const d = ev(994003, ["reggaeton", "salsa"], { present: false, audio: true });
  ok("a reggaetón artist whose song doesn't sound like it, with salsa also ruled out: in", !E.exclusionOut(d), d);
  ok("each clause's evidence is kept", Array.isArray(d.clauses) && d.clauses.length === 2 && d.clauses.find(x => x.style === "reggaeton").source === "recording-audio" && d.clauses.find(x => x.style === "salsa").source === "artist-prior", d.clauses);
  const e1 = ev(994001, ["salsa", "reggaeton"], { present: true, audio: true });
  ok("the order of the clauses doesn't matter", E.exclusionOut(e1) === E.exclusionOut(b) && e1.state === b.state, [e1.state, b.state]);
}
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
