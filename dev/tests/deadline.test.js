// Song lookups against a deadline (audit of 12 Dec 2026, REL-01): with 28 lookups and one still out at the cutoff, the old code
// kept none of them, because results were copied only after all had finished. Whatever has finished by the cutoff is kept, in the
// original order, and an answer that arrives later can't change what was kept. Offline: the clock and the catalog are stand-ins.
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); globalThis.Catalog = require(APP + "/catalog.js"); globalThis.Themes = require(APP + "/themes.js");
const E = require(APP + "/engines.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
(async () => {
  ok("the deadline step exists", typeof E.lookupWithin === "function");
  if (typeof E.lookupWithin !== "function") { console.log(`\n${pass} passed, ${fail} failed`); process.exitCode = 1; return; }
  const items = Array.from({ length: 28 }, (_, i) => ({ t: "Song " + i, a: "Artist " + i }));
  const trial = async slow => { let release, ring; const hold = new Promise(r => { release = r; }), alarm = new Promise(r => { ring = r; });
    const find = async (g, i) => { if (slow && i === 27) await hold; return { id: "dz:" + i, t: g.t }; };
    const p = E.lookupWithin(items, find, alarm, () => false); await new Promise(setImmediate); ring(); const r = await p;
    const kept = r.got.map(x => x.t.id).join(); release(); await new Promise(setImmediate); return { r, kept, after: r.got.map(x => x.t.id).join() }; };
  const a = await trial(false);
  ok("all 28 back before the cutoff: all 28 kept", a.r.got.length === 28 && a.r.late === 0, [a.r.got.length, a.r.late]);
  const b = await trial(true);
  ok("27 back, one still out at the cutoff: the 27 are kept (it used to be none)", b.r.got.length === 27 && b.r.late === 1, [b.r.got.length, b.r.late]);
  ok("kept in the original order", b.r.got.map(x => x.i).join() === Array.from({ length: 27 }, (_, i) => i).join(), b.r.got.map(x => x.i));
  ok("the late answer can't change what was kept", b.kept === b.after && !b.after.includes("dz:27"), [b.kept.length, b.after.length]);
  const c = await E.lookupWithin(items.slice(0, 3), async (g, i) => { if (i === 1) throw new Error("timeout"); return i === 2 ? null : { id: "x" + i }; }, new Promise(() => {}), () => false);
  ok("found, not found and failed are told apart", c.got.length === 1 && c.absent === 1 && c.failed === 1 && c.late === 0, c);
  const d = await E.lookupWithin(items.slice(0, 3), async () => ({ id: "y" }), new Promise(() => {}), () => true);
  ok("a stopped run starts no lookups", d.got.length === 0 && d.stopped === 3, d);
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
})().catch(e => { console.log("FAIL crashed", e && e.stack); process.exitCode = 1; });
