// Two tabs change the same playlist at the same moment: both changes must survive. Also: an old "Never suggest" list keeps every entry.
const { launch } = require("./lib.js"); const B = process.env.URL || "http://localhost:8765/";
(async () => {
  const { browser, ctx, page, errs, watch } = await launch(); const out = []; const say = (n, c, x) => out.push((c ? "ok   " : "FAIL ") + n + (c ? "" : "  " + JSON.stringify(x)));
  await page.goto(B); await page.waitForSelector(".pl, .empty", { timeout: 30000 });
  /* a playlist with 80 waiting songs */
  const id = await page.evaluate(async () => { const pl = Core.createPlaylist({ name: "Race", method: "ARTISTS_AND_SONGS", direction: emptyDir(), capacity: 100, engine: { mode: "classic" } });
    await DB.tx([{ store: "kv", key: "pl:" + pl.id, value: pl }]); S.pls.set(pl.id, pl); S.meta.order.push(pl.id); await saveMeta();
    const tr = Array.from({ length: 80 }, (_, i) => ({ id: "dz:" + (900000 + i), t: "Race " + i, a: "Racer " + i, dur: 200 })); tr.forEach(t => S.tmp.set(t.id, t));
    await mutate(pl.id, p => Core.appendCandidates(p, tr, { batchId: "b1" }, getTrack), { tracks: () => tr }); return pl.id; });
  const p2 = await ctx.newPage(); watch(p2); await p2.goto(B); await p2.waitForSelector(".pl, .empty", { timeout: 30000 });
  let lost = 0; const rounds = 20;
  for (let i = 0; i < rounds; i++) {
    const a = "dz:" + (900000 + 2 * i), b = "dz:" + (900000 + 2 * i + 1);
    const go = (pg, x) => pg.evaluate(async ([id, x]) => { try { await mutate(id, p => Core.approve(p, [x])); return "ok"; } catch (e) { return e.code || e.message; } }, [id, x]);
    await Promise.all([go(page, a), go(p2, b)]);
    const saved = await page.evaluate(async id => (await DB.get("kv", "pl:" + id)).value, id);
    if (!saved.order.includes(a) || !saved.order.includes(b)) lost++;
  }
  say(`${rounds} simultaneous approvals from two tabs: none lost`, lost === 0, { lost });
  /* without Web Locks (older browsers): each save reads, applies and writes in one transaction, so none is lost either */
  for (const pg of [page, p2]) await pg.evaluate(() => Object.defineProperty(navigator, "locks", { get: () => undefined, configurable: true }));
  let lost2 = 0;
  for (let i = 0; i < rounds; i++) {
    const a = "dz:" + (900040 + 2 * i), b = "dz:" + (900040 + 2 * i + 1);
    const go = (pg, x) => pg.evaluate(async ([id, x]) => { try { await mutate(id, p => Core.approve(p, [x])); return "ok"; } catch (e) { return e.code || e.message; } }, [id, x]);
    await Promise.all([go(page, a), go(p2, b)]);
    const saved = await page.evaluate(async id => (await DB.get("kv", "pl:" + id)).value, id);
    if (!saved.order.includes(a) || !saved.order.includes(b)) lost2++;
  }
  say(`${rounds} simultaneous approvals from two tabs without Web Locks: none lost`, lost2 === 0, { lost2 });
  for (const pg of [page, p2]) await pg.evaluate(() => { delete navigator.locks; });
  /* a run started before the direction changed in another tab can't save its songs (8 Dec audit: an edit that keeps the curation
     changed nothing a run checks, so its late results were saved into the new direction) */
  const was = await page.evaluate(id => { const pl = S.pls.get(id); return { epoch: pl.epoch, rev: pl.dirRev || 0 }; }, id);
  await p2.evaluate(async id => { await mutate(id, p => Core.editDirection(p, Object.assign({}, p.direction, { text: "a new direction" }))); }, id);
  const late = await page.evaluate(async ([id, st]) => { const tr = [{ id: "dz:900990", t: "Late 1", a: "Latecomer", dur: 200 }]; S.tmp.set(tr[0].id, tr[0]);
    try { await mutate(id, p => Core.appendCandidates(p, tr, { batchId: "b9" }, getTrack), { epoch: st.epoch, rev: st.rev, tracks: () => tr }); return "saved"; } catch (e) { return e.code; } }, [id, was]);
  const kept = await page.evaluate(async id => !!(await DB.get("kv", "pl:" + id)).value.rels["dz:900990"], id);
  say("a run started before another tab changed the direction can't save its songs", late === "STALE" && !kept, { late, kept });
  /* an old list from before artist IDs keeps all its entries */
  await page.evaluate(async () => { S.meta.never = ["Some Artist", "Otro Artista", "DaBaby"]; delete S.meta.bansV2; await saveMeta(); });
  await page.reload(); await page.waitForSelector(".pl, .empty", { timeout: 30000 }); await page.waitForTimeout(4500);
  const never = await page.evaluate(() => S.meta.never.map(e => (typeof e === "string" ? e : e.name)));
  say("an old Never-suggest list keeps every entry after the upgrade", ["Some Artist", "Otro Artista", "DaBaby"].every(n => never.some(x => x.toLowerCase() === n.toLowerCase())), never);
  console.log(out.join("\n")); console.log(errs.length ? errs.slice(0, 5).join("\n") : "no errors"); await browser.close();
})();
