// Rejecting takes effect at once, with nothing asked first; then "Song Rejected, Tell Us Why." offers an optional reason for exactly
// the songs that rejection changed (ruleset §11, §12, §21). Phone size first, then a desktop run for hover and keyboard focus.
// Waits for the real 8 seconds (no fake timers). Every song here is a placeholder ("Song 1" by "Artist 1").
const { launch } = require("./lib.js"); const B = process.env.URL || "http://localhost:8765/";
(async () => {
  const out = []; const say = (n, c, x) => out.push((c ? "ok   " : "FAIL ") + n + (c ? "" : "  " + JSON.stringify(x)));
  const wait = ms => new Promise(r => setTimeout(r, ms));
  /* a playlist with n waiting songs (IDs from base); the language is set so no lookups start */
  const setup = (page, name, n, base) => page.evaluate(async ([name, n, base]) => {
    const pl = Core.createPlaylist({ name, method: "ARTISTS_AND_SONGS", direction: emptyDir(), capacity: 50, engine: { mode: "classic" } });
    await DB.tx([{ store: "kv", key: "pl:" + pl.id, value: pl }]); S.pls.set(pl.id, pl); S.meta.order.push(pl.id); await saveMeta();
    const tr = Array.from({ length: n }, (_, i) => ({ id: "dz:" + (base + i), t: "Song " + (i + 1), a: "Artist " + (i + 1), dur: 200, lang: { src: "title", main: "en", langs: ["en"] } }));
    tr.forEach(t => S.tmp.set(t.id, t)); await mutate(pl.id, p => Core.appendCandidates(p, tr, { batchId: "b1" }, getTrack), { tracks: () => tr }); return pl.id;
  }, [name, n, base]);
  const go = async (page, hash) => { await page.evaluate(h => { location.hash = h; }, hash); await wait(250); };
  /* a song's state and reason here and as saved */
  const rel = (page, id, k) => page.evaluate(async ([id, k]) => { const m = S.pls.get(id).rels[k] || {}; const d = ((await DB.get("kv", "pl:" + id)).value.rels || {})[k] || {};
    return { state: m.state, reason: m.reason || null, text: m.text || null, saved: d.state, savedReason: d.reason || null }; }, [id, k]);
  const noteText = page => page.evaluate(() => { const n = document.querySelector("#rjnote"); return n.hidden ? null : n.textContent; });
  const sheetOpen = page => page.evaluate(() => document.querySelectorAll("#sheets .sheet").length);
  /* when the note was shown, began fading and was hidden, from the page's own clock */
  const watchNote = page => page.evaluate(() => { const n = document.querySelector("#rjnote"); window.__nl = []; window.__ns = [];
    if (!window.__no) { window.__no = new MutationObserver(() => window.__nl.push({ at: performance.now(), hidden: n.hidden, fade: n.classList.contains("fade") })); window.__no.observe(n, { attributes: true, childList: true });
      setInterval(() => { if (!n.hidden && !n.classList.contains("fade")) window.__ns.push(n.textContent); }, 250); } });
  const noteTimes = page => page.evaluate(() => { const l = window.__nl, s = l.find(e => !e.hidden); if (!s) return null; const f = l.find(e => e.at >= s.at && e.fade), h = l.find(e => e.at > s.at && e.hidden);
    return { fade: f ? Math.round(f.at - s.at) : null, hide: h ? Math.round(h.at - s.at) : null }; });
  const R = "#rjnote .tuw";

  /* ---------- phone ---------- */
  { const { browser, ctx, page, errs, watch } = await launch(); await page.goto(B); await page.waitForSelector(".pl, .empty", { timeout: 30000 });
    const A = await setup(page, "Notify", 16, 950000), O = await setup(page, "Other", 3, 950000); const k = i => "dz:" + (950000 + i - 1); /* Song i */
    const p2 = await ctx.newPage(); watch(p2); await p2.goto(B + "#/p/" + encodeURIComponent(A) + "/rejected"); await p2.waitForSelector(".tabs", { timeout: 30000 });
    await go(page, "#/p/" + encodeURIComponent(A) + "/recs"); await watchNote(page);

    /* the card view */
    const first = await page.getAttribute(".rcard", "data-k");
    await page.click(".decide button:has-text('Reject')"); await page.waitForSelector("#rjnote:not([hidden])", { timeout: 3000 });
    const s0 = await sheetOpen(page); await wait(400); const s1 = await sheetOpen(page);
    say("card view: Reject opens no sheet, menu or confirmation", s0 === 0 && s1 === 0, { s0, s1 });
    const r0 = await rel(page, A, first); say("card view: the song is rejected and saved at once, with no reason", r0.state === "REJECTED" && r0.saved === "REJECTED" && !r0.reason, r0);
    say("the note says “Song Rejected, Tell Us Why.”", (await noteText(page)) === "Song Rejected, Tell Us Why.", await noteText(page));
    const look = await page.evaluate(() => { const n = document.querySelector("#rjnote"), b = n.querySelector(".tuw"), sp = n.querySelector("span"), cs = e => getComputedStyle(e);
      const tr = r => ({ l: r.left, t: r.top, r: r.right, b: r.bottom }), hit = (a, c) => a.l < c.r && c.l < a.r && a.t < c.b && c.t < a.b;
      const u = n.querySelector(".rjundo"), ur = u && u.getBoundingClientRect();
      return { controls: [...n.querySelectorAll("button, a, input, select, textarea, [tabindex], [role=button], [role=link]")].map(e => e.getAttribute("aria-label") || e.textContent),
        undo: u && { tag: u.tagName, text: u.textContent, svg: !!u.querySelector("svg"), title: u.title, line: cs(u).textDecorationLine, pe: cs(u).pointerEvents, w: Math.round(ur.width), h: Math.round(ur.height) },
        tag: b.tagName, type: b.type, btnLine: cs(b).textDecorationLine, spanLine: cs(sp).textDecorationLine, noteLine: cs(n).textDecorationLine, spanText: sp.textContent,
        timers: document.querySelectorAll("#notes progress, #notes meter, #notes [role=progressbar], #notes [role=timer], #notes [aria-valuenow]").length, anims: n.getAnimations({ subtree: true }).length,
        role: n.getAttribute("role"), live: n.getAttribute("aria-live"), pe: cs(n).pointerEvents, bpe: cs(b).pointerEvents,
        covers: ["#back", "#gear"].filter(s => { const e = document.querySelector(s); return e && !e.hidden && hit(tr(n.getBoundingClientRect()), tr(e.getBoundingClientRect())); }) }; });
    say("the controls are “Tell Us Why.” and the undo arrow, both real buttons", JSON.stringify(look.controls) === '["Tell Us Why.","Undo"]' && look.tag === "BUTTON" && look.type === "button", look);
    say("undo is a curved-arrow icon with no words, not underlined, a 44 px target that catches its taps", look.undo && look.undo.tag === "BUTTON" && look.undo.text === "" && look.undo.svg && look.undo.title === "Undo" && look.undo.line === "none" && look.undo.pe === "auto" && look.undo.w >= 44 && look.undo.h >= 44, look.undo);
    say("“Tell Us Why.” is underlined; “Song Rejected, ” is plain text", /underline/.test(look.btnLine) && look.spanLine === "none" && look.noteLine === "none" && look.spanText === "Song Rejected, ", look);
    say("no countdown, progress bar or other timer on screen", look.timers === 0 && look.anims === 0, look);
    const sr = await page.evaluate(() => { const r = document.querySelector("#rjsay"); return { role: r.getAttribute("role"), live: r.getAttribute("aria-live") }; });
    say("the note is announced as a polite status message (from a region that's always there)", sr.role === "status" && sr.live === "polite", sr);
    say("taps go through the note except on its button; it covers neither header button", look.pe === "none" && look.bpe === "auto" && !look.covers.length, look);
    /* other controls keep working while it shows */
    const skipped = await page.getAttribute(".rcard", "data-k"); await page.click(".decide button:has-text('Skip')"); await wait(400); const after = await page.getAttribute(".rcard", "data-k");
    const sk = await rel(page, A, skipped), skHist = await page.evaluate(([id, k]) => JSON.stringify(S.pls.get(id).history).includes(k), [A, skipped]);
    await page.click("button[aria-label=List]"); const rows = await page.locator(".row").count();
    const t1 = await noteText(page);
    say("while it shows, Skip and the List view work and the note stays", after !== skipped && rows === 14 && t1 === "Song Rejected, Tell Us Why.", { after, rows, t1 });
    say("Skip takes the song out of this round with no record (no state, nothing saved, nothing in the history)", !sk.state && !sk.saved && !skHist, { sk, skHist });
    /* a later round suggests it again (the rest of this test uses it) */
    await page.evaluate(([id, k]) => mutate(id, p => Core.appendCandidates(p, [getTrack(k)], { batchId: "b2" }, getTrack)), [A, skipped]);
    /* scrolled so the tab bar is under the note: a tap on the note's words reaches the tab under them */
    const under = await page.evaluate(() => { scrollTo(0, document.querySelector(".tabsbar").offsetTop + 40); const r = document.querySelector("#rjnote span").getClientRects()[0];
      const x = r.left + r.width / 2, y = r.top + r.height / 2, e = document.elementFromPoint(x, y); window.__hit = null; document.addEventListener("click", ev => (window.__hit = ev.target.closest("#notes") ? "note" : ev.target.closest(".tab") ? "tab" : ev.target.tagName), { once: true, capture: true });
      return { x, y, el: e && (e.closest("#notes") ? "note" : e.closest(".tab") ? "tab" : e.tagName) }; });
    await page.touchscreen.tap(under.x, under.y); await wait(200); const hit = await page.evaluate(() => window.__hit);
    say("a tap on the note's text goes through to the page under it", under.el !== "note" && hit !== "note", { under, hit });
    await go(page, "#/p/" + encodeURIComponent(A) + "/recs"); await page.evaluate(() => scrollTo(0, 0));
    await page.waitForSelector("#rjnote", { state: "hidden", timeout: 12000 }); const tm = await noteTimes(page), ns = await page.evaluate(() => window.__ns);
    say("the text never changes while it shows (nothing counts down)", ns.length >= 25 && ns.every(x => x === "Song Rejected, Tell Us Why."), { n: ns.length, odd: ns.filter(x => x !== "Song Rejected, Tell Us Why.").slice(0, 3) });
    say("it starts fading at 8 s and is gone a moment later", tm && tm.fade >= 7900 && tm.fade <= 8600 && tm.hide >= tm.fade + 200 && tm.hide <= 9200, tm);
    const r1 = await rel(page, A, first); say("ignored, the note leaves the rejection as it was", r1.state === "REJECTED" && r1.saved === "REJECTED" && !r1.reason, r1);

    /* a list row: reject, open the reasons, dismiss */
    await page.click(`.row[data-k="${k(3)}"] .ib.rj`); await page.waitForSelector("#rjnote:not([hidden])", { timeout: 3000 });
    const s2 = await sheetOpen(page); const r3 = await rel(page, A, k(3));
    say("list row: Reject opens nothing and rejects at once", s2 === 0 && r3.state === "REJECTED" && r3.saved === "REJECTED" && (await noteText(page)) === "Song Rejected, Tell Us Why.", { s2, r3 });
    await page.click(R); await page.waitForSelector("#sheets .sheet", { timeout: 3000 });
    const sh = await page.evaluate(() => { const s = document.querySelector("#sheets .sheet"); const save = [...s.querySelectorAll("button")].find(b => b.textContent === "Save reason");
      return { title: s.querySelector("h2").textContent, chips: s.querySelectorAll(".rgrp .chip").length, all: Core.REASONS.flatMap(([, l]) => l).length, text: !!s.querySelector("textarea"), saveOff: !!save && save.disabled,
        skip: [...s.querySelectorAll("button")].some(b => b.textContent === "Skip"), note: document.querySelector("#rjnote").hidden }; });
    say("“Tell Us Why.” opens the reasons for that song and hides the note", sh.title === "Why not “Song 3”?" && sh.chips === sh.all && sh.text && sh.saveOff && sh.skip && sh.note, sh);
    await wait(9000); say("the reasons stay open past the 8 s until saved or closed", (await sheetOpen(page)) === 1, await sheetOpen(page));
    await page.click("#sheets .sheet button:has-text('Skip')"); await wait(200); const r3b = await rel(page, A, k(3));
    say("closing the reasons keeps the rejection, with no reason", (await sheetOpen(page)) === 0 && r3b.state === "REJECTED" && r3b.saved === "REJECTED" && !r3b.reason && !r3b.savedReason, r3b);
    await page.click(`.row[data-k="${k(4)}"] .ib.rj`); await page.click(R); await page.waitForSelector("#sheets .sheet"); await page.keyboard.press("Escape"); await wait(200);
    const r4 = await rel(page, A, k(4)); say("Escape closes them too and the song stays rejected", (await sheetOpen(page)) === 0 && r4.state === "REJECTED" && !r4.reason, r4);

    /* two rejections in a row: the reason from the second note lands on the second song only */
    await page.click(`.row[data-k="${k(5)}"] .ib.rj`); await page.waitForSelector(`.row[data-k="${k(5)}"]`, { state: "detached" });
    await page.click(`.row[data-k="${k(6)}"] .ib.rj`); await page.waitForSelector(`.row[data-k="${k(6)}"]`, { state: "detached" });
    const one = await page.evaluate(() => document.querySelectorAll("#rjnote .tuw").length);
    await page.click(R); await page.waitForSelector("#sheets .sheet"); const ttl = await page.textContent("#sheets .sheet h2");
    const pick = await page.evaluate(() => Core.REASONS[1][1][0]);
    await page.click(`#sheets .chip:text-is("${pick}")`); await page.fill("#sheets textarea", "fixture note"); await page.click("#sheets button:has-text('Save reason')");
    await page.waitForSelector("#sheets .sheet", { state: "detached", timeout: 5000 }); const toastT = await page.textContent("#toast");
    const r5 = await rel(page, A, k(5)), r6 = await rel(page, A, k(6));
    say("a newer note replaces the older one (one button, naming the newer song)", one === 1 && ttl === "Why not “Song 6”?", { one, ttl });
    say("the reason lands on the second song only; the first keeps none", r6.reason === pick && r6.text === "fixture note" && r6.savedReason === pick && r5.state === "REJECTED" && !r5.reason && !r5.savedReason && /Reason saved/.test(toastT), { r5, r6, toastT });

    /* a batch */
    await page.click("button[aria-label='Select songs']"); for (const i of [7, 8, 9]) await page.check(`.row[data-k="${k(i)}"] .ckb`);
    await page.click(".batch button:has-text('Reject 3')"); await page.waitForSelector("#rjnote:not([hidden])"); const bt = await noteText(page), s3 = await sheetOpen(page);
    say("batch: “3 Songs Rejected, Tell Us Why.” and nothing asked first", bt === "3 Songs Rejected, Tell Us Why." && s3 === 0, { bt, s3 });
    await page.click(R); await page.waitForSelector("#sheets .sheet"); const bttl = await page.textContent("#sheets .sheet h2"); const bpick = await page.evaluate(() => Core.REASONS[2][1][1]);
    await page.click(`#sheets .chip:text-is("${bpick}")`); await page.click("#sheets button:has-text('Save reason')"); await page.waitForSelector("#sheets .sheet", { state: "detached" });
    const rb = await Promise.all([7, 8, 9, 10, 6].map(i => rel(page, A, k(i))));
    say("batch: one shared reason goes to the 3 selected songs only", bttl === "Why not these 3 songs?" && rb.slice(0, 3).every(r => r.state === "REJECTED" && r.reason === bpick && r.savedReason === bpick) && rb[3].state === "PENDING" && !rb[3].reason && rb[4].reason === pick, { bttl, rb });
    await page.click("button[aria-label='Select songs']");

    /* restored before the reason is saved: nothing lands, and it says so */
    await page.click(`.row[data-k="${k(10)}"] .ib.rj`); await page.waitForSelector("#rjnote:not([hidden])");
    await page.evaluate(([id, x]) => mutate(id, p => Core.restore(p, x, "PENDING")), [A, k(10)]);
    await page.click(R); await page.waitForSelector("#sheets .sheet"); await page.click(`#sheets .chip:text-is("${pick}")`); await page.click("#sheets button:has-text('Save reason')");
    await page.waitForSelector("#sheets .sheet", { state: "detached" }); const rt = await page.textContent("#toast"); const r10 = await rel(page, A, k(10));
    say("a song restored meanwhile gets no reason, and the app says so", r10.state === "PENDING" && !r10.reason && /restored or changed since/.test(rt), { r10, rt });

    /* the note belongs to its playlist, even after moving to another one with the same song */
    await page.click(`.row[data-k="${k(2)}"] .ib.rj`); await page.waitForSelector("#rjnote:not([hidden])");
    await go(page, "#/p/" + encodeURIComponent(O) + "/recs"); await page.click(R); await page.waitForSelector("#sheets .sheet");
    await page.click(`#sheets .chip:text-is("${bpick}")`); await page.click("#sheets button:has-text('Save reason')"); await page.waitForSelector("#sheets .sheet", { state: "detached" });
    const ra = await rel(page, A, k(2)), ro = await rel(page, O, k(2));
    say("a reason given from another playlist's screen still goes to the playlist it was rejected in", ra.reason === bpick && ra.savedReason === bpick && ro.state === "PENDING" && !ro.reason, { ra, ro });

    /* removing an approved song */
    await page.evaluate(([id, a, b]) => mutate(id, p => Core.approve(p, [a, b])), [A, k(11), k(12)]); await go(page, "#/p/" + encodeURIComponent(A) + "/playlist");
    await page.click(`.row[data-k="${k(11)}"] button[aria-label="Options for Song 11"]`); await page.click("#sheets .mi:has-text('Remove from the playlist')");
    await page.waitForSelector("#rjnote:not([hidden])"); await wait(200); const rmT = await noteText(page), s4 = await sheetOpen(page), r11 = await rel(page, A, k(11));
    say("removing: “Song Removed.” with undo only, nothing asked, and the song simply leaves the playlist (not rejected)", rmT === "Song Removed." && s4 === 0 && !r11.state && !r11.saved && !(await page.$("#rjnote .tuw")) && !!(await page.$("#rjnote .rjundo")), { rmT, s4, r11 });
    const r12 = await rel(page, A, k(12)); say("removing: the other approved song is untouched", r12.state === "APPROVED", r12);
    await page.click("#rjnote .rjundo"); await wait(500); const r11b = await rel(page, A, k(11)), put = await page.textContent("#toast");
    say("removing: undo puts it back on the playlist, saved", r11b.state === "APPROVED" && r11b.saved === "APPROVED" && /Put back/.test(put), { r11b, put });

    /* the undo arrow: puts back exactly what that note's rejection changed */
    const U = "#rjnote .rjundo"; await go(page, "#/p/" + encodeURIComponent(A) + "/recs");
    await page.click(`.row[data-k="${k(14)}"] .ib.rj`); await page.waitForSelector("#rjnote:not([hidden])"); await page.click(U); await wait(500);
    const u14 = await rel(page, A, k(14)), ut = await page.textContent("#toast"), uh = await page.evaluate(() => document.querySelector("#rjnote").hidden);
    say("undo: a rejected song is waiting again, saved, the note closes and “Undone.” shows", u14.state === "PENDING" && u14.saved === "PENDING" && uh && /Undone/.test(ut), { u14, ut, uh });
    await page.click(`.row[data-k="${k(14)}"] .ib.rj`); await page.waitForSelector(`.row[data-k="${k(14)}"]`, { state: "detached" });
    await page.click(`.row[data-k="${k(15)}"] .ib.rj`); await page.waitForSelector(`.row[data-k="${k(15)}"]`, { state: "detached" });
    const nu = await page.evaluate(() => document.querySelectorAll("#rjnote .rjundo").length); await page.click(U); await wait(500);
    const v14 = await rel(page, A, k(14)), v15 = await rel(page, A, k(15));
    say("undo after a newer note replaced the older one restores only the newer song", nu === 1 && v15.state === "PENDING" && v14.state === "REJECTED" && v14.saved === "REJECTED", { nu, v14, v15 });
    await page.click("button[aria-label='Select songs']"); for (const i of [15, 16]) await page.check(`.row[data-k="${k(i)}"] .ckb`);
    await page.click(".batch button:has-text('Reject 2')"); await page.waitForSelector("#rjnote:not([hidden])"); await page.click(U); await wait(500);
    const w = await Promise.all([15, 16].map(i => rel(page, A, k(i)))), wo = await rel(page, O, k(2));
    say("undo after a batch puts both back; the other playlist is untouched", w.every(r => r.state === "PENDING" && r.saved === "PENDING") && wo.state === "PENDING", { w, wo });
    await page.click("button[aria-label='Select songs']");
    await page.evaluate(([id, a]) => mutate(id, p => Core.approve(p, [a])), [A, k(16)]); await go(page, "#/p/" + encodeURIComponent(A) + "/playlist");
    const before = await page.evaluate(id => S.pls.get(id).order.slice(), A);
    await page.click(`.row[data-k="${k(12)}"] button[aria-label="Options for Song 12"]`); await page.click("#sheets .mi:has-text('Remove from the playlist')");
    await page.waitForSelector("#rjnote:not([hidden])"); await page.click(U); await wait(500);
    const after12 = await page.evaluate(id => S.pls.get(id).order.slice(), A), x12 = await rel(page, A, k(12));
    say("undo after removing puts the song back in the playlist, in its place", x12.state === "APPROVED" && x12.saved === "APPROVED" && JSON.stringify(after12) === JSON.stringify(before), { before, after12, x12 });

    /* reduced motion: no fade, just gone at 8 s */
    await page.emulateMedia({ reducedMotion: "reduce" }); await go(page, "#/p/" + encodeURIComponent(A) + "/recs"); await watchNote(page);
    await page.click(`.row[data-k="${k(13)}"] .ib.rj`); await page.waitForSelector("#rjnote:not([hidden])"); await page.waitForSelector("#rjnote", { state: "hidden", timeout: 12000 }); const rm = await noteTimes(page);
    say("with reduced motion it doesn't fade; it's hidden at 8 s", rm && rm.fade === null && rm.hide >= 7900 && rm.hide <= 8600, rm);
    await page.emulateMedia({ reducedMotion: "no-preference" });

    /* the second tab, and a reload */
    await wait(600); const tab2 = await p2.evaluate(([id, a, b]) => { const pl = S.pls.get(id), row = document.querySelector(`.row[data-k="${b}"] .fb`);
      return { a: pl.rels[a] && pl.rels[a].state, b: pl.rels[b] && pl.rels[b].reason, row: row && row.textContent }; }, [A, k(5), k(6)]);
    say("a second tab sees the rejections and the reason, in its Rejected list", tab2.a === "REJECTED" && tab2.b === pick && tab2.row === pick + ": fixture note", tab2);
    await page.reload(); await page.waitForSelector(".tabs", { timeout: 30000 }); await go(page, "#/p/" + encodeURIComponent(A) + "/rejected");
    const back = await page.evaluate(([id, ks]) => { const pl = S.pls.get(id); return { rs: ks.map(x => [pl.rels[x].state, pl.rels[x].reason || null]), row: (document.querySelector(`.row[data-k="${ks[1]}"] .fb`) || {}).textContent || null }; }, [A, [k(5), k(6), k(7), k(11)]]);
    say("after a reload (IndexedDB) the reasons are where they were given (and the removed-then-put-back song is on the playlist)", JSON.stringify(back.rs) === JSON.stringify([["REJECTED", null], ["REJECTED", pick], ["REJECTED", bpick], ["APPROVED", null]]) && back.row === pick + ": fixture note", back);
    out.push(errs.length ? "  errors: " + errs.slice(0, 3).join(" | ") : "  no page errors"); await browser.close(); }

  /* ---------- desktop: the keyboard, and focus or the pointer holding the note ---------- */
  { const { browser, page, errs } = await launch({ ctx: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false } }); await page.goto(B); await page.waitForSelector(".pl, .empty", { timeout: 30000 });
    const A = await setup(page, "Desk", 6, 960000); const k = i => "dz:" + (960000 + i - 1);
    const state = () => page.evaluate(() => { const n = document.querySelector("#rjnote"); return { shown: !n.hidden, fade: n.classList.contains("fade"), text: n.textContent }; });
    await go(page, "#/p/" + encodeURIComponent(A) + "/recs"); await page.click("button[aria-label=List]");
    await page.focus(`.row[data-k="${k(1)}"] .ib.rj`); await page.keyboard.press("Enter"); await page.waitForSelector("#rjnote:not([hidden])");
    const cover = await page.evaluate(() => { const n = document.querySelector("#rjnote").getBoundingClientRect(); return ["#back", "#gear"].filter(s => { const r = document.querySelector(s).getBoundingClientRect(); return n.left < r.right && r.left < n.right && n.top < r.bottom && r.top < n.bottom; }); });
    say("desktop: the note covers neither header button", !cover.length, cover);
    await page.focus("#back"); await page.keyboard.press("Shift+Tab"); const foc0 = await page.evaluate(() => document.activeElement && document.activeElement.className);
    await page.keyboard.press("Shift+Tab"); const foc = await page.evaluate(() => document.activeElement && document.activeElement.className);
    say("“Tell Us Why.” and the undo arrow are in the keyboard order, first on the page (Shift+Tab from Back)", foc0 === "rjundo" && foc === "tuw", { foc0, foc });
    await page.focus(R); await page.keyboard.press("Enter"); await page.waitForSelector("#sheets .sheet");
    const kb = await page.textContent("#sheets .sheet h2"); await page.keyboard.press("Escape"); await wait(200); const r1 = await rel(page, A, k(1));
    say("“Tell Us Why.” works from the keyboard; Escape leaves the rejection", kb === "Why not “Song 1”?" && (await sheetOpen(page)) === 0 && r1.state === "REJECTED" && !r1.reason, { kb, r1 });
    /* held near the end of its 8 s: it stays as long as it's held, then gets at least 2 s */
    await page.click(`.row[data-k="${k(2)}"] .ib.rj`); await page.waitForSelector("#rjnote:not([hidden])"); await wait(6500); await page.focus(R); await wait(9000); const held = await state();
    say("while “Tell Us Why.” has keyboard focus the note doesn't fade, and shows nothing new", held.shown && !held.fade && held.text === "Song Rejected, Tell Us Why.", held);
    await page.evaluate(() => document.activeElement.blur()); let t0 = Date.now(); await page.waitForSelector("#rjnote", { state: "hidden", timeout: 8000 }); const gone = Date.now() - t0;
    say("once focus leaves, it fades after about 2 s", gone >= 1900 && gone <= 3500, gone);
    await page.click(`.row[data-k="${k(3)}"] .ib.rj`); await page.waitForSelector("#rjnote:not([hidden])"); await wait(6500); await page.hover(R); await wait(9000); const held2 = await state();
    say("with the pointer on “Tell Us Why.” it doesn't fade", held2.shown && !held2.fade, held2);
    await page.mouse.move(640, 700); t0 = Date.now(); await page.waitForSelector("#rjnote", { state: "hidden", timeout: 8000 }); const gone2 = Date.now() - t0;
    say("once the pointer leaves, it fades after about 2 s", gone2 >= 1900 && gone2 <= 3500, gone2);
    out.push(errs.length ? "  errors: " + errs.slice(0, 3).join(" | ") : "  no page errors"); await browser.close(); }
  console.log(out.join("\n"));
})();
