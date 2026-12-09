// Apple Music stores (no network): every store offered is searched as chosen; one Apple refuses falls back to the US store.
const C = require(__dirname + "/../../app/catalog.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
const urls = []; globalThis.fetch = async u => { urls.push(String(u)); return { ok: true, status: 200, headers: { get: () => "application/json" }, json: async () => ({ resultCount: 0, results: [] }), text: async () => "{\"resultCount\":0,\"results\":[]}" }; };
(async () => {
  ok("the list starts with the default store", C.STORES && C.STORES[0][0] === "us", C.STORES && C.STORES[0]);
  ok("after it, A to Z", C.STORES && C.STORES.slice(1).every((x, i, a) => !i || a[i - 1][1].localeCompare(x[1]) <= 0));
  ok("Puerto Rico isn't offered (Apple answers 400 for it)", C.STORES && !C.STORES.some(([k]) => k === "pr"));
  C.SETTINGS.country = "pr"; await C.ITunes.search("Dreams Fleetwood Mac").catch(() => {});
  ok("a saved store Apple refuses searches the US store", /[?&]country=us(&|$)/.test(urls[urls.length - 1] || ""), urls[urls.length - 1]);
  C.SETTINGS.country = "jp"; await C.ITunes.search("Dreams Fleetwood Mac").catch(() => {});
  ok("a store on the list is searched as chosen", /[?&]country=jp(&|$)/.test(urls[urls.length - 1] || ""), urls[urls.length - 1]);
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
})().catch(e => { console.log("FAIL crashed", e && e.stack); process.exitCode = 1; });
