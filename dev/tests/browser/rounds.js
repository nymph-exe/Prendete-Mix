// Recalibrate replaces every undecided suggestion (owner's decision, 12 Dec 2026): approved and rejected songs stay, the waiting ones
// are cleared before the new round, any of them can come back in it, and the report says what happened. Placeholder songs only.
const { launch, URL: B } = require("./lib.js");
(async () => {
  const out = []; const say = (n, c, x) => out.push((c ? "ok   " : "FAIL ") + n + (c ? "" : "  " + JSON.stringify(x)));
  const { browser, page, errs } = await launch(); await page.goto(B); await page.waitForSelector(".pl, .empty", { timeout: 30000 });
  const run = (emit, skipDuring, mode) => page.evaluate(async ([emit, skipDuring, mode]) => {
    const tr = i => ({ id: "dz:" + (970000 + i), t: "Song " + i, a: "Artist " + i, aid: [970000 + i], dur: 200, lang: { src: "title", main: "en", langs: ["en"] } });
    const pl = Core.createPlaylist({ name: "Rounds " + Math.random(), method: "ARTISTS_AND_SONGS", direction: emptyDir(), capacity: 50, engine: { mode: "classic" } });
    await DB.tx([{ store: "kv", key: "pl:" + pl.id, value: pl }]); S.pls.set(pl.id, pl); S.meta.order.push(pl.id); await saveMeta();
    const first = [1, 2, 3, 4, 5].map(tr); first.forEach(t => S.tmp.set(t.id, t));
    await mutate(pl.id, p => { Core.appendCandidates(p, first, { batchId: "b1" }, getTrack); Core.approve(p, [first[0].id]); Core.reject(p, [first[1].id]); }, { tracks: () => first });
    const real = Engines.Classic.generate; let takenAtStart = null;
    Engines.Classic.generate = async (ctx, o) => { takenAtStart = Object.keys(ctx.latest().rels).sort();
      if (mode === "throw") { const e = new Core.OpError("OFFLINE", "Couldn't reach the catalog."); throw e; }
      if (mode === "stop") { S.jobs.get(pl.id).stop = true; return { found: 0, checked: 0 }; }
      const list = emit.map(i => ({ t: tr(i), why: null })); if (list.length) await o.onBatch(list);
      if (skipDuring) { await mutate(pl.id, p => Core.skip(p, [tr(skipDuring).id])); await o.onBatch([{ t: tr(skipDuring), why: null }]); }
      return { found: list.length, checked: list.length }; };
    try { await startJob(pl.id, "recal"); } finally { Engines.Classic.generate = real; }
    const p = S.pls.get(pl.id), saved = (await DB.get("kv", "pl:" + pl.id)).value;
    return { pending: Core.idsIn(p, "PENDING").sort(), savedPending: Core.idsIn(saved, "PENDING").sort(), approved: Core.idsIn(p, "APPROVED"), rejected: Core.idsIn(p, "REJECTED"),
      takenAtStart, last: p.history.filter(e => e.type === "round").pop() || null, report: (S.reports.get(pl.id) || {}).text || "" };
  }, [emit, skipDuring || 0, mode || ""]);
  const id = i => "dz:" + (970000 + i);

  const a = await run([3, 6, 7]);
  say("after Recalibrate only the new round is waiting (3 came back in it, 4 and 5 are gone)", JSON.stringify(a.pending) === JSON.stringify([id(3), id(6), id(7)]) && JSON.stringify(a.savedPending) === JSON.stringify(a.pending), a);
  say("the approved and the rejected song stay as they were", JSON.stringify(a.approved) === JSON.stringify([id(1)]) && JSON.stringify(a.rejected) === JSON.stringify([id(2)]), a);
  say("the search started without the old suggestions counted as taken", JSON.stringify(a.takenAtStart) === JSON.stringify([id(1), id(2)]), a.takenAtStart);
  say("the history says how many were cleared, not which", a.last && a.last.cleared === 3 && !a.last.ids, a.last);
  say("the report says the new ones replace the earlier ones", /3 new recommendations added\. They replace the 3 earlier suggestions\./.test(a.report), a.report);

  const b = await run([]);
  say("a round that finds nothing still clears the old suggestions, and says so", !b.pending.length && /The 3 earlier suggestions were cleared; tap Recalibrate to try again\./.test(b.report), b);

  const d = await run([], 0, "throw");
  say("a round that fails (offline) puts the earlier suggestions back and says so", JSON.stringify(d.pending) === JSON.stringify([id(3), id(4), id(5)]) && JSON.stringify(d.savedPending) === JSON.stringify(d.pending) && /Your 3 earlier suggestions are still there\./.test(d.report), d);
  const e = await run([], 0, "stop");
  say("a round stopped before adding anything keeps the earlier suggestions", JSON.stringify(e.pending) === JSON.stringify([id(3), id(4), id(5)]) && /Stopped\. Nothing was added\. The 3 earlier suggestions were kept\./.test(e.report), e);

  const c = await run([6], 6);
  say("a song skipped while the round runs isn't offered again by the same round", !c.pending.length, c);
  out.push(errs.length ? "  errors: " + errs.slice(0, 3).join(" | ") : "  no page errors"); await browser.close(); console.log(out.join("\n"));
})();
