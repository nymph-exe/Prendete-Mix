// The built-in song table (data/songs/, from dev/tools/lbsongs.py): keys match the tool's, lookups return named songs by other artists.
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); const C = require(APP + "/catalog.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
(async () => {
  const T = C.SongTable;
  ok("one key for the single, the feat. credit and the bracketed version", T.key("Mayores (feat. Bad Bunny)", "Becky G; Bad Bunny") === T.key("Mayores", "Becky G") && T.key("Mayores", "Becky G") === "mayores|beckyg");
  ok("accents and other scripts are kept as letters", T.key("Tití Me Preguntó", "Bad Bunny") === "titimepregunto|badbunny" && T.key("夜に駆ける", "YOASOBI") === "夜に駆ける|yoasobi");
  const hits = { "Someone Like You": "Adele", "HUMBLE.": "Kendrick Lamar", "Fast Car": "Tracy Chapman", "Lose Yourself": "Eminem", "7 rings": "Ariana Grande" };
  for (const [t, a] of Object.entries(hits)) {
    const r = await T.of(t, a);
    ok(`“${t}” has songs its listeners love`, r && r.listeners >= 10 && r.similar.length >= 5 && r.similar.every(x => x.t && x.a && x.score > 0), r);
    ok(`“${t}”: none by ${a} (the app finds those anyway)`, r && r.similar.every(x => C.SongTable.key("x", x.a) !== C.SongTable.key("x", a)), r && r.similar.map(x => x.a));
    ok(`“${t}”: best first`, r && r.similar.every((x, i, l) => !i || l[i - 1].score >= x.score));
  }
  ok("a remix isn't looked up", (await T.of("Someone Like You (Remix)", "Adele")) === null);
  ok("a song nobody listed gives nothing", (await T.of("Zzz Not A Real Song Qq", "Nobody At All")) === null);
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
})().catch(e => { console.log("FAIL crashed", e && e.stack); process.exitCode = 1; });
