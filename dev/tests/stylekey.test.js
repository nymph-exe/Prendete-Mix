// Style keys (audit of 12 Dec 2026): "reguetón" is a spelling of reggaetón, not a related style (.65), and a label in a non-Latin
// script must still equal itself (it used to normalise to nothing and score 0, even against the same text).
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); globalThis.Catalog = require(APP + "/catalog.js"); globalThis.Themes = require(APP + "/themes.js");
globalThis.Reader = require(APP + "/reader.js"); const E = require(APP + "/engines.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
for (const v of ["reguetón", "regueton", "Reguetón", "reggaetón", "reguetton"]) ok(`“${v}” is reggaeton`, E.tagSim("reggaeton", v) === 1 && E.tagSim(v, "reggaeton") === 1, [E.tagSim("reggaeton", v), E.tagSim(v, "reggaeton")]);
ok("latin trap is still related, not the same", E.tagSim("reggaeton", "latin trap") > 0 && E.tagSim("reggaeton", "latin trap") < 1, E.tagSim("reggaeton", "latin trap"));
for (const v of ["レゲエ", "힙합", "рэп", "嘻哈"]) ok(`“${v}” equals itself`, E.tagSim(v, v) === 1, E.tagSim(v, v));
ok("two different non-Latin labels aren't equal", E.tagSim("レゲエ", "힙합") < 1, E.tagSim("レゲエ", "힙합"));
ok("a non-Latin label isn't equal to an unrelated Latin one", E.tagSim("レゲエ", "jazz") < 1 && E.tagSim("", "jazz") === 0, [E.tagSim("レゲエ", "jazz"), E.tagSim("", "jazz")]);
ok("Latin keys are unchanged (k-pop = kpop, hip hop = hip-hop)", E.tagSim("k-pop", "kpop") === 1 && E.tagSim("hip hop", "hip-hop") === 1, null);
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
