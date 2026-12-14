// A run that comes up short while requests are failing says so, instead of reading as "nothing else fits".
const { launch, URL: B } = require("./lib.js");
(async () => {
  const out = []; const say = (n, c, x) => out.push((c ? "ok   " : "FAIL ") + n + (c ? "" : "  " + JSON.stringify(x)));
  const { browser, page, errs } = await launch(); await page.goto(B); await page.waitForSelector(".pl, .empty", { timeout: 30000 });
  const run = async blockDeezer => {
    /* Deezer down: the page's own look-ups fail, and so do the relay's (when the page names one), which the page then makes itself */
    const relay = await page.evaluate(() => { const m = document.querySelector('meta[name="mixer-relay"]'); return m && m.content ? m.content.replace(/\/+$/, "") + "/**" : null; });
    if (blockDeezer) { await page.route("https://api.deezer.com/**", r => r.abort()); if (relay) await page.route(relay, r => r.abort()); }
    else { await page.unroute("https://api.deezer.com/**").catch(() => {}); if (relay) await page.unroute(relay).catch(() => {}); }
    return page.evaluate(async () => {
      const pl = Core.createPlaylist({ name: "Short " + Math.random(), method: "ARTISTS_AND_SONGS", direction: emptyDir(), capacity: 50, engine: { mode: "classic" } });
      await DB.tx([{ store: "kv", key: "pl:" + pl.id, value: pl }]); S.pls.set(pl.id, pl); S.meta.order.push(pl.id); await saveMeta();
      const real = Engines.Classic.generate;
      /* a run that asks Deezer three times and finds nothing */
      Engines.Classic.generate = async () => { for (let i = 0; i < 3; i++) await Catalog.Deezer.top(424240 + i, 5).catch(() => null); return { found: 0, checked: 0 }; };
      await startJob(pl.id, "recalibrate"); Engines.Classic.generate = real;
      const r = S.reports.get(pl.id); return r ? (r.text || r.msg || JSON.stringify(r)) : document.body.textContent.slice(0, 400); });
  };
  const bad = await run(true);
  say("with Deezer failing, the report says requests failed and songs may have been missed", /failed during this run/.test(bad) && /may have been missed/.test(bad), bad);
  const good = await run(false);
  say("with nothing failing, the report doesn't mention failures", !/failed during this run/.test(good), good);
  out.push(errs.length ? "  errors: " + errs.slice(0, 3).join(" | ") : "  no page errors"); await browser.close(); console.log(out.join("\n"));
})();
