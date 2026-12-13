// One decision for every automatic addition (register O05): the last check before a write held only the generic rules, so a style the
// direction rules out was decided on Classic's new-song route (by the song's sound, its own tags, else its artist) but not when Random
// fill took a waiting song (AI: not at all) or when AI's own suggestions were saved. Now the same check runs on every route, after the
// same evidence is gathered. Criterion fixed before the run: on each route, with "no reggaetón", exactly the songs the evidence clears
// get in (an artist read as reggaetón gets in only when the song was heard and doesn't sound like it). Offline: network calls fail,
// the sound model and the AI answer are stand-ins.
const APP = __dirname + "/../../app";
globalThis.fetch = async () => { throw new Error("offline in tests"); };
const C = globalThis.Core = require(APP + "/core.js"); globalThis.Catalog = require(APP + "/catalog.js"); globalThis.Themes = require(APP + "/themes.js");
const E = require(APP + "/engines.js"), fs = require("fs");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
/* the stand-in model: a preview whose address says "reg" sounds like reggaetón, any other like Latin trap */
globalThis.Sound = { fromUrl: async url => (/reg/.test(url) ? [{ genre: "Latin", style: "Reggaeton", p: .82 }] : [{ genre: "Hip Hop", style: "Trap", p: .7 }]) };
const now = Date.now();
E.ART.set(995001, { v: [["reggaeton", 1]], at: now }); E.ART.set(995002, { v: [["reggaeton", 1]], at: now }); E.ART.set(995003, { v: [["pop", 1]], at: now });
E.ART.set(995004, { v: [["pop", 1]], at: now }); E.ART.set(995005, { v: [["pop", 1]], at: now }); E.ART.set(995007, { v: [["rock", 1]], at: now }); E.ART.set(995008, { v: [["jazz", 1]], at: now });
const song = (n, aid, extra = {}) => Object.assign({ id: "dz:99500" + n, dz: 9950000 + n, aid: [aid], t: "Song " + n, a: "Artist " + n, y: 2020, full: true, prevAt: now }, extra);
const songs = [
  song(1, 995001), /* artist read as reggaetón, no preview: never heard */
  song(2, 995002, { prev: "https://x.test/trap2.mp3" }), /* artist read as reggaetón, the song sounds like Latin trap */
  song(3, 995003, { prev: "https://x.test/reg3.mp3" }), /* a pop artist, the song sounds like reggaetón */
  song(4, 995004), /* a pop artist, nothing else known */
  song(5, 995005, { tg: [["reggaeton", 1], ["latin", .5]] }), /* a pop artist, the song's own listeners tag it reggaetón */
  song(6, 995006)]; /* nothing known at all */
/* each route gets its own copies (own ids), so what one route heard can't answer for another */
const admitted = r => ["2", "4", "6"].map(n => "dz:99" + r + "00" + n);
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const fresh = r => songs.map(t => { const c = JSON.parse(JSON.stringify(t)); c.id = c.id.replace("dz:995", "dz:99" + r); c.dz = Number(c.id.slice(3)); return c; });
(async () => {
  const setup = (tracks, form) => {
    const by = new Map(tracks.map(t => [t.id, t])), getTrack = id => by.get(id) || null;
    const pl = C.createPlaylist({ name: "test", capacity: 20, direction: { form: {} } });
    C.appendCandidates(pl, tracks, { batchId: "old" }, getTrack); C.editDirection(pl, { form });
    return { pl, getTrack, ctx: { latest: () => pl, getTrack, never: [], ai: { provider: "gemini", key: "k" }, saveTracks: () => {}, stopped: () => false } };
  };
  const noReg = { notStyles: ["reggaeton"] };
  /* 1. AI's Random fill: the model is offered only the waiting songs that meet the direction, and whatever it picks is checked again */
  { const { pl, getTrack, ctx } = setup(fresh(1), noReg); const ask = E.AI.ask; E.AI.ask = async () => ({ pick: [1, 2, 3, 4, 5, 6] });
    try { const r = await E.AI.fill(ctx, 6); const kept = r.picks.filter(x => E.finalOk(getTrack(x.id), pl, [], getTrack)).map(x => x.id);
      ok("AI Random fill: exactly the songs the evidence clears", same(r.picks.map(x => x.id), admitted(1)) && same(kept, admitted(1)), r.picks.map(x => x.id)); } finally { E.AI.ask = ask; } }
  /* 2. Classic's Random fill (offline, so the songs found here are all it has) */
  { const { pl, getTrack, ctx } = setup(fresh(2), noReg); const r = await E.Classic.fill(ctx, 3);
    ok("Classic Random fill: exactly the songs the evidence clears", same(r.picks.map(x => x.id), admitted(2)), r.picks.map(x => x.id)); }
  /* 3. AI's own suggestions, found in the catalog: checked the same way before they're offered for saving */
  { const T = fresh(3); const { pl, getTrack, ctx } = setup([], noReg); const ask = E.AI.ask, res = Catalog.resolve;
    E.AI.ask = async () => ({ pick: [], new: T.map(t => ({ title: t.t, artist: t.a, why: "" })) }); Catalog.resolve = async title => JSON.parse(JSON.stringify(T.find(t => t.t === title)));
    try { const r = await E.AI.fill(ctx, 6); ok("AI's own songs: exactly the ones the evidence clears", same(r.fresh.map(x => x.t.id), admitted(3)), r.fresh.map(x => x.t.id)); }
    finally { E.AI.ask = ask; Catalog.resolve = res; } }
  /* 4. the last check itself, on what is known now: the same answers whichever route the song came by */
  { const T = fresh(1); const { pl, getTrack } = setup(T, noReg); const why = T.map(t => E.finalCheck(t, pl, [], getTrack));
    ok("the last check, on what was heard: the same songs out, for the ruled-out style", same(T.filter((t, i) => !why[i]).map(t => t.id), admitted(1)) && why[0] === "ruled-out style" && why[4] === "ruled-out style", why);
    /* a style named as well (review, 13 Dec): the song heard clear isn't then refused because its artist is read as the ruled-out style */
    const { pl: pl2, getTrack: g2 } = setup(T, { keywords: ["latin trap"], notStyles: ["reggaeton"] });
    E.ART.set(995002, { v: [["reggaeton", 1], ["latin trap", .9]], at: now });
    ok("…and with a style named too, a song heard clear by an artist read as reggaetón still passes", !E.finalCheck(T[1], pl2, [], g2), E.finalCheck(T[1], pl2, [], g2));
    E.ART.set(995002, { v: [["reggaeton", 1]], at: now }); }
  /* 5. named styles: a lead artist known only for other styles is out; an unknown one passes, as on Classic's route */
  { const T = [song(7, 995007), song(8, 995008), song(9, 995009)]; const { pl, getTrack } = setup(T, { keywords: ["jazz"] });
    const why = T.map(t => E.finalCheck(t, pl, [], getTrack));
    ok("named style: a rock artist is out of a jazz playlist, a jazz one and an unknown one pass", why[0] === "style" && !why[1] && !why[2], why); }
  /* 6. the page writes new songs through the same last check as Random fill */
  const main = fs.readFileSync(APP + "/main.js", "utf8");
  ok("the page commits new songs and Random fill picks through the same last check", (main.match(/Engines\.finalOk\(/g) || []).length >= 2 && !/Engines\.allowedNow\(/.test(main));
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
})().catch(e => { console.log("FAIL crashed", e && e.stack); process.exitCode = 1; });
