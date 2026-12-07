// Where a round's build time goes. Rebuilds the sets of an exported round (ROUND=<file>) with its stored seed against the real Deezer and
// sound-data catalog, and reports each step's time and requests. MODES, comma-separated (default v1,v2,v2sound,v2plain):
//   v1        the registered v1 build, as the round was built; its songs and order are compared with the stored round's
//   v2        v2 (the in-browser sound step off, the default)
//   v2sound   v2 with the in-browser sound step on
//   v2plain   v2 with one lookup at a time and nothing shared between lists: its lists are compared with v2's
//   v1hidden, v2hidden   as v1 and v2, with the tab hidden behind another from the start and Chrome's background throttling on. These
//             drive Chrome through its debugging protocol directly: a page Playwright drives always reports itself visible
// LIMIT = minutes a build may take (default 30). Prints numbers only, never a song or set name.
const fs = require("fs"), os = require("os"), path = require("path"), { spawn } = require("child_process");
const B = process.env.URL || "http://localhost:8765/", CHROME = process.env.CHROME;
const OPTS = { v1: { v: 1 }, v2: { cond: "identity-visible" }, v2sound: { cond: "identity-visible", sound: true }, v2plain: { cond: "identity-visible", plain: true } };
/* in the page: every request the build makes, timed (Deezer lookups and track reads, the song table, the sound-data catalog, sound
   analysis), and the page's visibility and freeze events */
const INSTR = `(() => { const T = window.__T = { calls: [], t0: performance.now() }; const wrap = (o, k, tag) => { const f = o[k].bind(o); o[k] = async (...a) => { const s = performance.now(); try { return await f(...a); } finally { T.calls.push([tag, s - T.t0, performance.now() - s]); } }; };
  wrap(Catalog.Deezer, "find", "find"); wrap(Catalog.Deezer, "track", "track"); wrap(Catalog.SongTable, "of", "table"); wrap(Catalog.SongTable, "nameOf", "name"); wrap(Catalog.ReccoBeats, "features", "soundcat"); if (window.Listen) wrap(Listen, "fromUrl", "analyse"); wrap(Engines, "featuresFor", "features");
  window.__vis = []; for (const e of ["visibilitychange", "freeze", "resume"]) document.addEventListener(e, () => window.__vis.push([e === "visibilitychange" ? document.visibilityState : e, Math.round(performance.now() - T.t0)])); return 1; })()`;
const START = (sets, seed, opt) => `(() => { window.__res = null; const t = performance.now();
  Assess.buildRound(${JSON.stringify(sets)}, Object.assign({ seed: ${seed}, kind: "pilot", hideNames: true, tableVersion: Catalog.SONG_V, features: asFeatures, featSim: Engines.featSim, events: [] }, ${JSON.stringify(opt)}))
    .then(r => { window.__res = { ms: performance.now() - t, round: r }; }, e => { window.__res = { ms: performance.now() - t, err: (e && e.message) || String(e) }; }); return 1; })()`;
const RESULT = `(() => { const r = window.__res, T = window.__T; if (!r) return JSON.stringify({ unfinished: true, n: T.calls.length, vis: window.__vis });
  const by = {}; for (const [k, , d] of T.calls) { const b = by[k] = by[k] || { n: 0, s: 0, max: 0 }; b.n++; b.s += d / 1000; b.max = Math.max(b.max, d / 1000); }
  for (const b of Object.values(by)) { b.s = Math.round(b.s * 10) / 10; b.max = Math.round(b.max * 10) / 10; }
  const finds = T.calls.filter(c => c[0] === "find").map(c => c[1] + c[2]).sort((a, b) => a - b), gaps = finds.slice(1).map((x, i) => x - finds[i]).sort((a, b) => b - a).slice(0, 3).map(x => Math.round(x / 100) / 10);
  const round = r.round; const out = { s: Math.round(r.ms / 100) / 10, err: r.err || null, calls: by, findGaps: gaps, dz: Catalog.net().asked, vis: window.__vis };
  if (round) { out.songs = round.order.length; out.round = { items: round.items, order: round.order, sets: round.sets.map(s => ({ n: s.n, none: s.none, log: s.log, probeNote: s.probeNote, probeInfo: s.probeInfo, build: s.build })), build: round.build || null }; }
  return JSON.stringify(out); })()`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
