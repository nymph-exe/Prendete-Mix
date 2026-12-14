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
// compendium GEN-05: two spellings of one style share a cache entry, so whichever was asked first decided both ("hypertechno" then
// "hyper techno": 0 and 0; the other order: .9 and .9). Every pair of spellings the genre list has, against every style in the list,
// asked in both orders, each from a fresh start, must give the same answers.
{ const { spawnSync } = require("child_process"); const G = require(APP + "/../data/genres.js"), sk = s => String(s).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "");
  const by = new Map(); for (const g of G) by.set(sk(g), (by.get(sk(g)) || []).concat([g])); const twins = [...by.values()].filter(v => v.length > 1);
  const run = order => spawnSync(process.execPath, ["-e", `for (const k of ["Core","Catalog","Themes","Reader"]) globalThis[k] = require(${JSON.stringify(APP)} + "/" + k.toLowerCase() + ".js");
    const E = require(${JSON.stringify(APP)} + "/engines.js"), G = require(${JSON.stringify(APP + "/../data/genres.js")}), T = ${JSON.stringify(twins)}, out = {};
    for (const pair of T) { const seq = ${order === "rev" ? "pair.slice().reverse()" : "pair"}; for (const g of G) for (const x of seq) { out[g + "|" + x] = E.tagSim(g, x); out[x + "|" + g] = E.tagSim(x, g); } }
    process.stdout.write(JSON.stringify(out));`], { encoding: "utf8", maxBuffer: 1 << 26 });
  const a = JSON.parse(run("fwd").stdout || "{}"), b = JSON.parse(run("rev").stdout || "{}"), diff = Object.keys(a).filter(k => a[k] !== b[k]);
  ok("the list has spellings of one style to compare", twins.length >= 1 && Object.keys(a).length > 4000, twins);
  ok("no answer depends on which spelling was asked first", !diff.length, diff.slice(0, 5).map(k => [k, a[k], b[k]]));
  ok("hyper techno and hypertechno are both a kind of techno", a["techno|hyper techno"] === a["techno|hypertechno"] && a["techno|hypertechno"] >= .8, [a["techno|hyper techno"], a["techno|hypertechno"]]); }
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
