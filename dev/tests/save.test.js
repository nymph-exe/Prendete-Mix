// Saving a playlist with the localStorage fallback (no browser): the storage module and mutate() from app/ui.js, run on a stub store.
const fs = require("fs"); const src = fs.readFileSync(__dirname + "/../../app/ui.js", "utf8");
const from = src.indexOf("const DB = (() => {"), to = src.indexOf("\n})();", from) + 6;
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
class OpError extends Error { constructor(code, m) { super(m); this.code = code; } }
const store = new Map(); const localStorage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k), get length() { return store.size; }, key: i => [...store.keys()][i] };
const m0 = src.indexOf("let chain = Promise.resolve();"), m1 = src.indexOf("\nasync function act", m0);
const slim = src.match(/function slimTrack[^\n]*/)[0];
const S = { pls: new Map(), tr: new Map(), tmp: new Map() }, Core = { OpError, checkShape: x => x, validate: () => {} };
const clone = o => JSON.parse(JSON.stringify(o)), announce = () => {}, refresh = () => {};
const { DB, mutate } = new Function("window", "localStorage", "indexedDB", "Core", "S", "clone", "announce", "refresh",
  src.slice(from, to) + "\n" + slim + "\n" + src.slice(m0, m1) + "\nreturn { DB, mutate };")({}, localStorage, undefined, Core, S, clone, announce, refresh);
(async () => {
  await DB.open();
  ok("no IndexedDB: the localStorage fallback is used", DB.mode === "ls", DB.mode);
  /* what mutate sees: undefined means deleted in another tab; a copy that can't be read must not look deleted */
  const seen = async () => { let got = "untouched"; await DB.update(() => [], "kv", "pl:x", stored => { got = stored; return { n: 1 }; }).catch(() => {}); return got; };
  store.set("pmx:kv:pl:x", "{not json");
  const bad = await seen();
  ok("a stored playlist that can't be read is \"not known\" (null), not \"deleted\" (undefined)", bad === null, bad);
  store.delete("pmx:kv:pl:x");
  ok("a playlist that isn't stored is undefined (deleted)", (await seen()) === undefined);
  store.set("pmx:kv:pl:x", JSON.stringify({ n: 7 }));
  ok("a readable one is passed as stored", JSON.stringify(await seen()) === JSON.stringify({ n: 7 }));
  ok("…and the change is written", store.get("pmx:kv:pl:x") === JSON.stringify({ n: 1 }), store.get("pmx:kv:pl:x"));
  /* mutate */
  const put = pl => store.set("pmx:kv:pl:" + pl.id, JSON.stringify(pl));
  const pl = { id: "p1", epoch: 1, dirRev: 0, updatedAt: 1000, n: 0, history: [] }; S.pls.set("p1", clone(pl)); put(pl);
  await mutate("p1", p => { p.n++; }, { quiet: true });
  ok("a change is saved and kept in memory", JSON.parse(store.get("pmx:kv:pl:p1")).n === 1 && S.pls.get("p1").n === 1);
  /* another tab changed the direction: this run's results are refused, and the newer copy it read replaces the old one in memory */
  put(Object.assign({}, JSON.parse(store.get("pmx:kv:pl:p1")), { dirRev: 1, updatedAt: Date.now() + 5000, n: 9 }));
  const e1 = await mutate("p1", p => { p.n++; }, { rev: 0, quiet: true }).then(() => null, e => e.code);
  ok("a run started on the old direction is refused (STALE)", e1 === "STALE", e1);
  ok("…and the newer copy read on the way is kept in memory", S.pls.get("p1").dirRev === 1 && S.pls.get("p1").n === 9, S.pls.get("p1"));
  /* a stored copy that can't be read: carry on from memory, don't call the playlist deleted */
  store.set("pmx:kv:pl:p1", "{not json");
  const e2 = await mutate("p1", p => { p.n++; }, { quiet: true }).then(() => null, e => e.code);
  ok("an unreadable stored copy isn't \"deleted in another tab\"", e2 === null && S.pls.has("p1"), e2);
  ok("…the change is saved from the copy in memory", JSON.parse(store.get("pmx:kv:pl:p1")).n === 10, store.get("pmx:kv:pl:p1"));
  /* more writes in the same step (undo-reset deletes its snapshot) */
  store.set("pmx:kv:snap:p1", JSON.stringify({ id: "p1" }));
  await mutate("p1", p => { p.epoch++; }, { also: [{ store: "kv", key: "snap:p1", del: true }], quiet: true });
  ok("extra writes go in the same save", !store.has("pmx:kv:snap:p1") && JSON.parse(store.get("pmx:kv:pl:p1")).epoch === 2, [...store.keys()]);
  store.delete("pmx:kv:pl:p1");
  const e3 = await mutate("p1", p => { p.n++; }, { quiet: true }).then(() => null, e => e.code);
  ok("a playlist deleted in another tab: GONE, and dropped from memory", e3 === "GONE" && !S.pls.has("p1"), e3);
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
})().catch(e => { console.log("FAIL crashed", e && e.stack); process.exitCode = 1; });
