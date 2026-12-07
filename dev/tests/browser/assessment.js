// The blind assessment end to end, with Deezer stubbed so it doesn't depend on the network. A v2 round with titles shown from the start
// is built from six sets in two sittings: no reveal step, enjoyment optional (skipped by default), every answer timed, sources sealed in
// storage and backups until every sitting is done, rating changes no playlist, the round survives a reload, and the results use v2's
// analysis. A v1 round (as the pilot was built) still opens with v1's screens and is analysed as registered.
const { launch, URL: B } = require("./lib.js");
(async () => {
  const out = []; const say = (n, c, x) => { out.push((c ? "ok   " : "FAIL ") + n + (c ? "" : "  " + JSON.stringify(x))); if (process.env.DEBUG) require("fs").writeSync(1, out[out.length - 1] + "\n"); };
  const { browser, ctx, page, errs } = await launch(); page.setDefaultTimeout(20000); await page.goto(B); await page.waitForSelector(".pl, .empty, main", { timeout: 30000 });
  const stub = () => page.evaluate(() => {
    const h32 = s => { let x = 7; for (const c of s) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x; };
    Catalog.Deezer.find = async (t, a) => { const dz = 5e6 + (h32(t + "|" + a) % 4e6); return { id: "dz:" + dz, dz, t, a, aid: [1 + (h32(a) % 1e5)], dur: 200, isrc: "TEST" + dz, cov: "https://cdn.example/cover/" + dz + ".jpg", prev: "https://cdn.example/p/" + dz + ".mp3", link: "https://www.deezer.com/track/" + dz }; };
    Catalog.Deezer.track = async () => null;
    Engines.featuresFor = async ts => { ts.forEach(t => { if (t) t.f = { e: (t.t.length % 10) / 10, d: .5, v: .5 }; }); };
  });
  if (!process.env.REAL) await stub(); /* REAL=1: real Deezer and sound lookups */
  const before = await page.evaluate(async () => {
    const names = []; for (let i = 0; names.length < 18; i += 7) { const n = await Catalog.SongTable.nameOf(i); if (n && (await Catalog.SongTable.of(n[0], n[1]))) names.push(n); }
    const sets = Array.from({ length: 6 }, (_, s) => ({ name: "Set " + (s + 1), intent: "Test intent " + (s + 1), seeds: names.slice(s * 3, s * 3 + 3).map(([t, a]) => ({ t, a, dz: null, inTable: true })) }));
    await asLoad(); AS.draft = { curator: "Tester", kind: "pilot", cond: null, sound: false, sittingSets: 3, sets }; await asSaveDraft();
    return JSON.stringify([...S.pls.values()].map(p => [p.id, p.order, Object.entries(p.rels).map(([k, r]) => k + ":" + r.state).sort(), Object.assign({}, p.direction, { exclude: null })]));
  });
  await page.evaluate(() => { location.hash = "#/assess"; });
  await page.waitForSelector("text=Build the round", { timeout: 20000 });
  const off = await page.evaluate(() => [...document.querySelectorAll("button")].find(b => b.textContent === "Build the round").disabled);
  say("a round can't be built before its blinding condition is chosen", off === true);
  await page.click("button.chip:text-is('Titles shown from the start')");
  await page.click("text=Build the round"); await page.click(".sheet button:text-is('Build')");
  for (let w = 0; w < 60; w++) { if (await page.evaluate(() => /^#\/assess\/r/.test(location.hash))) break; await page.waitForTimeout(3000); }
  const r1 = await page.evaluate(() => { const id = location.hash.split("/")[2], round = AS.rounds.get(id), it = round.items[round.order[0]];
    return { id, v: round.v, cond: round.cond, n: round.order.length, sets: round.sets.length, title: it.t, body: $("#view").textContent, sittings: round.sittings.map(x => x.length), sealed: !!round.sealed, from: /"from":/.test(JSON.stringify(round)),
      kinds: [...new Set(Object.values(round.items).map(x => x.sealed ? "sealed" : "open"))], build: round.build && round.sets.every(s => s.build && s.build.ms && s.build.ms.A != null && s.build.req.find), events: (round.build.parts[0].events || []).map(e => e.ev) }; });
  say("a v2 round is built from six sets, its condition stored", r1.v === 2 && r1.cond === "identity-visible" && r1.sets === 6 && r1.n >= 6 * 10, r1);
  say("it's kept with its sources sealed while it's rated", r1.sealed && !r1.from && r1.kinds.join() === "sealed", r1);
  say("two sittings of three sets", r1.sittings.join() === "3,3", r1.sittings);
  say("the build's timings and requests are stored per set, with the page's wake-lock record", r1.build && r1.events.some(e => /^wake/.test(e)), r1.events);
  out.push("  info: " + await page.evaluate(id => { const r = AS.rounds.get(id), b = Assess.buildSummary(r); return `${r.order.length} songs, built in ${Math.round(r.build.ms / 1000)} s; wake lock: ${b.wake}; per set A/B/E, shared A-B, shared A-E, probes: ` + r.sets.map(x => `${x.n.A}/${x.n.B}/${x.n.E} ${x.n.AB} ${x.n.AE} ${x.probeNote || "2 probes"}`).join("; "); }, r1.id));
  const shot = async n => { if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + "/" + n + ".png", fullPage: true }); };
  await shot("1-rating-visible");
  say("titles shown from the start: the first song's title and cover are there before any answer", r1.body.includes(r1.title) && await page.evaluate(() => !!$(".card .cov img, .card .cov .ph")), r1.title);
  say("…with no reveal step and no way to change what's shown", !/Show the title now|appear after/.test(r1.body));
  say("which method found it isn't shown", !/table \+ embedding|random control|sound probe|\(table\)/.test(r1.body));
  await page.click("button.chip:text-is('Probably fits')"); await page.waitForTimeout(300);
  const skip = await page.evaluate(() => { const b = [...document.querySelectorAll("button.chip")].find(x => x.textContent === "Skip"); return b && b.getAttribute("aria-pressed"); });
  say("enjoyment is optional, worded apart from fit, with Skip chosen by default", skip === "true" && await page.evaluate(() => /Apart from whether it fits: do you enjoy/.test($("#view").textContent)), skip);
  const noNext = await page.evaluate(() => !document.querySelector("button.btn") || ![...document.querySelectorAll("button")].some(b => b.textContent === "Next"));
  await page.click("button.chip:text-is('Both new to me')");
  const canNext = await page.waitForSelector("button:text-is('Next')", { timeout: 10000 }).then(() => true, () => false);
  say("Next needs the fit and whether you knew it, not enjoyment", noNext && canNext); await shot("2-rating-answered");
  const r0 = await page.evaluate(id => { const round = AS.rounds.get(id); return round.ratings[round.order[0]]; }, r1.id);
  say("the answers are saved with a time for each", r0 && r0.fit0 === 1 && r0.fam === "new" && r0.like == null && r0.log.length === 2 && r0.log.every(l => typeof l[2] === "number") && r0.seenAt > 0, r0);
  await page.click("button.chip:text-is('Doesn\\'t fit')"); await page.waitForTimeout(300);
  const r0b = await page.evaluate(id => { const round = AS.rounds.get(id); return round.ratings[round.order[0]]; }, r1.id);
  say("a changed answer keeps the first one", r0b.fit0 === 1 && r0b.fit === -2 && r0b.changes && r0b.changes.length === 1, r0b);
  await page.click("button:text-is('Next')"); await page.waitForTimeout(300);
  const dw = await page.evaluate(id => { const round = AS.rounds.get(id); return round.ratings[round.order[0]].dwell; }, r1.id);
  say("time on screen is recorded when you move on", dw > 0, dw);
  const mid0 = await page.evaluate(async id => { const b = await asAll(), x = b.find(r => r.id === id), raw = await DB.get("kv", "assess:" + id); location.hash = "#/assess"; await new Promise(r => setTimeout(r, 300));
    return { sealed: !!x.sealed, from: /"from":/.test(JSON.stringify(x)), stored: !!raw.value.sealed && !/"from":/.test(JSON.stringify(raw.value)), exportBtn: !!document.querySelector("[aria-label='Export this round']") }; }, r1.id);
  say("mid-round: storage and backups carry the sources sealed, and there's no export", mid0.sealed && !mid0.from && mid0.stored && !mid0.exportBtn, mid0);
  /* the first sitting, rated through the same function the buttons use, then the break */
  await page.evaluate(id => { location.hash = "#/assess/" + id; }, r1.id); await page.waitForTimeout(300);
  await page.evaluate(async id => { const round = AS.rounds.get(id), st = Assess.sitting(round); st.keys.forEach((k, i) => { if (!Assess.rated(round, k)) Assess.rate(round, k, { fit: [2, 1, 0, -1, -2][i % 5], fam: i % 3 ? "new" : "song" }); }); await asSave(round); AS.cur = { round: id, key: st.keys[st.keys.length - 1] }; render(); }, r1.id);
  const fin1 = await page.waitForSelector("button:text-is('Finish sitting 1')", { timeout: 5000 }).then(() => true, () => false); if (fin1) await page.click("button:text-is('Finish sitting 1')");
  const brk = await page.evaluate(() => $("#view").textContent);
  say("after the first sitting: a break, with everything saved", fin1 && /Sitting 1 of 2 done/.test(brk) && /Start sitting 2/.test(brk), brk.slice(0, 200));
  await page.click("button:text-is('Start sitting 2')"); await page.waitForTimeout(200);
  say("the second sitting starts where the first ended", /Sitting 2 of 2/.test(await page.evaluate(() => $("#view").textContent)));
  await page.evaluate(async id => { const round = AS.rounds.get(id); round.order.forEach((k, i) => { if (!Assess.rated(round, k)) Assess.rate(round, k, { fit: [2, 1, 0, -1, -2][i % 5], fam: i % 3 ? "new" : "song", like: i % 4 ? null : 1 }); }); await asSave(round); render(); }, r1.id);
  const mid = await page.evaluate(() => $("#view").textContent); say("before finishing, no results are shown", !/B − A/.test(mid));
  const after = await page.evaluate(() => JSON.stringify([...S.pls.values()].map(p => [p.id, p.order, Object.entries(p.rels).map(([k, r]) => k + ":" + r.state).sort(), Object.assign({}, p.direction, { exclude: null })]))); say("rating changed no playlist (songs, states, order, direction)", after === before);
  await page.reload(); await page.waitForSelector(".pl, .empty, main", { timeout: 30000 }); if (!process.env.REAL) await stub();
  await page.evaluate(id => { location.hash = "#/assess/" + id; }, r1.id); await page.waitForSelector("text=Finish and see the results", { timeout: 20000 });
  say("the round and its answers survive a reload", true);
  await page.click("text=Finish and see the results"); await page.waitForSelector("text=Every song, and who found it", { timeout: 20000 });
  await shot("3-results"); const res = await page.evaluate(() => $("#view").textContent);
  say("results appear when complete, with the sources revealed and v2's analysis named", /B − A/.test(res) && /table \+ embedding/.test(res) && /random control/.test(res) && /t interval/.test(res) && /sign-flip/.test(res) && /Build:/.test(res), res.slice(0, 400));
  say("the results say whether a list had no eligible song in a set", /Every list had eligible songs in every set|no eligible song/.test(res));
  const done = await page.evaluate(async id => { const r = AS.rounds.get(id); let e = null; try { Assess.rate(r, r.order[0], { fit: 2 }); } catch (x) { e = x.code; } const ex = Assess.exportOf(r);
    return { status: r.status, e, inBackup: (await asAll()).some(x => x.id === id), summary: !!(ex.summary && ex.summary.groups.new.EA && ex.summary.build && "noEligible" in ex.summary) }; }, r1.id);
  say("a complete round can't be re-rated; the export carries the analysis summary; backups carry it", done.status === "done" && done.e === "DONE" && done.inBackup && done.summary, done);
  /* a v1 round, built and kept as the pilot was: v1's screens and v1's analysis */
  const v1 = await page.evaluate(async () => {
    const names = []; for (let i = 3; names.length < 18; i += 11) { const n = await Catalog.SongTable.nameOf(i); if (n && (await Catalog.SongTable.of(n[0], n[1]))) names.push(n); }
    const sets = Array.from({ length: 6 }, (_, s) => ({ name: "Old " + (s + 1), intent: "Old intent " + (s + 1), seeds: names.slice(s * 3, s * 3 + 3).map(([t, a]) => ({ t, a, dz: null })) }));
    const round = await Assess.buildRound(sets, { v: 1, kind: "pilot", hideNames: true, seed: 99, features: asFeatures, featSim: Engines.featSim }); await asSave(round); location.hash = "#/assess/" + round.id;
    await new Promise(r => setTimeout(r, 400)); const raw = await DB.get("kv", "assess:" + round.id);
    return { id: round.id, v: round.v, keys: Object.keys(round).sort().join(), body: $("#view").textContent, storedOpen: !raw.value.sealed && /"from":/.test(JSON.stringify(raw.value)) }; });
  say("a v1 round keeps v1's form and is stored as v1 stored it", v1.v === 1 && !/cond|build|sittings/.test(v1.keys) && v1.storedOpen, v1.keys);
  say("a v1 round opens with v1's screen (title hidden, 'Show the title now' as it was)", /Show the title now/.test(v1.body) && /appear after you rate/.test(v1.body), v1.body.slice(0, 300));
  await page.click("button.chip:text-is('Probably fits')"); await page.waitForTimeout(200); await page.click("button.chip:text-is('New to me')"); await page.waitForTimeout(200);
  const v1wait = await page.evaluate(() => /Answer the three questions/.test($("#view").textContent)); await page.click("button.chip:text-is('Neutral')");
  const v1next = await page.waitForSelector("button:text-is('Next')", { timeout: 5000 }).then(() => true, () => false);
  say("…with v1's three required answers", v1wait && v1next);
  const v1r = await page.evaluate(async id => { const round = AS.rounds.get(id); round.order.forEach((k, i) => { if (!Assess.rated(round, k)) Assess.rate(round, k, { fit: [2, 1, -1, -2][i % 4], fam: "new", like: 0 }); }); Assess.finish(round); await asSave(round); render(); await new Promise(r => setTimeout(r, 300));
    return { body: $("#view").textContent, a: Assess.analyze(round).method }; }, v1.id);
  say("a v1 round's results are labelled as registered (exact sign-flip, bootstrap interval)", /bootstrap interval/.test(v1r.body) && /as registered/.test(v1r.body) && v1r.a.registered === true && !/t interval/.test(v1r.body), v1r.a);
  /* a backup holding a v2 round still being rated, its sources open (as an older copy might): restored, it's kept sealed */
  const rid = await page.evaluate(async () => {
    const names = []; for (let i = 5; names.length < 18; i += 13) { const n = await Catalog.SongTable.nameOf(i); if (n && (await Catalog.SongTable.of(n[0], n[1]))) names.push(n); }
    const sets = Array.from({ length: 6 }, (_, s) => ({ name: "Kept " + (s + 1), intent: "Kept intent " + (s + 1), seeds: names.slice(s * 3, s * 3 + 3).map(([t, a]) => ({ t, a, dz: null })) }));
    const round = await Assess.buildRound(sets, { cond: "identity-hidden", features: asFeatures, featSim: Engines.featSim });
    const data = { app: "prendete-mix", v: 3, at: Date.now(), meta: {}, playlists: [], snaps: [], tracks: [], assess: [round] };
    restoreBackup(new File([JSON.stringify(data)], "backup.json")); return round.id; });
  await page.click(".sheet button:text-is('Replace with backup')"); await page.waitForTimeout(1500); await page.waitForSelector(".pl, .empty, main", { timeout: 30000 });
  const kept = await page.evaluate(async id => { const raw = await DB.get("kv", "assess:" + id); return raw.found ? { sealed: !!raw.value.sealed, from: /"from":/.test(JSON.stringify(raw.value)), ok: Assess.isRound(raw.value) } : null; }, rid);
  say("a v2 round restored from a backup mid-round is kept with its sources sealed", kept && kept.sealed && !kept.from && kept.ok, kept);
  out.push(errs.length ? "  errors: " + errs.slice(0, 3).join(" | ") : "  no page errors"); await browser.close(); console.log(out.join("\n"));
})().catch(e => { console.log("FAIL crashed", e && e.stack); process.exit(1); }); /* exit: an open browser would keep the run going */
