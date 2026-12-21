// No catalog service is needed to exercise the compact model and the evidence weights.
const fs = require("node:fs"), path = require("node:path"), assert = require("node:assert/strict");
const app = "../../app/";
global.Core = require(app + "core.js");
global.Catalog = require(app + "catalog.js");
const E = require(app + "engines.js"), context = require(app + "context.js");
const check = (name, result) => { assert.ok(result, name); console.log("ok  " + name); count++; };
let count = 0;
(async () => {
  const input = fs.readFileSync(path.join(__dirname, "../../data/emb/compact.bin"));
  const bytes = Uint8Array.from(input);
  const vector = await context.load(global.Catalog.SONG_V);
  check("the compact release matches the song table", typeof vector === "function" && vector(0).length === 64);
  check("valid row, unit length", Math.abs(Math.hypot(...vector(250998))-1) < 1e-6);
  check("invalid rows cannot alias the first song", [-1, 1.2, 250999, undefined].every(x => vector(x) === null));
  check("a different table version falls back", !await context.load("future"));
  check("truncated file falls back", !await context.decode(bytes.slice(0, 600).buffer));
  bytes[bytes.length-1] ^= 1;
  check("a data error anywhere in the model triggers fallback", !await context.decode(bytes.buffer));
  const v = n => { const f = new Float32Array(64); f[n % 2] = 1; return f; };
  const rows = [0,1,2].map(tableId => ({ tableId, per: { table: 1, lb: .3 } }));
  rows.push({ tableId: 0, per: { lb: .75 } });
  const initial = JSON.stringify(rows);
  check("absent or duplicate seeds leave scores untouched", !context.refine(rows,[0,2],null) &&
    !context.refine(rows,[0,0],v) && JSON.stringify(rows) === initial);
  context.refine(rows,[0,2],v);
  check("context favors aligned neighbors without changing other sources",
    rows[0].per.table > rows[1].per.table && rows[0].per.lb === .3 && !rows[3].per.table);
  const leads = ["A","A","A","A","B","C"];
  check("the fourth recording by one artist waits for another lead", context.shortlist(leads, x=>x, 4).join("") === "AAAB");
  check("an artist with no alternatives still fills the budget", context.shortlist(leads, x=>x, 6).join("") === "AAABCA");
  const anchor = { f:{e:.8,d:.85,v:.9} }, partial = { f:{e:.8,d:.85} };
  const P = { dir:E.directionOf([{t:anchor,w:1}]), R:{} };
  const all = E.requestFit(anchor,P,2), some = E.requestFit(partial,P,2);
  check("a perfect partial match earns only the bonus supported by its coverage",
    some.cover > .5 && some.cover < 1 && all.ss === some.ss && Math.abs(some.ssB-all.ssB*some.cover)<1e-9);
  check("clearing the direction removes old coverage", !E.requestFit(partial,{R:{}},2).cover);
  check("a strong measured contradiction still fails the gate", !E.requestFit({f:{e:0,d:0,v:0}},P,2).okReq);
  console.log(count + " passed, 0 failed");
})().catch(e => { console.error("FAIL",e); process.exitCode=1; });
