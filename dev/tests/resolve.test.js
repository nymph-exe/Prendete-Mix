// Resolving a named song (audit of 12 Dec 2026, §7.1): when the first catalog only has another edition ("Moon (Live)" for "Moon"),
// the other catalogs are asked before settling for it; the found edition is kept only if nothing better turns up.
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); const K = require(APP + "/catalog.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
const dz = K.Deezer, keep = { find: dz.find, track: dz.track, it: K.ITunes.find };
(async () => {
  let asked = 0;
  dz.find = async () => ({ id: "dz:1", dz: 1, t: "Moon (Live)", a: "Artist 1", full: true });
  K.ITunes.find = async () => { asked++; return { id: "it:2", t: "Moon", a: "Artist 1" }; };
  let r = await K.resolve("Moon", "Artist 1");
  ok("asked for “Moon”, Deezer has only “Moon (Live)”: the other catalog is asked and its studio cut used", asked === 1 && r && r.t === "Moon", { asked, t: r && r.t });
  asked = 0; K.ITunes.find = async () => { asked++; return null; };
  r = await K.resolve("Moon", "Artist 1");
  ok("…and when no catalog has another edition, the live cut found is kept (not lost)", asked === 1 && r && r.t === "Moon (Live)", { asked, t: r && r.t });
  asked = 0; K.ITunes.find = async () => { asked++; return { id: "it:3", t: "Moon (Live)", a: "Artist 1" }; };
  r = await K.resolve("Moon", "Artist 1");
  ok("…and another catalog's live cut doesn't replace Deezer's", r && r.id === "dz:1", r && r.id);
  asked = 0; dz.find = async () => ({ id: "dz:4", dz: 4, t: "Moon", a: "Artist 1", full: true });
  r = await K.resolve("Moon", "Artist 1");
  ok("the right edition from Deezer: no other catalog asked", asked === 0 && r && r.id === "dz:4", { asked, id: r && r.id });
  asked = 0; dz.find = async () => ({ id: "dz:5", dz: 5, t: "Moon (Live)", a: "Artist 1", full: true });
  r = await K.resolve("Moon (Live)", "Artist 1");
  ok("asked for the live version: Deezer's live cut is right, nothing else asked", asked === 0 && r && r.id === "dz:5", { asked, id: r && r.id });
  Object.assign(dz, { find: keep.find, track: keep.track }); K.ITunes.find = keep.it;
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
})().catch(e => { console.log("FAIL crashed", e && e.stack); process.exitCode = 1; });
