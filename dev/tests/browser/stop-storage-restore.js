// The three fixes that were only reviewed: (1) nothing is saved after Stop, a stopped fill adds nothing, a ban added mid-run is
// respected; (2) the localStorage fallback saves all or nothing; (3) restoring a backup with songs missing their details warns.
const { launch } = require("./lib.js"); const B = process.env.URL || "http://localhost:8765/";
(async () => {
  const out = []; const say = (n, c, x) => out.push((c ? "ok   " : "FAIL ") + n + (c ? "" : "  " + JSON.stringify(x)));
  /* (1) stopping */
  { const { browser, page, errs } = await launch(); await page.goto(B); await page.waitForSelector(".pl, .empty", { timeout: 30000 });
    const r = await page.evaluate(async () => {
      const pl = Core.createPlaylist({ name: "Stop test", method: "ARTISTS_AND_SONGS", direction: emptyDir(), capacity: 50, engine: { mode: "classic" } });
      await DB.tx([{ store: "kv", key: "pl:" + pl.id, value: pl }]); S.pls.set(pl.id, pl); S.meta.order.push(pl.id); await saveMeta();
      const mk = (i, a, aid) => ({ id: "dz:" + (800000 + i), t: "Stop " + i, a, aid: [aid], dur: 200 });
      const real = { gen: Engines.Classic.generate, fill: Engines.Classic.fill }; let release; const gate = new Promise(r => (release = r));
      /* a run: one batch, then waits; meanwhile the user bans an artist and presses Stop; then two more batches arrive */
      Engines.Classic.generate = async (ctx, opt) => { await opt.onBatch([{ t: mk(1, "Kept Artist", 1001) }]); await gate;
        await opt.onBatch([{ t: mk(2, "Late Artist", 1002) }]); return { found: 1, checked: 2 }; };
      const job = startJob(pl.id, "recalibrate"); await new Promise(r => setTimeout(r, 300));
      S.jobs.get(pl.id).stop = true; release(); await job;
      const afterStop = Object.keys(S.pls.get(pl.id).rels);
      /* a ban added while a run is going: its songs aren't saved */
      let release2; const gate2 = new Promise(r => (release2 = r));
      Engines.Classic.generate = async (ctx, opt) => { await gate2; await opt.onBatch([{ t: mk(3, "Banned Mid Run", 1003) }, { t: mk(4, "Fine Artist", 1004) }]); return { found: 1, checked: 2 }; };
      const job2 = startJob(pl.id, "recalibrate"); await new Promise(r => setTimeout(r, 200));
      S.meta.never.push("Banned Mid Run"); release2(); await job2;
      const afterBan = Object.keys(S.pls.get(pl.id).rels);
      /* a fill stopped before it commits adds nothing */
      let release3; const gate3 = new Promise(r => (release3 = r)); await mutate(pl.id, p => Core.appendCandidates(p, [mk(5, "Pending Artist", 1005)], { batchId: "bx" }, x => S.tmp.get(x) || getTrack(x)), { tracks: () => [mk(5, "Pending Artist", 1005)] });
      Engines.Classic.fill = async () => { await gate3; return { picks: [{ id: "dz:800005" }], fresh: [] }; };
      const job3 = startJob(pl.id, "fill"); await new Promise(r => setTimeout(r, 200)); S.jobs.get(pl.id).stop = true; release3(); await job3;
      const approved = S.pls.get(pl.id).order.slice();
      Engines.Classic.generate = real.gen; Engines.Classic.fill = real.fill; S.meta.never = S.meta.never.filter(x => x !== "Banned Mid Run"); await saveMeta();
      return { afterStop, afterBan, approved };
    });
    say("after Stop, a batch that arrives late isn't saved", r.afterStop.includes("dz:800001") && !r.afterStop.includes("dz:800002"), r.afterStop);
    say("an artist banned while a run is going isn't added; others are", !r.afterBan.includes("dz:800003") && r.afterBan.includes("dz:800004"), r.afterBan);
    say("a Random fill stopped before it saves adds nothing", !r.approved.includes("dz:800005"), r.approved);
    out.push(errs.length ? "  errors: " + errs.slice(0, 3).join(" | ") : "  no page errors"); await browser.close(); }
  /* (2) the localStorage fallback (a browser without IndexedDB) */
  { const { browser, ctx, errs } = await launch(); await ctx.addInitScript(() => { try { Object.defineProperty(window, "indexedDB", { value: undefined, configurable: true }); } catch {} });
    const page = await ctx.newPage(); await page.goto(B); await page.waitForSelector(".pl, .empty", { timeout: 30000 });
    const r = await page.evaluate(async () => {
      const mode = DB.mode; await DB.tx([{ store: "kv", key: "a", value: 1 }, { store: "kv", key: "b", value: 2 }]);
      const orig = Storage.prototype.setItem; let n = 0;
      Storage.prototype.setItem = function (k, v) { if (String(k).startsWith("pmx:kv:") && ++n === 2) { const e = new Error("full"); e.name = "QuotaExceededError"; throw e; } return orig.call(this, k, v); };
      let err = null; try { await DB.tx([{ store: "kv", key: "a", value: 10 }, { store: "kv", key: "b", del: true }, { store: "kv", key: "c", value: 30 }]); } catch (e) { err = e.code; }
      Storage.prototype.setItem = orig;
      return { mode, err, a: (await DB.get("kv", "a")).value, b: (await DB.get("kv", "b")).value, c: (await DB.get("kv", "c")).found };
    });
    say("without IndexedDB the app uses localStorage", r.mode === "ls", r.mode);
    say("a save that fails halfway leaves nothing changed (a, b back, c not written)", r.err === "SAVE" && r.a === 1 && r.b === 2 && r.c === false, r);
    out.push(errs.length ? "  errors: " + errs.slice(0, 3).join(" | ") : "  no page errors"); await browser.close(); }
  /* (3) restoring a backup whose songs lack details */
  { const { browser, page, errs } = await launch(); await page.goto(B); await page.waitForSelector(".pl, .empty", { timeout: 30000 });
    const text = await page.evaluate(async () => {
      const pl = Core.createPlaylist({ name: "Backup test", method: "ARTISTS_AND_SONGS", direction: emptyDir(), capacity: 50, engine: { mode: "classic" } });
      Core.appendCandidates(pl, [{ id: "dz:700001", t: "Has details", a: "A", dur: 200 }, { id: "dz:700002", t: "No details", a: "B", dur: 200 }], { batchId: "b" }, () => null);
      const data = { app: "prendete-mix", v: 3, at: Date.now(), meta: {}, playlists: [pl], snaps: [], tracks: [{ id: "dz:700001", t: "Has details", a: "A", dur: 200 }] };
      const f = new File([JSON.stringify(data)], "backup.json", { type: "application/json" });
      restoreBackup(f); await new Promise(r => setTimeout(r, 600)); const t = document.querySelector(".sheet") ? document.querySelector(".sheet").textContent : "";
      const c = [...document.querySelectorAll(".sheet button")].find(b => /cancel/i.test(b.textContent)) || document.querySelector(".sheet .x"); if (c) c.click(); return t; });
    say("restoring a backup with a song missing its details says so before replacing anything", /1 song in it has no details saved/.test(text), text.slice(0, 200));
    out.push(errs.length ? "  errors: " + errs.slice(0, 3).join(" | ") : "  no page errors"); await browser.close(); }
  console.log(out.join("\n"));
})();
