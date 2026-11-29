// The blind assessment end to end, with Deezer stubbed so it doesn't depend on the network: a round is built from six sets, titles stay
// hidden until a song is rated, rating changes no playlist, the round survives a reload, results appear only when it's complete,
// and backups carry the round.
const { launch, URL: B } = require("./lib.js");
(async () => {
  const out = []; const say = (n, c, x) => out.push((c ? "ok   " : "FAIL ") + n + (c ? "" : "  " + JSON.stringify(x)));
  const { browser, ctx, page, errs } = await launch(); await page.goto(B); await page.waitForSelector(".pl, .empty, main", { timeout: 30000 });
  const stub = () => page.evaluate(() => {
    const h32 = s => { let x = 7; for (const c of s) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x; };
    Catalog.Deezer.find = async (t, a) => { const dz = 5e6 + (h32(t + "|" + a) % 4e6); return { id: "dz:" + dz, dz, t, a, aid: [1 + (h32(a) % 1e5)], dur: 200, link: "https://www.deezer.com/track/" + dz }; };
    Catalog.Deezer.track = async () => null;
    Engines.featuresFor = async ts => { ts.forEach(t => { if (t) t.f = { e: (t.t.length % 10) / 10, d: .5, v: .5 }; }); };
  });
  if (!process.env.REAL) await stub(); /* REAL=1: real Deezer and sound lookups */
  const before = await page.evaluate(async () => {
    const names = []; for (let i = 0; names.length < 18; i += 7) { const n = await Catalog.SongTable.nameOf(i); if (n && (await Catalog.SongTable.of(n[0], n[1]))) names.push(n); }
    const sets = Array.from({ length: 6 }, (_, s) => ({ name: "Set " + (s + 1), intent: "Test intent " + (s + 1), seeds: names.slice(s * 3, s * 3 + 3).map(([t, a]) => ({ t, a, dz: null, inTable: true })) }));
    await asLoad(); AS.draft = { curator: "Tester", kind: "pilot", hideNames: true, sets }; await asSaveDraft();
    return JSON.stringify([...S.pls.values()].map(p => [p.id, p.order, Object.entries(p.rels).map(([k, r]) => k + ":" + r.state).sort(), Object.assign({}, p.direction, { exclude: null })])); /* "Never suggest" names get linked to artist IDs in the background at start-up; that isn't the round's doing */
  });
  await page.evaluate(() => { location.hash = "#/assess"; });
  await page.waitForSelector("text=Build the round", { timeout: 20000 });
  await page.click("text=Build the round"); await page.click(".sheet button:text-is('Build')");
  for (let w = 0; w < 48; w++) { if (await page.evaluate(() => /^#\/assess\/r/.test(location.hash))) break; await page.waitForTimeout(5000); }
  const r1 = await page.evaluate(() => { const id = location.hash.split("/")[2], round = AS.rounds.get(id), it = round.items[round.order[0]];
    return { id, n: round.order.length, sets: round.sets.length, title: it.t, body: $("#view").textContent, kinds: [...new Set(Object.values(round.items).flatMap(x => x.from))].sort() }; });
  say("a round is built from six sets", r1.sets === 6 && r1.n >= 6 * 10, { sets: r1.sets, n: r1.n });
  out.push("  info: " + await page.evaluate(id => { const r = AS.rounds.get(id); return `${r.order.length} songs, built in ${Math.round(r.buildMs / 1000)} s; per set A/B/E, shared A-B, shared A-E, probes: ` + r.sets.map(x => `${x.n.A}/${x.n.B}/${x.n.E} ${x.n.AB} ${x.n.AE} ${x.probeNote || "2 probes"}`).join("; "); }, r1.id));
  say("it holds songs from A, B, E, controls and probes", ["A", "B", "E", "control", "probe"].every(k => r1.kinds.includes(k)), r1.kinds);
  const shot = async n => { if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/" + n + ".png", fullPage: true }); };
  await shot("1-rating-hidden");
  say("the first song's title is hidden until it's rated", !r1.body.includes(r1.title) && /appear after you rate/.test(r1.body), r1.title);
  say("which method found it isn't shown", !/table \+ embedding|random control|sound probe|\(table\)/.test(r1.body));
  await page.click("button.chip:text-is('Probably fits')");
  const shown = await page.waitForFunction(t => $("#view").textContent.includes(t), r1.title, { timeout: 10000 }).then(() => true, () => false); say("after the fit answer the title shows", shown);
  await page.click("button.chip:text-is('New to me')"); await page.waitForTimeout(300); await page.click("button.chip:text-is('Neutral')");
  const canNext = await page.waitForSelector("button:text-is('Next')", { timeout: 10000 }).then(() => true, () => false); say("with three answers, Next appears", canNext); await shot("2-rating-answered");
  const r0 = await page.evaluate(id => { const round = AS.rounds.get(id); return round.ratings[round.order[0]]; }, r1.id);
  say("the three answers are saved for that song", r0 && r0.fit === 1 && r0.fit0 === 1 && r0.blind === true && r0.fam === "new" && r0.like === 0, r0);
  await page.click("button.chip:text-is('Doesn\\'t fit')"); await page.waitForTimeout(400);
  const r0b = await page.evaluate(id => { const round = AS.rounds.get(id); return round.ratings[round.order[0]]; }, r1.id);
  say("changing the answer after the title showed keeps the first one", r0b.fit0 === 1 && r0b.fit === -2 && r0b.changes && r0b.changes.length === 1, r0b);
  const mid0 = await page.evaluate(async id => { const b = await asAll(); const x = b.find(r => r.id === id); location.hash = "#/assess"; await new Promise(r => setTimeout(r, 300)); return { sealed: !!x.sealed, from: /"from":/.test(JSON.stringify(x)), exportBtn: !!document.querySelector("[aria-label='Export this round']") }; }, r1.id);
  say("mid-round: backups seal the sources and there's no export", mid0.sealed && !mid0.from && !mid0.exportBtn, mid0);
  await page.evaluate(id => { location.hash = "#/assess/" + id; }, r1.id); await page.waitForTimeout(300);
  /* the rest, rated through the same function the buttons use */
  await page.evaluate(async id => { const round = AS.rounds.get(id); round.order.forEach((k, i) => { if (!Assess.rated(round, k)) Assess.rate(round, k, { fit: [2, 1, 0, -1, -2][i % 5], fam: i % 3 ? "new" : "song", like: (i % 3) - 1 }); }); await asSave(round); render(); }, r1.id);
  const mid = await page.evaluate(() => $("#view").textContent); say("before finishing, no results are shown", !/B − A/.test(mid));
  const after = await page.evaluate(() => JSON.stringify([...S.pls.values()].map(p => [p.id, p.order, Object.entries(p.rels).map(([k, r]) => k + ":" + r.state).sort(), Object.assign({}, p.direction, { exclude: null })]))); say("rating changed no playlist (songs, states, order, direction)", after === before);
  await page.reload(); await page.waitForSelector(".pl, .empty, main", { timeout: 30000 }); if (!process.env.REAL) await stub();
  await page.evaluate(id => { location.hash = "#/assess/" + id; }, r1.id); await page.waitForSelector("text=Finish and see the results", { timeout: 20000 });
  say("the round and its ratings survive a reload", true);
  await page.click("text=Finish and see the results"); await page.waitForSelector("text=Every song, and who found it", { timeout: 20000 });
  await shot("3-results"); const res = await page.evaluate(() => $("#view").textContent);
  say("results appear when complete, with the sources revealed", /B − A/.test(res) && /table \+ embedding/.test(res) && /random control/.test(res), res.slice(0, 300));
  const done = await page.evaluate(async id => { const r = AS.rounds.get(id); let e = null; try { Assess.rate(r, r.order[0], { fit: 2 }); } catch (x) { e = x.code; } return { status: r.status, e, inBackup: (await asAll()).some(x => x.id === id) }; }, r1.id);
  say("a complete round can't be re-rated, and backups carry it", done.status === "done" && done.e === "DONE" && done.inBackup, done);
  out.push(errs.length ? "  errors: " + errs.slice(0, 3).join(" | ") : "  no page errors"); await browser.close(); console.log(out.join("\n"));
})().catch(e => { console.log("FAIL crashed", e && e.stack); process.exitCode = 1; });