/* the hidden-tab run: Chrome started here, the app in one tab, a blank tab brought in front of it */
async function hiddenRun(mode, sets, seed, limit) {
  const port = 9400 + Math.floor(Math.random() * 400), dir = fs.mkdtempSync(path.join(os.tmpdir(), "mixer-bt-"));
  const px = process.env.HTTPS_PROXY ? [`--proxy-server=${process.env.HTTPS_PROXY}`, "--proxy-bypass-list=localhost;127.0.0.1"] : [];
  const ch = spawn(CHROME || "google-chrome", [`--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, "--no-first-run", "--no-default-browser-check", "--ignore-certificate-errors", ...px, ...(process.env.HEADED ? [] : ["--headless=new"]), "about:blank"], { stdio: "ignore" });
  const j = async p => (await fetch(`http://127.0.0.1:${port}${p}`, p.startsWith("/json/new") ? { method: "PUT" } : {})).json();
  for (let i = 0; i < 100; i++) { try { await j("/json/version"); break; } catch { await sleep(200); } }
  const A = await j("/json/new?" + B);
  const ws = new WebSocket(A.webSocketDebuggerUrl); await new Promise(r => { ws.onopen = r; }); let id = 0; const pend = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
  const ev = expr => new Promise(r => { const i = ++id; pend.set(i, m => r(m.result && m.result.result ? m.result.result.value : undefined)); ws.send(JSON.stringify({ id: i, method: "Runtime.evaluate", params: { expression: expr, returnByValue: true } })); });
  for (let i = 0; i < 150 && !(await ev("typeof Assess !== 'undefined' && typeof asFeatures === 'function' && !!document.querySelector('main')")); i++) await sleep(200);
  await ev(INSTR); await ev(START(sets, seed, OPTS[mode]));
  const Bt = await j("/json/new?about:blank"); await fetch(`http://127.0.0.1:${port}/json/activate/${Bt.id}`); await sleep(1500);
  const vis0 = await ev("document.visibilityState");
  const t0 = Date.now(); while (!(await ev("!!window.__res")) && Date.now() - t0 < limit) await sleep(10000);
  const raw = await ev(RESULT); const res = typeof raw === "string" ? JSON.parse(raw) : raw;
  ws.close(); ch.kill(); await sleep(500); try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  return { res, vis0 };
}
(async () => {
  const R = JSON.parse(fs.readFileSync(process.env.ROUND, "utf8")), modes = (process.env.MODES || "v1,v2,v2sound,v2plain").split(","), limit = (+process.env.LIMIT || 30) * 60e3;
  /* the round's sets as they were given: the starting songs found in the table, then those that weren't */
  const sets = R.sets.map(s => ({ name: s.name, intent: s.intent, seeds: s.seeds.map(x => ({ t: x.t, a: x.a, dz: x.dz || null })).concat((s.missing || []).map(x => ({ t: x.t, a: x.a, dz: x.dz || null }))) }));
  const lists = r => r.sets.map((_, si) => Object.fromEntries(["A", "B", "E", "control", "probe"].map(m => [m, Object.values(r.items).filter(it => it.set === si && it.from.includes(m)).map(it => it.id).sort((a, b) => a - b).join()])));
  const stored = lists(R), results = {};
  let browser = null; const pw = () => require(process.env.PLAYWRIGHT || "playwright").chromium;
  for (const mode of modes) {
    let res, vis0;
    if (/hidden$/.test(mode)) ({ res, vis0 } = await hiddenRun(mode.replace(/hidden$/, ""), sets, R.seed, limit));
    else {
      browser = browser || await pw().launch({ executablePath: CHROME || undefined, proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } : undefined, args: ["--ignore-certificate-errors"] });
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, ignoreHTTPSErrors: true }), page = await ctx.newPage();
      await page.goto(B); await page.waitForSelector(".pl, .empty, main", { timeout: 60000 });
      await page.evaluate(INSTR); await page.evaluate(START(sets, R.seed, OPTS[mode])); vis0 = await page.evaluate(() => document.visibilityState);
      const t0 = Date.now(); while (!(await page.evaluate(() => !!window.__res)) && Date.now() - t0 < limit) await sleep(2000);
      const raw = await page.evaluate(RESULT); res = typeof raw === "string" ? JSON.parse(raw) : raw; await ctx.close();
    }
    results[mode] = res;
    const sum = res.round && res.round.build ? (() => { const st = {}; for (const s of res.round.sets) for (const [k, v] of Object.entries(s.build.ms)) st[k] = Math.round(((st[k] || 0) + v / 1000) * 10) / 10; return st; })() : null;
    console.log(`${mode}: ${res.unfinished ? "not finished in " + limit / 60e3 + " min" : res.s + " s"}${res.err ? " — " + res.err : ""}; ${res.songs || 0} songs; tab ${vis0}${res.vis && res.vis.length ? " (changes: " + JSON.stringify(res.vis) + ")" : ""}`);
    if (res.calls) console.log("  requests (count, total s, longest s):", JSON.stringify(res.calls), "; Deezer API calls:", res.dz, "; longest gaps between lookups (s):", JSON.stringify(res.findGaps));
    if (sum) console.log("  v2 steps over all sets (s):", JSON.stringify(sum), "; embedding load and check (s):", JSON.stringify(res.round.build.parts.map(p => [p.ms.emb / 1000, p.ms.check / 1000])));
    if (res.round && mode.startsWith("v1")) { const got = lists(res.round), same = got.map((g, i) => Object.entries(g).filter(([m, v]) => v === stored[i][m]).map(([m]) => m));
      console.log("  same songs as the stored round, per set:", JSON.stringify(same.map(x => x.join("/"))), "; same order:", JSON.stringify(res.round.order) === JSON.stringify(R.order)); }
    if (res.round && mode.startsWith("v2")) { const got = lists(res.round); console.log("  lists equal to the stored round's, per set (v2 excludes every credited artist, so some differ):", JSON.stringify(got.map((g, i) => ["A", "B", "E"].filter(m => g[m] === stored[i][m]).join("/")))); }
  }
  for (const [a, b] of [["v2", "v2plain"], ["v2", "v2hidden"], ["v2", "v2sound"]]) if (results[a] && results[b] && results[a].round && results[b].round) { const x = lists(results[a].round), y = lists(results[b].round);
    console.log(`${a} vs ${b}: same A/B/E lists in every set:`, JSON.stringify(x.map(s => [s.A, s.B, s.E])) === JSON.stringify(y.map(s => [s.A, s.B, s.E])), "; same controls:", JSON.stringify(x.map(s => s.control)) === JSON.stringify(y.map(s => s.control)),
      "; same order:", JSON.stringify(results[a].round.order) === JSON.stringify(results[b].round.order), "; same logs:", JSON.stringify(results[a].round.sets.map(s => [s.log, s.none])) === JSON.stringify(results[b].round.sets.map(s => [s.log, s.none]))); }
  if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(results));
  if (browser) await browser.close();
})().catch(e => { console.log("FAIL crashed", e && e.stack); process.exit(1); });
