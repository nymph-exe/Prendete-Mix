// The real playlist UI and IndexedDB, with a deterministic catalog (no account or network).
const { launch, URL } = require("./lib.js");
const assert = require("node:assert/strict");
(async () => {
  const { browser, page, errs } = await launch();
  try {
    page.setDefaultTimeout(8000);
    await page.route("https://**", r => r.request().url().startsWith(URL) ? r.fallback() : r.abort());
    await page.goto(URL); await page.waitForSelector(".pl, .empty");
    const id = await page.evaluate(async () => {
      const d = emptyDir(); d.exclude.songs = ["it:6"];
      const p = Core.createPlaylist({ name: "Manual picks", direction: d, capacity: 10 });
      const songs = Array.from({ length: 12 }, (_, i) => ({ id: "it:" + i, t: "Title " + i, a: "Artist " + i, y: 2026, dur: 210 }));
      const saved = songs.slice(1, 4).concat(songs.slice(6));
      saveTracks(saved); Core.appendCandidates(p, saved.slice(0, 3), {}, getTrack);
      Core.approve(p, ["it:1"]); Core.reject(p, ["it:3"]); Core.addMandatory(p, songs.slice(7).map(t => t.id), getTrack);
      await DB.tx([{ store: "kv", key: "pl:" + p.id, value: p }]); S.pls.set(p.id, p); S.meta.order.push(p.id); await saveMeta();
      Catalog.searchAll = async q => {
        if (q === "slow") return new Promise(resolve => { window.finishSlow = () => resolve({ tracks: [songs[11]] }); });
        if (q === "offline") throw new Error("offline");
        if (q === "empty") return { tracks: [] };
        return { tracks: songs.slice(0, 7).map(t => t.id === "it:2" ? { ...t, id: "dz:22" } : t) };
      };
      location.hash = "#/p/" + p.id; return p.id;
    });
    const sheet = page.locator(".addsongs"), input = sheet.locator("input");
    const search = async q => { await input.fill(q); await input.press("Enter"); };
    const button = k => sheet.locator('[data-k="' + k + '"] .btn');
    const add = async k => {
      await button(k).click();
      await page.waitForFunction(k => document.querySelector('.addsongs [data-k="' + k + '"] .btn')?.textContent === "Added", k);
    };
    await page.getByRole("button", { name: "Add songs", exact: true }).click();
    await search("offline"); await sheet.getByText(/Couldn't reach/).waitFor();
    await search("empty"); await sheet.getByText(/No songs found/).waitFor();
    await search("slow"); await page.waitForFunction(() => !!window.finishSlow);
    await search("Artist"); await button("it:0").waitFor(); await page.evaluate(() => window.finishSlow());
    assert.equal(await sheet.locator(".res").count(), 7);
    assert.ok(await button("it:1").isDisabled()); assert.ok(await button("it:6").isDisabled());
    assert.equal(await button("it:3").innerText(), "Restore");
    console.log("ok  offline, empty and stale searches, duplicate, exclusion and rejected states");
    await page.evaluate(() => {
      const update = DB.update;
      DB.update = (...args) => { DB.update = update; throw new Error("Storage full"); };
    });
    await button("it:0").click(); await page.getByText("Storage full", { exact: true }).waitFor();
    assert.ok(await button("it:0").isEnabled());
    assert.equal(await page.evaluate(() => S.tr.has("it:0")), false);
    console.log("ok  failed save leaves the song available to retry");
    await add("it:0"); await add("dz:22"); await add("it:3"); await add("it:4");
    assert.ok(await button("it:5").isDisabled());
    assert.equal(await sheet.evaluate(el => el.scrollWidth <= el.clientWidth), true);
    await sheet.getByText("Done").click();
    assert.ok(await page.locator(".addpick").isDisabled());
    console.log("ok  multiple picks in one sheet stop at capacity");
    await page.reload(); await page.waitForSelector(".addpick");
    const state = await page.evaluate(id => {
      const p = S.pls.get(id);
      return [p.order.slice(-4), Core.counts(p), getTrack("it:0").t, p.direction.exclude.songs, !!p.rels["dz:22"]];
    }, id);
    assert.deepEqual(state, [["it:0", "it:2", "it:3", "it:4"], { approved: 10, pending: 0, rejected: 0, available: 0 }, "Title 0", ["it:6"], false]);
    assert.deepEqual(errs, []);
    console.log("ok  direct add, cross-catalog approval, restore and order survive reload");
  } finally { await browser.close(); }
})().catch(e => { console.error("FAIL", e); process.exitCode = 1; });
