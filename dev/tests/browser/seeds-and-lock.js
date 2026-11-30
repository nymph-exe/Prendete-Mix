// (1) a playlist started only from "Sounds like" songs: the song table is asked about every starting song during a real run.
// (2) Stop pressed while a batch waits for the save lock: nothing from that batch is saved.
const { launch } = require("./lib.js"); const B = process.env.URL || "http://localhost:8765/";
(async () => {
  const out = []; const say = (n, c, x) => out.push((c ? "ok   " : "FAIL ") + n + (c ? "" : "  " + JSON.stringify(x)));
  const { browser, page, errs } = await launch(); const warns = []; page.on("console", m => { if (m.type() === "warning") warns.push(m.text()); });
  await page.goto(B); await page.waitForSelector(".pl, .empty", { timeout: 30000 });
  const r1 = await page.evaluate(async () => {
    const T = [{ id: "dz:900001", t: "Seed One", a: "Seed Artist A", aid: [91001], dur: 200 }, { id: "dz:900002", t: "Seed Two", a: "Seed Artist B", aid: [91002], dur: 210 }];
    await saveTracks(T); const d = emptyDir(); d.refs = T.map(t => t.id);
    const pl = Core.createPlaylist({ name: "Seeds only", method: "ARTISTS_AND_SONGS", direction: d, capacity: 50, engine: { mode: "classic" } });
    await DB.tx([{ store: "kv", key: "pl:" + pl.id, value: pl }]); S.pls.set(pl.id, pl); S.meta.order.push(pl.id); await saveMeta();
    const asked = []; const real = Catalog.SongTable.of; Catalog.SongTable.of = async (t, a) => { asked.push(t + " | " + a); return { similar: [] }; };
    const job = startJob(pl.id, "recalibrate"); for (let i = 0; i < 80 && asked.length < 2; i++) await new Promise(r => setTimeout(r, 500)); window.__parts = S.jobs.get(pl.id) && S.jobs.get(pl.id).msg; if (S.jobs.get(pl.id)) S.jobs.get(pl.id).stop = true;
    await Promise.race([job, new Promise(r => setTimeout(r, 30000))]); Catalog.SongTable.of = real; return asked;
  });
  say("starting songs only: the song table is asked about both", r1.includes("Seed One | Seed Artist A") && r1.includes("Seed Two | Seed Artist B"), r1);
  say("no step failed with an error", !warns.some(w => /step failed/.test(w)), warns.filter(w => /step failed/.test(w)));
  const r2 = await page.evaluate(async () => {
    const pl = Core.createPlaylist({ name: "Lock stop", method: "ARTISTS_AND_SONGS", direction: emptyDir(), capacity: 50, engine: { mode: "classic" } });
    await DB.tx([{ store: "kv", key: "pl:" + pl.id, value: pl }]); S.pls.set(pl.id, pl); S.meta.order.push(pl.id); await saveMeta();
    const real = Engines.Classic.generate; let hold; const held = new Promise(r => (hold = r)); let entered; const inLock = new Promise(r => (entered = r));
    /* another save of this playlist holds the lock (as another tab would) */
    const other = navigator.locks.request("mixer-pl-" + pl.id, async () => { entered(); await held; });
    await inLock;
    Engines.Classic.generate = async (ctx, opt) => { await opt.onBatch([{ t: { id: "dz:800101", t: "Waits For Lock", a: "Lock Artist", aid: [1101], dur: 200 } }]); return { found: 0, checked: 1 }; };
    const job = startJob(pl.id, "recalibrate"); await new Promise(r => setTimeout(r, 400));
    S.jobs.get(pl.id).stop = true; hold(); await other; await job; Engines.Classic.generate = real;
    return Object.keys(S.pls.get(pl.id).rels);
  });
  say("Stop pressed while the batch waited for the lock: nothing saved", !r2.includes("dz:800101"), r2);
  out.push(errs.length ? "  errors: " + errs.slice(0, 3).join(" | ") : "  no page errors"); await browser.close(); console.log(out.join("\n"));
})();
