// Two tabs change different settings at the same moment: both changes must survive, and a list changed in both keeps both edits.
const { launch } = require("./lib.js"); const B = process.env.URL || "http://localhost:8765/";
(async () => {
  const { browser, ctx, page, errs, watch } = await launch(); const out = []; const say = (n, c, x) => out.push((c ? "ok   " : "FAIL ") + n + (c ? "" : "  " + JSON.stringify(x)));
  await page.goto(B); await page.waitForSelector(".pl, .empty", { timeout: 30000 });
  const p2 = await ctx.newPage(); watch(p2); await p2.goto(B); await p2.waitForSelector(".pl, .empty", { timeout: 30000 });
  const stored = () => page.evaluate(async () => (await DB.get("kv", "meta")).value);
  /* both tabs have taken in each other's last save (the next step starts from agreed settings) */
  const settle = async () => { for (let i = 0; i < 40; i++) { const [a, b, st] = await Promise.all([page.evaluate(() => JSON.stringify(S.meta)), p2.evaluate(() => JSON.stringify(S.meta)), stored()]);
    if (a === b && a === JSON.stringify(Object.assign({}, JSON.parse(a), st))) return true; await page.waitForTimeout(100); } return false; };
  /* a new browser: the first automatic save keeps every setting Settings needs, and Settings opens */
  await page.waitForTimeout(3000); await page.evaluate(() => { location.hash = "#/settings"; }); await page.waitForTimeout(500);
  const fresh = await page.evaluate(() => ({ keys: !!S.meta.keys && typeof S.meta.keys === "object", ai: !!S.meta.ai, view: !!document.querySelector("#view main, #view .wrap") }));
  say("a new browser keeps its settings through the first save, and Settings opens", fresh.keys && fresh.ai && fresh.view && !errs.some(e => /TypeError/.test(e)), { fresh, errs: errs.slice(0, 3) });
  await page.evaluate(() => { location.hash = "#/"; });
  /* each round: tab 1 changes the store country, tab 2 adds an artist to Never suggest, both save at once */
  const countries = ["mx", "es", "co", "ar", "cl", "pe", "us", "gb", "fr", "de"]; let lost = 0; const rounds = 20;
  for (let i = 0; i < rounds; i++) {
    const c = countries[i % countries.length], n = "Artist " + i;
    await Promise.all([page.evaluate(c => { S.meta.country = c; return saveMeta(); }, c), p2.evaluate(n => { S.meta.never.push(n); return saveMeta(); }, n)]);
    const m = await stored(); if (m.country !== c || !m.never.includes(n)) lost++;
  }
  say(`${rounds} simultaneous saves of different settings from two tabs: none lost`, lost === 0, { lost });
  /* the same list edited in both tabs: one adds, the other removes; both edits stick */
  await settle(); await page.evaluate(() => { S.meta.never.splice(0, S.meta.never.length, "Keep Me", "Drop Me"); return saveMeta(); }); await page.waitForTimeout(400);
  await settle(); await Promise.all([page.evaluate(() => { S.meta.never.push("Added Here"); return saveMeta(); }), p2.evaluate(() => { const i = S.meta.never.indexOf("Drop Me"); if (i >= 0) S.meta.never.splice(i, 1); return saveMeta(); })]);
  const nv = (await stored()).never.slice().sort();
  say("one tab adds and the other removes in the same list: both stick", JSON.stringify(nv) === JSON.stringify(["Added Here", "Keep Me"]), nv);
  /* the tabs end up agreeing with what's stored */
  await page.waitForTimeout(500); const [a, b, s] = await Promise.all([page.evaluate(() => S.meta.never.slice().sort()), p2.evaluate(() => S.meta.never.slice().sort()), stored()]);
  say("both tabs show what's stored", JSON.stringify(a) === JSON.stringify(s.never.slice().sort()) && JSON.stringify(b) === JSON.stringify(a), { a, b });
  /* a key removed in one tab while the other changes the country: the key stays removed */
  await page.evaluate(() => { S.meta.keys = Object.assign({}, S.meta.keys, { lastfm: "k-test" }); return saveMeta(); }); await page.waitForTimeout(400);
  await Promise.all([page.evaluate(() => { const k = Object.assign({}, S.meta.keys); delete k.lastfm; S.meta.keys = k; return saveMeta(); }), p2.evaluate(() => { S.meta.country = "jp"; return saveMeta(); })]);
  const k = await stored(); say("a key removed in one tab stays removed while the other saves", !("lastfm" in (k.keys || {})) && k.country === "jp", { keys: k.keys, country: k.country });
  /* entries keep their identity through a save (the ban editor finds them that way), and a change made during a save is kept */
  const same = await page.evaluate(async () => { S.meta.never.push({ name: "Linked Artist", dz: 123 }); await saveMeta(); const e = S.meta.never.find(x => x && x.name === "Linked Artist"); await saveMeta(); return S.meta.never.includes(e); });
  say("list entries stay the same objects across saves", same, same);
  /* the write is held back for a moment, and the change is made while the save is waiting on it */
  const during = await page.evaluate(async () => { const u = DB.update; DB.update = async (...a) => { await new Promise(r => setTimeout(r, 300)); return u(...a); };
    try { S.meta.country = "br"; const p = saveMeta(); await new Promise(r => setTimeout(r, 100)); S.meta.country = "mx"; await p; const here = S.meta.country; await saveMeta(); return [here, (await DB.get("kv", "meta")).value.country]; } finally { DB.update = u; } });
  say("a change made while a save is under way isn't lost", JSON.stringify(during) === '["mx","mx"]', during);
  /* settings nested deeper (a provider's memo beside its quota): each tab's change to a different part survives */
  await settle(); await page.evaluate(() => { S.meta.ai = Object.assign({}, S.meta.ai, { zprov: { memo: { m: 1 }, quota: { q: 1 } } }); return saveMeta(); }); await settle();
  await Promise.all([page.evaluate(() => { S.meta.ai.zprov.memo = { m: 2 }; return saveMeta(); }), p2.evaluate(() => { S.meta.ai.zprov.quota = { q: 2 }; return saveMeta(); })]);
  const z = (await stored()).ai.zprov; say("changes to different parts of a nested setting both survive", z && z.memo.m === 2 && z.quota.q === 2, z);
  /* a removal in one tab beats an edit inside the same thing in the other: a removed key stays removed while the other tab saves its
     memo, and an artist un-banned in one tab stays un-banned while the other links it; a key replaced whole in the other tab stays */
  await settle(); await page.evaluate(() => { S.meta.ai = Object.assign({}, S.meta.ai, { zprov: { key: "k-test", memo: { m: 1 } } }); S.meta.never.push("Unban Me"); return saveMeta(); }); await settle();
  await Promise.all([page.evaluate(() => { const ai = Object.assign({}, S.meta.ai); delete ai.zprov; S.meta.ai = ai; const i = S.meta.never.indexOf("Unban Me"); if (i >= 0) S.meta.never.splice(i, 1); return saveMeta(); }),
    p2.evaluate(() => { S.meta.ai.zprov.memo = { m: 9 }; const i = S.meta.never.indexOf("Unban Me"); if (i >= 0) S.meta.never.splice(i, 1, { name: "Unban Me", dz: 456 }); return saveMeta(); })]);
  const rm = await stored(); say("a key removed in one tab stays removed though the other saved its memo; an un-banned artist stays un-banned though the other linked it",
    !rm.ai.zprov && !rm.never.some(x => (x && x.name || x) === "Unban Me"), { zprov: rm.ai.zprov, never: rm.never });
  await settle(); await page.evaluate(() => { S.meta.ai = Object.assign({}, S.meta.ai, { zprov: { key: "k-test", memo: { m: 1 } } }); return saveMeta(); }); await settle();
  await Promise.all([page.evaluate(() => { const ai = Object.assign({}, S.meta.ai); delete ai.zprov; S.meta.ai = ai; return saveMeta(); }),
    p2.evaluate(() => { S.meta.ai.zprov = { key: "k-test2", memo: {} }; return saveMeta(); })]);
  const rp = (await stored()).ai.zprov; say("a key replaced whole in one tab while the other removed the old one: the new key stays (either order)", !!rp && rp.key === "k-test2", rp);
  /* without Web Locks (older browsers): the read, merge and write is one transaction, so simultaneous saves still lose nothing */
  await settle(); for (const pg of [page, p2]) await pg.evaluate(() => Object.defineProperty(navigator, "locks", { get: () => undefined, configurable: true }));
  let lost2 = 0;
  for (let i = 0; i < 20; i++) {
    const c = countries[i % countries.length], n = "Nolock " + i;
    await Promise.all([page.evaluate(c => { S.meta.country = c; return saveMeta(); }, c), p2.evaluate(n => { S.meta.never.push(n); return saveMeta(); }, n)]);
    const m = await stored(); if (m.country !== c || !m.never.includes(n)) lost2++;
  }
  say("20 simultaneous saves without Web Locks: none lost", lost2 === 0, { lost2 });
  console.log(out.join("\n")); console.log(errs.length ? errs.slice(0, 5).join("\n") : "no errors"); await browser.close();
})();
