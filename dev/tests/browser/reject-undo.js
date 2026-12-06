// The rejection note's undo arrow and its edges: the undo puts back exactly what the rejection changed, says only what happened,
// a failed save shows no note, the note never covers the header's or tab bar's buttons on narrow phones, a screen reader hears it,
// and focus comes back to the page after the reasons menu. Every song here is a placeholder ("Song 1" by "Artist 1").
const { launch } = require("./lib.js"); const B = process.env.URL || "http://localhost:8765/";
(async () => {
  const out = []; const say = (n, c, x) => out.push((c ? "ok   " : "FAIL ") + n + (c ? "" : "  " + JSON.stringify(x)));
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const { browser, page, errs } = await launch(); await page.goto(B); await page.waitForSelector(".pl, .empty", { timeout: 30000 });
  /* a playlist with 16 waiting songs; 1–14 approved as random fill, song 1 must-include */
  const id = await page.evaluate(async () => {
    const pl = Core.createPlaylist({ name: "Example_1", method: "ARTISTS_AND_SONGS", direction: emptyDir(), capacity: 50, engine: { mode: "classic" } });
    await DB.tx([{ store: "kv", key: "pl:" + pl.id, value: pl }]); S.pls.set(pl.id, pl); S.meta.order.push(pl.id); await saveMeta();
    const tr = Array.from({ length: 16 }, (_, i) => ({ id: "dz:" + (880000 + i), t: "Song " + (i + 1), a: "Artist " + (i + 1), dur: 200, lang: { src: "title", main: "en", langs: ["en"] } }));
    tr.forEach(t => S.tmp.set(t.id, t)); await mutate(pl.id, p => Core.appendCandidates(p, tr, { batchId: "b1" }, getTrack), { tracks: () => tr });
    await mutate(pl.id, p => { Core.approve(p, tr.slice(0, 14).map(t => t.id), Core.ORIGIN.FILL); p.rels[tr[0].id].mandatory = true; }); return pl.id; });
  const k = i => "dz:" + (880000 + i - 1);
  const go = async h => { await page.evaluate(h => { location.hash = h; }, h); await wait(300); };
  const rel = k => page.evaluate(async ([id, k]) => { const m = S.pls.get(id).rels[k], d = (await DB.get("kv", "pl:" + id)).value.rels[k];
    return { state: m.state, origin: m.origin || null, mandatory: !!m.mandatory, restoredAt: m.restoredAt || null, saved: d.state, savedMandatory: !!d.mandatory }; }, [id, k]);
  const order = () => page.evaluate(id => S.pls.get(id).order.slice(), id);
  const hist = () => page.evaluate(id => S.pls.get(id).history.map(e => e.type), id);
  await go("#/p/" + encodeURIComponent(id) + "/playlist");

  /* undo after removing approved songs: same places, same origin, must-include kept, one "undo" entry */
  const before = await order(), h0 = (await hist()).length;
  await page.evaluate(([id, ks]) => removeFlow(id, ks), [id, [k(1), k(5), k(9)]]); await page.waitForSelector("#rjnote:not([hidden])"); await page.click("#rjnote .rjundo"); await wait(500);
  const after = await order(), r1 = await rel(k(1)), r5 = await rel(k(5)), h1 = (await hist()).slice(h0), t1 = await page.textContent("#toast");
  say("undo after removing three songs puts each back in its place", JSON.stringify(after) === JSON.stringify(before), { before, after });
  say("undo keeps what the songs were: random fill stays random fill, must-include stays must-include", r1.state === "APPROVED" && r1.origin === "DELEGATED_RANDOM_FILL" && r1.mandatory && r1.savedMandatory && r5.origin === "DELEGATED_RANDOM_FILL" && !r5.mandatory, { r1, r5 });
  say("the history gets the removal and one undo, not a restore per song", JSON.stringify(h1) === '["reject","undo"]', h1);
  say("“Undone.” when everything was put back", /^Undone\.$/.test(t1.trim()), t1);

  /* undo of a waiting song: waiting again, not marked restored */
  await go("#/p/" + encodeURIComponent(id) + "/recs");
  await page.evaluate(([id, k]) => rejectFlow(id, [k]), [id, k(15)]); await page.waitForSelector("#rjnote:not([hidden])"); await page.click("#rjnote .rjundo"); await wait(500);
  const r15 = await rel(k(15)); say("undo of a recommendation leaves it waiting, not tagged as restored", r15.state === "PENDING" && r15.saved === "PENDING" && !r15.restoredAt, r15);

  /* the song was restored another way while the note showed: the undo says so instead of “Undone.” */
  await page.evaluate(([id, k]) => rejectFlow(id, [k]), [id, k(16)]); await page.waitForSelector("#rjnote:not([hidden])");
  await page.evaluate(([id, k]) => mutate(id, p => Core.restore(p, k, "PENDING")), [id, k(16)]); await page.click("#rjnote .rjundo"); await wait(500);
  const t2 = await page.textContent("#toast"); say("undo after the song was restored elsewhere says nothing was undone", /Nothing to undo/.test(t2), t2);

  /* a screen reader hears the note from a region that's always there */
  await page.evaluate(([id, k]) => rejectFlow(id, [k]), [id, k(16)]); await wait(300);
  const sr = await page.evaluate(() => { const r = document.querySelector("#rjsay"); return { text: r.textContent, live: r.getAttribute("aria-live"), hidden: r.hidden, inNote: !!document.querySelector("#rjnote[aria-live]") }; });
  say("the note is announced from a lasting live region (and only once)", /Song Rejected/.test(sr.text) && sr.live === "polite" && !sr.hidden && !sr.inNote, sr);

  /* focus returns to the page after the reasons menu closes */
  await page.click("#rjnote .tuw"); await page.waitForSelector("#sheets .sheet"); await page.keyboard.press("Escape"); await wait(200);
  const foc = await page.evaluate(() => document.activeElement && (document.activeElement.id || document.activeElement.tagName));
  say("closing the reasons menu leaves focus on the page, not nowhere", foc === "view", foc);
  await page.evaluate(([id, k]) => mutate(id, p => Core.restore(p, k, "PENDING")), [id, k(16)]);

  /* a rejection that can't be saved: no note (an older note goes away), and the failure is said */
  await page.evaluate(([id, k]) => rejectFlow(id, [k]), [id, k(15)]); await page.waitForSelector("#rjnote:not([hidden])");
  await page.evaluate(() => { window.__m = mutate; mutate = async () => { throw new Error("Couldn't save. Nothing was changed."); }; });
  await page.evaluate(([id, k]) => rejectFlow(id, [k]), [id, k(16)]); await wait(300);
  const fail = await page.evaluate(() => ({ note: !document.querySelector("#rjnote").hidden, toast: document.querySelector("#toast").textContent }));
  await page.evaluate(() => { mutate = window.__m; }); const r16 = await rel(k(16));
  say("a failed rejection shows no note, an older one goes away, and the error is shown", !fail.note && /Couldn't save/.test(fail.toast) && r16.state === "PENDING", { fail, r16 });

  /* narrow phones: the note's controls never sit over the header's or tab bar's buttons, for one song and for a batch */
  const clash = () => page.evaluate(() => { const ctl = [...document.querySelectorAll("#rjnote button")].map(b => b.getBoundingClientRect());
    const under = [...document.querySelectorAll("header.top button, header.top a, .tabsbar button, .tabsbar a")].map(b => b.getBoundingClientRect()).filter(r => r.width && r.height);
    const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom; return ctl.some(c => under.some(u => hit(c, u))); });
  const bad = [];
  for (const w of [320, 360, 375, 390]) {
    await page.setViewportSize({ width: w, height: 760 }); await go("#/p/" + encodeURIComponent(id) + "/playlist");
    for (const ks of [[k(2)], [k(2), k(3), k(4), k(6), k(7), k(8), k(10), k(11), k(12), k(13)]]) {
      await page.evaluate(([id, ks]) => removeFlow(id, ks), [id, ks]); await page.waitForSelector("#rjnote:not([hidden])"); if (await clash()) bad.push([w, ks.length]);
      await page.click("#rjnote .rjundo"); await wait(400);
    }
    await page.evaluate(() => window.scrollTo(0, 600)); await page.evaluate(([id, k]) => removeFlow(id, [k]), [id, k(2)]); await page.waitForSelector("#rjnote:not([hidden])");
    if (await clash()) bad.push([w, "scrolled"]); await page.click("#rjnote .rjundo"); await wait(400); await page.evaluate(() => window.scrollTo(0, 0));
  }
  say("at 320, 360, 375 and 390 px the note's controls never cover the header's or tab bar's buttons", bad.length === 0, bad);
  console.log(out.join("\n")); console.log(errs.length ? errs.slice(0, 5).join("\n") : "no errors"); await browser.close();
})();
