// A ruled-out style with no named style ("something to dance to, no reggaeton"), end to end in the browser:
// - the songs' own listener tags are looked up (they used to be only when a style was also named, audit R2);
// - the run's report says how each added song was cleared;
// - reggaetón is decided by each song's own sound when its preview can be heard, and the run still finishes.
// Live data, so counts vary from run to run; the checks are on what must happen at all, not on numbers.
// Run: CHECKOUT=1 PLAYWRIGHT=… CHROME=… node dev/tests/browser/exclusion.js (or with a local server and URL)
const { launch, URL } = require("./lib.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
(async () => {
  const { browser, page, errs } = await launch();
  await page.goto(URL); await page.waitForSelector(".pl, .empty", { timeout: 60000 });
  const r = await page.evaluate(async () => {
    localStorage.removeItem("mixer.shadow"); const t0 = Date.now();
    if (!await Catalog.deezerReachable()) return { unavailable: "Deezer did not answer the catalog check." };
    const seeds = []; for (const [t, a] of [["Tití Me Preguntó", "Bad Bunny"], ["Mi Gente", "J Balvin"]]) { const x = await Catalog.Deezer.find(t, a).catch(() => null); if (x) seeds.push(x); }
    if (seeds.length !== 2) return { unavailable: "The live Deezer catalog could not supply both reference tracks." };
    await saveTracks(seeds); const d = emptyDir(); d.refs = seeds.map(t => t.id); d.text = "something to dance to, no reggaeton";
    await readInto({ dir: d, must: [], mustLocked: [] }, { mode: "classic" }, () => {});
    const pl = Core.createPlaylist({ name: "Exclusion check", method: "ARTISTS_AND_SONGS", direction: d, capacity: 20, engine: { mode: "classic" } });
    await DB.tx([{ store: "kv", key: "pl:" + pl.id, value: pl }]); S.pls.set(pl.id, pl); S.meta.order.push(pl.id); await saveMeta();
    await Promise.race([startJob(pl.id, "recalibrate"), new Promise(res => setTimeout(res, 300000))]);
    const T = Engines.traceOf(pl.id) || { counts: {}, added: [] }, why = Object.values(S.pls.get(pl.id).rels || {}).map(r => r.why || "");
    // Successful runs have a report on demand in the playlist menu.
    location.hash = "#/p/" + encodeURIComponent(pl.id) + "/recs";
    await new Promise(resolve => window.addEventListener("hashchange", resolve, { once: true }));
    document.querySelector('[aria-label="More for this playlist"]').click();
    [...document.querySelectorAll('[role="menuitem"]')].find(x => x.textContent === "Last run")?.click();
    return { counts: T.counts, added: T.added.length, secs: Math.round((Date.now() - t0) / 1000), rescued: why.filter(w => /doesn't sound like it/.test(w)).length,
      status: (document.body.innerText.match(/Against “no reggaeton”[^\n]*/) || [""])[0] };
  });
  if (r.unavailable) {
    console.log("UNAVAILABLE", r.unavailable);
    await browser.close();
    process.exitCode = 2;
    return;
  }
  const c = r.counts, n = k => Object.entries(c).filter(([key]) => key.startsWith(k)).reduce((a, [, v]) => a + v, 0);
  ok("the run added songs", r.added > 0, r.added);
  ok("the songs' own tags were looked up for a ruled-out style alone", (c["song tags: asked"] || 0) > 0, c);
  console.log("     song tags: asked", c["song tags: asked"], "matched", c["song tags: matched"], "enough to read", c["song tags: enough to read"] || 0,
    "| dropped for them", c["before checks: song tagged as the ruled-out style"] || 0, "| cleared only by them", c["ruled-out style: cleared only because its own tags don't name it"] || 0);
  ok("every added song is counted by how it was cleared", n("ruled-out style:") === r.added, [n("ruled-out style:"), r.added]);
  ok("the report says how songs were cleared", /cleared|checked by|not checked/.test(r.status), r.status);
  ok("songs were heard before being added", (c["ear: heard"] || 0) > 0 && typeof c["ear ms"] === "number", c);
  ok("some added songs were cleared by their own sound", (c["ruled-out style: cleared by how the song itself sounds"] || 0) > 0, c);
  ok("the report names the sound check", /how the song itself sounds/.test(r.status), r.status);
  ok("shadow mode stays off where the sound already decides", !n("shadow audio:"), c);
  console.log("     heard", c["ear: heard"] || 0, "| left out by their sound", c["before checks: song sounds like the ruled-out style"] || 0,
    "| artist read as reggaetón but song kept", r.rescued, "| not heard:", (c["ear: no preview"] || 0) + (c["ear: failed"] || 0) + (c["ear: over budget"] || 0),
    "| listening", Math.round((c["ear ms"] || 0) / 1000), "s of", r.secs, "s");
  ok("no page errors", !errs.length, errs.slice(0, 3));
  console.log(`\n${pass} passed, ${fail} failed`); await browser.close(); if (fail) process.exitCode = 1;
})().catch(e => { console.log("FAIL crashed", e && e.stack); process.exitCode = 1; });
