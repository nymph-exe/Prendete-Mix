// A round with titles hidden until the first answer (Deezer stubbed): before the fit answer and the recognition answer, no song of the
// round shows its title, artist, cover, Deezer link or Deezer number anywhere a person could see it: the page (every node and attribute
// added at any time, kept by a watcher from before the round was built), the accessibility tree, the document title and the media
// session. There is no way round it per song. Once both answers are in, the song shows, and a changed answer is kept apart.
const { launch, URL: B } = require("./lib.js");
(async () => {
  const out = []; const say = (n, c, x) => out.push((c ? "ok   " : "FAIL ") + n + (c ? "" : "  " + JSON.stringify(x).slice(0, 600)));
  const { browser, page, errs } = await launch(); page.setDefaultTimeout(20000); await page.goto(B); await page.waitForSelector(".pl, .empty, main", { timeout: 30000 });
  /* the sample's address: Deezer's answer to the worker, stubbed here (counted, to show which way the request went) */
  let routed = 0; await page.route("https://api.deezer.com/track/**", r => { routed++; const id = (/track\/(\d+)/.exec(r.request().url()) || [])[1];
    r.fulfill({ status: 200, contentType: "text/javascript", body: `cb(${JSON.stringify({ id: +id, title: "x", preview: "https://cdn.example/p/" + id + ".mp3" })})` }); });
  await page.route("https://cdn.example/**", r => r.fulfill({ status: 404, body: "" }));
  await page.evaluate(() => {
    const h32 = s => { let x = 7; for (const c of s) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x; };
    Catalog.Deezer.find = async (t, a) => { const dz = 5e6 + (h32(t + "|" + a) % 4e6); return { id: "dz:" + dz, dz, t: t + " TTL" + dz, a: a + " ART" + dz, dur: 200, isrc: "TEST" + dz, cov: "https://cdn.example/cover/" + dz + ".jpg", prev: "https://cdn.example/p/" + dz + ".mp3", link: "https://www.deezer.com/track/" + dz }; };
    Catalog.Deezer.track = async () => null;
    Engines.featuresFor = async ts => { ts.forEach(t => { if (t) t.f = { e: (t.t.length % 10) / 10, d: .5, v: .5 }; }); };
    /* every node added and every attribute set from now on, as text */
    window.__seen = []; const keep = n => { if (n.nodeType === 1) window.__seen.push(n.outerHTML); else if (n.nodeType === 3) window.__seen.push(n.textContent); };
    new MutationObserver(ms => { for (const m of ms) { m.addedNodes.forEach(keep); if (m.type === "attributes") window.__seen.push(m.attributeName + "=" + m.target.getAttribute(m.attributeName)); if (m.type === "characterData") window.__seen.push(m.target.textContent); } })
      .observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  });
  await page.evaluate(async () => {
    const names = []; for (let i = 0; names.length < 18; i += 7) { const n = await Catalog.SongTable.nameOf(i); if (n && (await Catalog.SongTable.of(n[0], n[1]))) names.push(n); }
    const sets = Array.from({ length: 6 }, (_, s) => ({ name: "Set " + (s + 1), intent: "Test intent " + (s + 1), seeds: names.slice(s * 3, s * 3 + 3).map(([t, a]) => ({ t, a, dz: null, inTable: true })) }));
    await asLoad(); AS.draft = { curator: "Tester", kind: "confirmatory", cond: null, sound: false, sittingSets: 6, sets }; await asSaveDraft(); location.hash = "#/assess";
  });
  await page.waitForSelector("text=Build the round");
  await page.click("button.chip:text-is('Titles hidden until your first answer')");
  await page.click("text=Build the round"); await page.click(".sheet button:text-is('Build')");
  for (let w = 0; w < 60; w++) { if (await page.evaluate(() => /^#\/assess\/r/.test(location.hash))) break; await page.waitForTimeout(2000); }
  await page.waitForTimeout(300);
  /* what would give a song away: its title and artist (marked by the stub with a token of its own, so a common word elsewhere on the
     page can't be mistaken for one), its cover, its link and its Deezer number */
  const ids = await page.evaluate(() => { const round = AS.rounds.get(location.hash.split("/")[2]);
    const songs = Object.values(round.items).map(it => ({ key: it.key, strs: [(/TTL\d+/.exec(it.t) || [])[0], (/ART\d+/.exec(it.a) || [])[0], it.cov, it.link, String(it.dz), "deezer.com/track/" + it.dz].filter(Boolean) }));
    return { id: round.id, cond: round.cond, first: round.order[0], songs, firstStrs: songs.find(s => s.key === round.order[0]).strs }; });
  say("the round is built with titles hidden, for the whole round", ids.cond === "identity-hidden");
  const cdp = await page.context().newCDPSession(page);
  const look = async () => { const ax = await cdp.send("Accessibility.getFullAXTree"); const axText = ax.nodes.map(n => [n.name, n.value, n.description].map(v => (v && v.value != null ? String(v.value) : "")).join(" ")).join("\n");
    const pg = await page.evaluate(() => ({ html: document.documentElement.outerHTML, seen: window.__seen.join("\n"), title: document.title, media: navigator.mediaSession && navigator.mediaSession.metadata ? [navigator.mediaSession.metadata.title, navigator.mediaSession.metadata.artist, navigator.mediaSession.metadata.album].join(" | ") : "", text: $("#view").textContent }));
    return Object.assign(pg, { ax: axText }); };
  const leaks = (v, strs) => { const where = { page: v.html, "added at any time": v.seen, "accessibility tree": v.ax, "document title": v.title, "media session": v.media }; const hit = [];
    /* whole tokens only */
    const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), has = (txt, x) => new RegExp("(^|[^\\p{L}\\p{N}])" + esc(x) + "($|[^\\p{L}\\p{N}])", "u").test(txt);
    for (const s of strs) for (const [w, txt] of Object.entries(where)) if (has(txt, s)) hit.push([w, s]); return hit; };
  const all = ids.songs.flatMap(s => s.strs);
  let v = await look();
  say("before any answer: no song's title, artist, cover, link or Deezer number in the page, its history, the accessibility tree, the title or the media session", !leaks(v, all).length, leaks(v, all));
  say("…no way to show it early (no 'show the title' control, no Deezer link, no cover)", !/Show the title now|Open the full song/i.test(v.text) && await page.evaluate(() => !document.querySelector("#view a[href*='deezer'], #view .card .cov")), v.text.slice(0, 300));
  /* playing the sample: its address is read in a worker, so the song's Deezer number never enters the page */
  await page.click("button[aria-label='Play the sample']"); await page.waitForTimeout(1500);
  v = await look();
  say("playing the sample puts nothing identifying in the page (the request is made from a worker)", !leaks(v, all).length && !/api\.deezer\.com\/track/.test(v.seen), [leaks(v, all), routed]);
  out.push(`  info: sample requests answered by the stub: ${routed}; media session: "${v.media}"; document title: "${v.title}"`);
  const pre = await page.evaluate(() => { const round = AS.rounds.get(location.hash.split("/")[2]), k = round.order[0]; const r = {};
    try { Assess.measure(round, k, { opened: Date.now() }); r.open = "allowed"; } catch (e) { r.open = e.code; } try { Assess.rate(round, k, { fam: "new" }); r.fam = "allowed"; } catch (e) { r.fam = e.code; } return r; });
  say("no per-song bypass: the full song can't be opened, and 'did you know it' can't be answered, before the answers", pre.open === "HIDDEN" && pre.fam === "HIDDEN", pre);
  await page.click("button.chip:text-is('Probably fits')"); await page.waitForTimeout(300);
  v = await look();
  say("after the fit answer alone, still hidden (whether you recognised it comes first)", !leaks(v, ids.firstStrs).length && /recognise/.test(v.text), leaks(v, ids.firstStrs));
  await page.click("button.chip:text-is('No')"); await page.waitForTimeout(400);
  v = await look();
  const first = ids.songs.find(s => s.key === ids.first);
  say("with both answers in, the song shows: title, artist, cover and Deezer link", v.text.includes(first.strs[0]) && await page.evaluate(() => !!document.querySelector("#view .card .cov") && !!document.querySelector("#view a[href*='deezer.com/track']")), first.strs[0]);
  const others = ids.songs.filter(s => s.strs[4] !== first.strs[4]).flatMap(s => s.strs); /* the same recording can be in another set too */
  say("…and no other song of the round", !leaks(v, others).length, leaks(v, others));
  await page.click("[role=group][aria-label^='Now that you can see'] button.chip:text-is('Fits well')"); await page.waitForTimeout(300);
  const r0 = await page.evaluate(() => { const round = AS.rounds.get(location.hash.split("/")[2]); return round.ratings[round.order[0]]; });
  say("an answer given once the title shows is kept apart; the first answer counts", r0.fit0 === 1 && r0.fit === 2 && r0.rec === "no" && r0.revealAt >= r0.fitAt && r0.changes.length === 1 && r0.changes[0].afterReveal === true, r0);
  await page.click("button.chip:text-is('Both new to me')");
  say("then 'did you know it before', and Next", await page.waitForSelector("button:text-is('Next')", { timeout: 5000 }).then(() => true, () => false));
  /* the rest, through the same function the buttons use */
  const res = await page.evaluate(async () => { const round = AS.rounds.get(location.hash.split("/")[2]);
    round.order.forEach((k, i) => { if (!Assess.rated(round, k)) { Assess.rate(round, k, { fit: [2, 1, -1, -2][i % 4], rec: i % 7 ? "no" : "yes" }); Assess.rate(round, k, { fam: i % 3 ? "new" : "artist" }); if (i % 5 === 0) Assess.rate(round, k, { fit: 2 }); } });
    await asSave(round); render(); await new Promise(r => setTimeout(r, 300)); const b = [...document.querySelectorAll("button")].find(x => x.textContent === "Finish and see the results"); b.click(); await new Promise(r => setTimeout(r, 600)); return $("#view").textContent; });
  say("results: the main result from first answers, and the answers given with the title showing kept apart", /main result/.test(res) && /With the title showing/.test(res) && /kept apart, not combined/.test(res), res.slice(0, 500));
  out.push(errs.length ? "  errors: " + errs.slice(0, 3).join(" | ") : "  no page errors"); await browser.close(); console.log(out.join("\n"));
})().catch(e => { console.log("FAIL crashed", e && e.stack); process.exit(1); }); /* exit: an open browser would keep the run going */
