// The player judges a song's preview link by the link's own end (Deezer's end about 15 minutes after Deezer hands them out): a
// link that ended is asked for again before playing, even if the song got it only 20 minutes ago (it used to be trusted for 3 hours
// and played as an error first). Placeholder songs only; Deezer isn't asked (its look-up is stood in for).
const { launch, URL: B } = require("./lib.js");
(async () => {
  const out = []; const say = (n, c, x) => out.push((c ? "ok   " : "FAIL ") + n + (c ? "" : "  " + JSON.stringify(x)));
  const { browser, page, errs } = await launch(); await page.goto(B); await page.waitForSelector(".pl, .empty", { timeout: 30000 });
  const r = await page.evaluate(async () => {
    const link = (ms, id) => `https://cdnt-preview.dzcdn.net/api/1/1/a/${id}.mp3?hdnea=exp=${Math.round((Date.now() + ms) / 1000)}~acl=/x*~hmac=00`;
    const asked = []; Catalog.Deezer.track = async id => { asked.push(id); return { id: "dz:" + id, dz: id, t: "Song 1", a: "Artist 1", prev: link(15 * 60e3, id), prevAt: Date.now() }; };
    const ended = { id: "dz:880001", dz: 880001, t: "Song 1", a: "Artist 1", prev: link(-5 * 60e3, 880001), prevAt: Date.now() - 20 * 60e3 };
    const u1 = await sampleUrl(ended);
    const live = { id: "dz:880002", dz: 880002, t: "Song 2", a: "Artist 1", prev: link(10 * 60e3, 880002), prevAt: Date.now() - 5 * 60e3 };
    const n1 = asked.length, u2 = await sampleUrl(live);
    /* Deezer not answering: Apple Music's sample of the same song */
    Catalog.Deezer.track = async () => { throw new Error("network"); }; const apple = []; Catalog.ITunes.find = async (t, a) => { apple.push(t); return { id: "it:1", t, a, prev: "https://audio-ssl.itunes.apple.com/itunes-assets/x/y.m4a" }; };
    const ended2 = { id: "dz:880003", dz: 880003, t: "Song 3", a: "Artist 1", prev: link(-5 * 60e3, 880003), prevAt: Date.now() - 20 * 60e3 };
    const u3 = await sampleUrl(ended2);
    Catalog.ITunes.find = async () => null; let e4 = null; const u4 = await sampleUrl(Object.assign({}, ended2, { id: "dz:880004", dz: 880004 })).catch(e => (e4 = e, null));
    return { asked, n1, endedNew: u1 !== link(-5 * 60e3, 880001) && /exp=/.test(u1) && Catalog.prevLeft({ prev: u1 }) > 14 * 60e3, liveSame: u2 === live.prev, n2: asked.length, u3, apple, e4: !!e4 };
  });
  say("Deezer not answering: Apple Music's sample of the same song is played", /itunes\.apple\.com/.test(r.u3 || "") && r.apple.join() === "Song 3", { u3: r.u3, apple: r.apple });
  say("…and with no sample anywhere, it says it couldn't reach one (the ended link isn't played)", r.e4 === true, r.e4);
  say("a link that ended 5 minutes ago (song got it 20 minutes ago) is asked for again before playing", r.n1 === 1 && r.endedNew, r);
  say("a link with time left is played as it is", r.liveSame && r.n2 === 1, r);
  say("no page errors", !errs.length, errs);
  console.log(out.join("\n")); await browser.close(); process.exit(out.some(l => l.startsWith("FAIL")) ? 1 : 0);
})();
