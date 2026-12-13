// The player's queue follows the list (register PLAYER-NEW-01): next and previous skip songs that have left it (Skip, a new round), a
// playing song that is skipped hands over to the next one, and list rows and the selection bar offer Skip. Placeholder songs only.
const { launch, URL: B } = require("./lib.js");
(async () => {
  const out = []; const say = (n, c, x) => out.push((c ? "ok   " : "FAIL ") + n + (c ? "" : "  " + JSON.stringify(x)));
  const { browser, page, errs } = await launch(); await page.goto(B); await page.waitForSelector(".pl, .empty", { timeout: 30000 });
  const r = await page.evaluate(async () => {
    const wait = ms => new Promise(res => setTimeout(res, ms)); HTMLMediaElement.prototype.play = function () { Object.defineProperty(this, "paused", { value: false, configurable: true }); return Promise.resolve(); };
    HTMLMediaElement.prototype.pause = function () { Object.defineProperty(this, "paused", { value: true, configurable: true }); };
    sampleUrl = async t => "https://example.invalid/" + t.id + ".mp3";
    const tr = Array.from({ length: 5 }, (_, i) => ({ id: "dz:" + (990000 + i), t: "Song " + (i + 1), a: "Artist " + (i + 1), dur: 200, lang: { src: "title", main: "en", langs: ["en"] } }));
    const pl = Core.createPlaylist({ name: "Queue", method: "ARTISTS_AND_SONGS", direction: emptyDir(), capacity: 50, engine: { mode: "classic" } });
    await DB.tx([{ store: "kv", key: "pl:" + pl.id, value: pl }]); S.pls.set(pl.id, pl); S.meta.order.push(pl.id); await saveMeta();
    tr.forEach(t => S.tmp.set(t.id, t)); await mutate(pl.id, p => Core.appendCandidates(p, tr, { batchId: "b1" }, getTrack), { tracks: () => tr });
    location.hash = "#/p/" + encodeURIComponent(pl.id) + "/recs"; await wait(300); S.ui.view[pl.id] = Object.assign(S.ui.view[pl.id] || {}, { recView: "list" }); render(); await wait(200);
    const res = {}; Q["rec:" + pl.id] = tr.map(t => t.id); togglePlay(tr[0], "rec:" + pl.id, pl.id); await wait(100); res.first = P.k;
    await mutate(pl.id, p => Core.skip(p, [tr[1].id])); next(); await wait(100); res.afterNext = P.k;
    await mutate(pl.id, p => Core.skip(p, [tr[2].id])); await wait(150); res.afterSkipPlaying = P.k;
    prev(); await wait(100); res.afterPrev = P.k;
    res.rowSkip = !!document.querySelector(`.row[data-k="${tr[4].id}"] button[aria-label="Skip Song 5"]`);
    document.querySelector(`.row[data-k="${tr[4].id}"] button[aria-label="Skip Song 5"]`).click(); await wait(300); res.rowSkipped = !S.pls.get(pl.id).rels[tr[4].id];
    document.querySelector("button[aria-label='Select songs']").click(); await wait(100);
    const ck = document.querySelector(`.row[data-k="${tr[3].id}"] .ckb`); if (ck) ck.click(); await wait(100);
    const bb = [...document.querySelectorAll(".batch button")].find(b => /^Skip 1$/.test(b.textContent)); res.batchSkip = !!bb; if (bb) { bb.click(); await wait(300); }
    res.batchSkipped = !S.pls.get(pl.id).rels[tr[3].id];
    /* paused on a song that then leaves the list: Play starts the next one still in it (review, 13 Dec) */
    const tr2 = Array.from({ length: 3 }, (_, i) => ({ id: "dz:" + (990100 + i), t: "Song " + (11 + i), a: "Artist " + (11 + i), dur: 200, lang: { src: "title", main: "en", langs: ["en"] } }));
    tr2.forEach(t => S.tmp.set(t.id, t)); await mutate(pl.id, p => Core.appendCandidates(p, tr2, { batchId: "b2" }, getTrack), { tracks: () => tr2 }); await wait(200);
    Q["rec:" + pl.id] = tr2.map(t => t.id); togglePlay(tr2[0], "rec:" + pl.id, pl.id); await wait(100); A.pause(); await wait(50);
    await mutate(pl.id, p => Core.skip(p, [tr2[0].id])); await wait(150); res.pausedMoved = P.k; res.stillPaused = A.paused;
    $("#pplay").click(); await wait(150); res.playedAfter = P.k; res.playingAfter = !A.paused;
    res.ids = tr.map(t => t.id); res.ids2 = tr2.map(t => t.id); return res; });
  const id = i => r.ids[i - 1];
  say("next skips a song that was skipped from the list", r.first === id(1) && r.afterNext === id(3), r);
  say("skipping the song that's playing moves the player to the next one still waiting", r.afterSkipPlaying === id(4), r);
  say("previous doesn't go back to skipped songs", r.afterPrev === id(1), r);
  say("list rows have a Skip button that skips with no record", r.rowSkip && r.rowSkipped, r);
  say("paused on a song that leaves the list: the player moves to the next one, and Play plays that one", r.pausedMoved === r.ids2[1] && r.stillPaused && r.playedAfter === r.ids2[1] && r.playingAfter, r);
  say("the selection bar has Skip", r.batchSkip && r.batchSkipped, r);
  out.push(errs.length ? "  errors: " + errs.slice(0, 3).join(" | ") : "  no page errors"); await browser.close(); console.log(out.join("\n"));
})();
