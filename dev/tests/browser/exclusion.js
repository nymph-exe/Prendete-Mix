// A ruled-out style with no named style ("something to dance to, no reggaeton"), end to end in the browser:
// - the songs' own listener tags are looked up (they used to be only when a style was also named, audit R2);
// - the run's report says how each added song was cleared;
// - shadow mode, when on, listens and logs, and the run still finishes.
// Live data, so counts vary from run to run; the checks are on what must happen at all, not on numbers.
// Run: CHECKOUT=1 PLAYWRIGHT=… CHROME=… node dev/tests/browser/exclusion.js (or with a local server and URL)
const { launch, URL } = require("./lib.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
(async () => {
  const { browser, page, errs } = await launch();
  await page.goto(URL); await page.waitForSelector(".pl, .empty", { timeout: 60000 });
  const r = await page.evaluate(async () => {
    localStorage.setItem("mixer.shadow", "1");
    const seeds = []; for (const [t, a] of [["Tití Me Preguntó", "Bad Bunny"], ["Mi Gente", "J Balvin"]]) { const x = await Catalog.Deezer.find(t, a); if (x) seeds.push(x); }
    await saveTracks(seeds); const d = emptyDir(); d.refs = seeds.map(t => t.id); d.text = "something to dance to, no reggaeton";
    await readInto({ dir: d, must: [], mustLocked: [] }, { mode: "classic" }, () => {});
    const pl = Core.createPlaylist({ name: "Exclusion check", method: "ARTISTS_AND_SONGS", direction: d, capacity: 20, engine: { mode: "classic" } });
    await DB.tx([{ store: "kv", key: "pl:" + pl.id, value: pl }]); S.pls.set(pl.id, pl); S.meta.order.push(pl.id); await saveMeta();
    await Promise.race([startJob(pl.id, "recalibrate"), new Promise(res => setTimeout(res, 300000))]);
    for (let i = 0; i < 60; i++) { const T = Engines.traceOf(pl.id); if (T && T.counts["shadow audio ms"] != null) break; await new Promise(res => setTimeout(res, 2000)); }
    const T = Engines.traceOf(pl.id) || { counts: {}, added: [] };
    return { counts: T.counts, added: T.added.length, status: (document.body.innerText.match(/Against “no reggaeton”[^\n]*/) || [""])[0] };
  });
  const c = r.counts, n = k => Object.entries(c).filter(([key]) => key.startsWith(k)).reduce((a, [, v]) => a + v, 0);
  ok("the run added songs", r.added > 0, r.added);
  ok("the songs' own tags were looked up for a ruled-out style alone", (c["song tags: asked"] || 0) > 0, c);
  console.log("     song tags: asked", c["song tags: asked"], "matched", c["song tags: matched"], "enough to read", c["song tags: enough to read"] || 0,
    "| dropped for them", c["before checks: song tagged as the ruled-out style"] || 0, "| cleared only by them", c["ruled-out style: cleared only because its own tags don't name it"] || 0);
  ok("every added song is counted by how it was cleared", n("ruled-out style:") === r.added, [n("ruled-out style:"), r.added]);
  ok("the report says how songs were cleared", /cleared|not checked/.test(r.status), r.status);
  ok("shadow mode listened and logged", n("shadow audio:") > 0 && typeof c["shadow audio ms"] === "number", c);
  ok("no page errors", !errs.length, errs.slice(0, 3));
  console.log(`\n${pass} passed, ${fail} failed`); await browser.close(); if (fail) process.exitCode = 1;
})().catch(e => { console.log("FAIL crashed", e && e.stack); process.exitCode = 1; });
