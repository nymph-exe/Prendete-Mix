// The assessment's sample button (audit of 12 Dec 2026, §15.4 item 4): two quick taps used to end on whichever lookup finished last,
// so the older song could replace the newer one. The last tap wins; Stop and leaving cancel lookups still on their way.
const { launch, URL: B } = require("./lib.js");
(async () => {
  const out = []; const say = (n, c, x) => out.push((c ? "ok   " : "FAIL ") + n + (c ? "" : "  " + JSON.stringify(x)));
  const { browser, page, errs } = await launch(); await page.goto(B); await page.waitForSelector(".pl, .empty", { timeout: 30000 });
  const r = await page.evaluate(async () => {
    const wait = ms => new Promise(res => setTimeout(res, ms)); HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
    const gate = {}; const real = Catalog.Deezer.track;
    Catalog.Deezer.track = id => new Promise(res => { gate[id] = () => res({ id: "dz:" + id, prev: "https://example.invalid/" + id + ".mp3" }); });
    const b1 = asPlayBtn({ dz: 101, t: "Song 1" }, "Play 1"), b2 = asPlayBtn({ dz: 202, t: "Song 2" }, "Play 2"); document.body.append(b1, b2);
    const a = asAudio(), res = {};
    b1.click(); await wait(10); b2.click(); await wait(10); gate[202](); await wait(30); gate[101](); await wait(30);
    res.twoTaps = { k: a.dataset.k, src: a.src };
    b1.click(); await wait(10); asStopAudio(); gate[101](); await wait(30); res.stopped = { k: a.dataset.k, src: a.src, paused: a.paused };
    const b3 = asPlayBtn({ dz: 303, t: "Song 3" }, "Play 3"); document.body.append(b3);
    b3.click(); await wait(10); asLeave(); gate[303](); await wait(30); res.left = { k: a.dataset.k, src: a.src };
    Catalog.Deezer.track = real; b1.remove(); b2.remove(); b3.remove(); return res; });
  say("two quick taps: the second song plays, even when the first lookup finishes last", r.twoTaps.k === "202" && /202\.mp3$/.test(r.twoTaps.src), r.twoTaps);
  say("Stop while a lookup is on its way: the late answer doesn't start a sample", !/101\.mp3$/.test(r.stopped.src) && r.stopped.k !== "101", r.stopped);
  say("leaving the assessment cancels a lookup on its way too", !/303\.mp3$/.test(r.left.src) && r.left.k !== "303", r.left);
  out.push(errs.length ? "  errors: " + errs.slice(0, 3).join(" | ") : "  no page errors"); await browser.close(); console.log(out.join("\n"));
})();
