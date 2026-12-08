// The built-in tables, loaded as a browser loads them: a file that fails to download is tried again next time, instead of every
// song in it reading as "not in the table" (or an artist as "no similar artists") for the rest of the session. A missing file (404)
// does mean "not there". (Each case failed before the Nov 2026 fix.)
const APP = __dirname + "/../../app";
globalThis.document = {}; const mem = new Map(); globalThis.localStorage = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
globalThis.Core = require(APP + "/core.js"); const C = require(APP + "/catalog.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
const fnv = k => { let h = 0x811c9dc5; for (const b of new TextEncoder().encode(k)) h = Math.imul(h ^ b, 0x01000193) >>> 0; return h; };
(async () => {
  const key = C.SongTable.key("Made Up Song", "Made Up Artist"), shard = (fnv(key) % 512).toString(16).padStart(3, "0");
  let mode = "down", asked = 0;
  globalThis.fetch = async url => { const u = String(url); asked++;
    if (u.includes(`data/songs/k/${shard}.json`)) { if (mode === "down") throw new TypeError("Failed to fetch"); if (mode === "500") return { ok: false, status: 500, json: async () => null };
      return { ok: true, status: 200, json: async () => ({ [key]: [120, "1:50 2:40", "0"] }) }; }
    if (u.includes("data/songs/n/000.json")) return { ok: true, status: 200, json: async () => [["Own", "Made Up Artist"], ["Neighbour One", "Other A"], ["Neighbour Two", "Other B"]] };
    if (u.includes("data/similar/")) { if (mode !== "up") return { ok: false, status: 503, json: async () => null }; return { ok: true, status: 200, json: async () => ({ [C.Similar.key("Made Up Artist")]: ["Made Up Artist", 50, [["Other A", .5]], null] }) }; }
    return { ok: false, status: 404, json: async () => null }; };
  let e1 = null; try { await C.SongTable.of("Made Up Song", "Made Up Artist"); } catch (e) { e1 = e; }
  ok("a table file that can't be downloaded is an error, not 'not in the table'", e1 !== null, e1);
  mode = "500"; let e2 = null; try { await C.SongTable.of("Made Up Song", "Made Up Artist"); } catch (e) { e2 = e; }
  ok("a server error is an error too, and the file is asked for again", e2 !== null && e2.code === "TABLE", e2 && e2.code);
  mode = "up"; const r = await C.SongTable.of("Made Up Song", "Made Up Artist");
  ok("once the file downloads, the song and its neighbours are found", r && r.listeners === 120 && r.similar.map(x => x.t).join() === "Neighbour One,Neighbour Two", r);
  const n0 = asked; await C.SongTable.of("Made Up Song", "Made Up Artist"); ok("a file that downloaded is kept (not asked for again)", asked === n0, asked - n0);
  const n1 = asked; const miss = await C.SongTable.of("Another Song", "Nobody At All"); const n2 = asked; await C.SongTable.of("Another Song", "Nobody At All");
  ok("a missing file (404) is 'not in the table', and remembered", miss === null && asked === n2, { miss, asked: asked - n1 });
  mode = "down"; const s1 = await C.Similar.of("Made Up Artist"); mode = "up"; const s2 = await C.Similar.of("Made Up Artist");
  ok("similar artists: a failed download is tried again", s1 === null && s2 && s2.similar[0].name === "Other A", { s1, s2 });
  /* failed requests are counted per run (Dec 2026): a run sees its own failures, and is told when another run overlapped it */
  { mode = "down"; const used = new Set([C.Similar.shard(C.Similar.key("Made Up Artist"))]); const names = [];
    for (let i = 0; names.length < 3; i++) { const n = "Run Artist " + i, sh = C.Similar.shard(C.Similar.key(n)); if (!used.has(sh)) { used.add(sh); names.push(n); } }
    const miss = async n => { try { await C.Similar.of(n); } catch (e) { /* counted */ } };
    const r1 = C.netRun(); await miss(names[0]); const a = r1.get();
    const r2 = C.netRun(); await miss(names[1]); r1.end(); await miss(names[2]); const b1 = r1.get(), b2 = r2.get(); r2.end();
    const r3 = C.netRun(); const c = r3.get(); r3.end();
    ok("a run counts its own failed requests", a.failed === 1 && a.asked === 1 && !a.shared, a);
    ok("two runs at once are both marked shared; a finished run stops counting", b1.shared && b2.shared && b1.failed === 2 && b2.failed === 2 && b2.asked === 2, { b1, b2 });
    ok("a run that starts after the others ended starts from zero, not shared", c.failed === 0 && c.asked === 0 && !c.shared, c); mode = "up"; }
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
})().catch(e => { console.log("FAIL crashed", e && e.stack); process.exitCode = 1; });
