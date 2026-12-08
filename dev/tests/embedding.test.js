// The song embedding as Classic's source of little-known songs (Catalog.Embedding): it loads, numbers songs as the table does, and
// returns the songs nearest a set of starting songs, never the starting songs or their lead artists' songs (as the table's lists).
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); const C = require(APP + "/catalog.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
(async () => {
  const E = await C.Embedding.load();
  ok("the shipped embedding numbers songs as the shipped table does", await C.Embedding.matches(E), E.meta);
  const seeds = [["Gasolina", "Daddy Yankee"], ["Dákiti", "Bad Bunny"]];
  const ids = []; for (const [t, a] of seeds) { const r = await C.SongTable.of(t, a, 0); ids.push(r && r.id); }
  ok("the starting songs are in the table", ids.every(x => x != null), ids);
  const near = await C.Embedding.near(ids, 20);
  ok("20 songs come back, closest first", near.length === 20 && near.every((x, i) => !i || near[i - 1].score >= x.score), near.map(x => x.score));
  ok("never the starting songs, nor songs by their lead artists", near.every(x => !ids.includes(x.id) && !/^(daddy yankee|bad bunny)$/i.test(Core.firstArtist(x.a))), near.map(x => x.a));
  ok("each is a table song with its name", near.every(x => x.t && x.a && Number.isInteger(x.id)), near[0]);
  /* an embedding numbered unlike the table is refused, not used */
  const fake = C.Embedding.fromRows(Object.assign({}, E.meta, { order2: "0000000000000000" }), E.rows);
  ok("an embedding numbered unlike the table is refused", (await C.Embedding.matches(fake)) === false);
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
})();
