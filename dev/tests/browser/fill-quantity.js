// Random fill: how many (compendium O09, UX-NEW-01). With more than 5 open spots the sheet offers 5, 10, 25 (those under the open
// count) and all of them, all chosen first; the job asks the engine for the chosen number and adds no more than that. With 5 or fewer
// open spots it asks as before. The engine is stubbed: this checks the choice, not what fits.
const { launch } = require("./lib.js"); const B = process.env.URL || "http://localhost:8765/";
(async () => {
  const out = []; const say = (n, c, x) => out.push((c ? "ok   " : "FAIL ") + n + (c ? "" : "  " + JSON.stringify(x)));
  const { browser, page, errs } = await launch(); await page.goto(B); await page.waitForSelector(".pl, .empty", { timeout: 30000 });
  const mk = async (cap, pre = 0) => page.evaluate(async ([cap, pre]) => {
    const pl = Core.createPlaylist({ name: "Fill " + cap, method: "ARTISTS_AND_SONGS", direction: emptyDir(), capacity: cap, engine: { mode: "classic" } });
    if (pre) { const ts = Array.from({ length: pre }, (_, i) => ({ id: "dz:" + (820000 + i), t: "Kept " + i, a: "Kept Artist " + i, aid: [920000 + i], dur: 200 })); saveTracks(ts);
      Core.appendCandidates(pl, ts, { batchId: "pre" }, id => ts.find(t => t.id === id)); Core.approve(pl, ts.map(t => t.id)); }
    await DB.tx([{ store: "kv", key: "pl:" + pl.id, value: pl }]); S.pls.set(pl.id, pl); S.meta.order.push(pl.id); await saveMeta();
    window.__asked = []; Engines.Classic.fill = async (ctx, slots) => { window.__asked.push(slots);
      const k = window.__asked.length * 20; /* new songs on each call */
      return { picks: [], fresh: Array.from({ length: 12 }, (_, i) => ({ t: { id: "dz:" + (810000 + cap * 100 + k + i), t: "Fill " + (k + i), a: "Fill Artist " + (k + i), aid: [910000 + cap * 100 + k + i], dur: 200 }, why: "" })) }; };
    location.hash = "#/p/" + encodeURIComponent(pl.id); return pl.id; }, [cap, pre]);
  const sheetText = () => page.evaluate(() => (document.querySelector(".sheet") || {}).textContent || "");
  const approvedOf = id => page.evaluate(id => Core.counts(S.pls.get(id)).approved, id);
  const waitJob = id => page.waitForFunction(id => !S.jobs.has(id), id, { timeout: 15000 });
  /* 40 open spots: choices, all chosen first; pick 5 */
  const id = await mk(40); await page.waitForSelector(".songtools .yel", { timeout: 10000 }); await page.click(".songtools .yel"); await page.waitForSelector(".sheet .chip", { timeout: 5000 });
  const chips = await page.$$eval(".sheet .chip", b => b.map(x => [x.textContent, x.getAttribute("aria-pressed")]));
  say("with 40 open spots the sheet offers 5, 10, 25 and all 40, with all chosen first", JSON.stringify(chips) === JSON.stringify([["5", "false"], ["10", "false"], ["25", "false"], ["All 40", "true"]]), chips);
  await page.click('.sheet .chip[data-n="5"]');
  const okLabel = await page.$eval(".sheet .foot .yel", b => b.textContent);
  say("choosing 5 says so on the button", okLabel === "Fill 5 spots", okLabel);
  await page.click(".sheet .foot .yel"); await waitJob(id);
  const asked = await page.evaluate(() => window.__asked.slice()), got = await approvedOf(id);
  say("the engine is asked for 5 and no more than 5 are added (it offered 12)", JSON.stringify(asked) === "[5]" && got === 5, { asked, got });
  /* cancelling adds nothing */
  await page.click(".songtools .yel"); await page.waitForSelector(".sheet .chip", { timeout: 5000 }); await page.click(".sheet .foot .ghost");
  await page.waitForTimeout(300); say("Cancel adds nothing and runs nothing", (await approvedOf(id)) === 5 && (await page.evaluate(() => window.__asked.length)) === 1, await approvedOf(id));
  /* the default is every open spot */
  await page.click(".songtools .yel"); await page.waitForSelector(".sheet .chip", { timeout: 5000 }); await page.click(".sheet .foot .yel"); await waitJob(id);
  const asked2 = await page.evaluate(() => window.__asked.slice());
  say("left as it is, it fills every open spot (asks for 35, adds the 12 it got)", asked2[1] === 35 && (await approvedOf(id)) === 17, { asked2, got: await approvedOf(id) });
  /* 5 open spots: asked as before, no choices */
  const id5 = await mk(10, 5); await page.waitForSelector(".songtools .yel", { timeout: 10000 }); await page.click(".songtools .yel"); await page.waitForSelector(".sheet", { timeout: 5000 });
  const t5 = await sheetText(), n5 = await page.$$eval(".sheet .chip", b => b.length);
  say("with 5 open spots there's nothing to choose: it asks as before", n5 === 0 && /Random fill: 5 open spots\?/.test(t5), { n5, t5: t5.slice(0, 80) });
  await page.click(".sheet .foot .yel"); await waitJob(id5);
  say("…and fills all 5", (await approvedOf(id5)) === 10, await approvedOf(id5));
  out.push(errs.length ? "  errors: " + errs.slice(0, 3).join(" | ") : "  no page errors"); await browser.close();
  console.log(out.join("\n")); if (out.some(l => l.startsWith("FAIL")) || errs.length) process.exitCode = 1;
})();
