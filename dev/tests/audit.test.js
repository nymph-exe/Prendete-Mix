// The 8 Dec 2026 audit of Classic: each case below failed on the audited code (dcd8052) and is fixed here (no network).
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); globalThis.Catalog = require(APP + "/catalog.js"); globalThis.Themes = require(APP + "/themes.js");
const E = require(APP + "/engines.js"), Cat = globalThis.Catalog, C = globalThis.Core;
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
(async () => {
  /* 2.1 tempo: the filter lets a song through and the fit must agree; no tempo measured is unknown, not a miss */
  const P = (r, word) => ({ tgt: { bpm: r, bpmWord: word }, moodT: [], prof: {} });
  const f174 = E.fitOf({ f: { bpm: 174, e: .8 } }, P([170, 180]));
  ok("174 BPM asked as 170-180 fits fully (was about 0 while the filter let it through)", f174.fit === 1, f174);
  const fHalf = E.fitOf({ f: { bpm: 87, e: .8 } }, P([170, 180]));
  ok("…half of it (a tempo read at half speed) fits a little less, as the filter allows", fHalf.fit > .7 && fHalf.fit < 1, fHalf);
  const fNone = E.fitOf({ f: { e: .8 } }, P([120, 130]));
  ok("no tempo measured casts no vote (was a known 0)", fNone.known === false && fNone.fit === .5, fNone);
  ok("\"fast\": a 200 BPM song fits (it was halved to 100 and scored as slow)", E.fitOf({ f: { bpm: 200, e: .9 } }, P([118, 250], true)).fit === 1);
  ok("\"slow\": a 140 BPM song counts as half time only when it's low in energy (as before)", E.fitOf({ f: { bpm: 140, e: .4 } }, P([0, 96], true)).fit === 1 && E.fitOf({ f: { bpm: 140, e: .8 } }, P([0, 96], true)).fit < .05);
  ok("\"fast\": a 106 BPM song doesn't pass for fast just for being energetic (review: double tempo isn't read for words)", E.fitOf({ f: { bpm: 106, e: .8 } }, P([118, 250], true)).fit < .2);

  /* 2.4 a starting song that is also an approval is one seed, not two */
  const seeds = E.seedSongs({ refs: [{ id: "r1" }, { id: "m1" }], ev: { manual: [{ id: "m1" }, { id: "m2" }] } }, 12).map(t => t.id);
  ok("a song that is both a starting song and an approval seeds once", seeds.length === 3 && new Set(seeds).size === 3, seeds);

  /* 2.4 written reasons: negation and "too much" */
  const R = t => E.reasonsOf({ text: t });
  ok("\"not too slow\" isn't \"Too slow\"", R("not too slow").length === 0, R("not too slow"));
  ok("\"too much repetition\" isn't about energy, and doesn't say which artist repeats", R("too much repetition").length === 0, R("too much repetition"));
  ok("\"the beat is repetitive\" isn't artist repetition; \"too many Drake songs\" is", R("the beat is repetitive").length === 0 && R("too many Drake songs").join() === "Excessive artist repetition", [R("the beat is repetitive"), R("too many Drake songs")]);
  ok("\"it doesn't feel slow\" isn't \"Too slow\"", R("it doesn't feel slow").length === 0, R("it doesn't feel slow"));
  ok("a negation covers its own clause only: \"it is not slow but too loud\"", R("it is not slow but too loud").join() === "Too energetic", R("it is not slow but too loud"));
  ok("…in Spanish too: \"no es lento, pero sí muy agresivo\"", R("no es lento, pero sí muy agresivo").join() === "Too energetic", R("no es lento, pero sí muy agresivo"));
  ok("\"not the original version\" still names a version", R("not the original version").join() === "Incorrect version", R("not the original version"));

  /* 2.10 years asked for: a recording's own first release decides */
  const era = [2010, 2015];
  ok("a song first released in 2013 by an artist whose career is guessed to start in 2017 (a teenage debut) is in", E.eraVerdict({ firstY: 2013, y: 2013 }, 2017, era, true) === "in");
  ok("…and so is a veteran's song first released in 2013", E.eraVerdict({ firstY: 2013, y: 2013 }, 1966, era, false) === "in");
  ok("a veteran's song merely dated 2013 is checked when possible, and left out when it can't be", E.eraVerdict({ y: 2013 }, 1966, era, true) === "check" && E.eraVerdict({ y: 2013 }, 1966, era, false) === "out");
  ok("a song dated 2019 by an artist who began in 2017 is out", E.eraVerdict({ y: 2019 }, 2017, era, true) === "out");

  /* 2.7 lyrics: a quick lookup that finds an entry without text settles nothing; the full search still reads the lyrics */
  { const real = Cat.LRCLIB.lyrics; const asked = []; Cat.LRCLIB.lyrics = async (t, deep) => { asked.push(deep); return deep ? { text: "cuerpo cama piel caliente pegados perreo noche ".repeat(8) } : { text: "" }; };
    const t = { id: "dz:771001", t: "Song 1", a: "Artist 1" }; await Cat.languageOf(t, false); const after = t.th; const full = await Cat.themesOf(t, true);
    ok("a quick lookup's empty entry doesn't settle what the song is about", after === undefined && full && Object.keys(full).length > 0 && asked.join() === "false,true", { after, full, asked });
    const u = { id: "dz:771002", t: "Song 2", a: "Artist 2" }; Cat.LRCLIB.lyrics = async (t, deep) => (deep ? { text: "cuerpo cama piel caliente pegados perreo noche ".repeat(8) } : { text: "" });
    const q = await Cat.themesOf(u, false), f2 = await Cat.themesOf(u, true);
    ok("…nor does a quick theme lookup", q === null && u.th && f2 && Object.keys(f2).length > 0, { q, f2 });
    /* …and the empty entry isn't asked about again on every quick lookup */
    const w = { id: "dz:771006", t: "Song 6", a: "Artist 6" }; let n = 0; Cat.LRCLIB.lyrics = async (t, deep) => { n++; return deep ? null : { text: "" }; };
    await Cat.languageOf(w, false); delete w.lang; await Cat.languageOf(w, false); delete w.lang; await Cat.themesOf(w, false);
    ok("an empty entry found by a quick lookup is asked about once, not on every run", n === 1, n);
    Cat.LRCLIB.lyrics = real; }

  /* 2.11 recording lookups: a throwaway batch key is never cached, so the next batch's song isn't given the last one's recording */
  { const realFetch = globalThis.fetch; let calls = 0;
    globalThis.fetch = async (url, o) => { calls++; const body = JSON.parse(o.body); return { ok: true, status: 200, headers: { get: () => null },
      json: async () => body.map((b, index) => ({ index, recording_mbid: "rec-" + b.recording_name, artist_mbids: ["art-" + b.artist_credit_name] })) }; };
    const a = await Cat.LB.lookup([{ id: "s0", t: "Song A", a: "Artist A" }]), b = await Cat.LB.lookup([{ id: "s0", t: "Song B", a: "Artist B" }]);
    ok("two batches using the same throwaway key get their own recordings", a.get("s0").rec === "rec-Song A" && b.get("s0").rec === "rec-Song B" && calls === 2, { a: a.get("s0"), b: b.get("s0"), calls });
    const c1 = await Cat.LB.lookup([{ id: "dz:771003", t: "Song C", a: "Artist C" }]), n = calls, c2 = await Cat.LB.lookup([{ id: "dz:771003", t: "Song C", a: "Artist C" }]);
    ok("a song's own catalog ID is still remembered", c1.get("dz:771003").rec === "rec-Song C" && c2.get("dz:771003").rec === "rec-Song C" && calls === n, { calls, n });
    globalThis.fetch = realFetch; }

  /* 2.12 a popularity figure alone isn't sound: the song stays "no sound yet" and its preview gets analysed */
  { const real = Cat.ReccoBeats.features; Cat.ReccoBeats.features = async isrcs => { const m = new Map(isrcs.map(i => [i, { pop: 61, sp: "https://open.spotify.com/track/x" }])); m.checked = new Set(); return m; };
    const realL = globalThis.Listen; let analysed = 0; globalThis.Listen = { fromUrl: async () => { analysed++; return { e: .7, d: .6, v: .5, bpm: 120, est: 1 }; } };
    const t = { id: "dz:771004", isrc: "XX0000000001", t: "Song 4", a: "Artist 4", prev: "https://cdn.example/preview.mp3", prevAt: Date.now() };
    await E.featuresFor([t], () => {});
    ok("only a popularity figure came back: the preview is analysed for sound, and the popularity is kept", analysed === 1 && t.f && t.f.e === .7 && t.f.pop === 61, { analysed, f: t.f });
    const u = { id: "dz:771005", isrc: "XX0000000002", t: "Song 5", a: "Artist 5" };
    await E.featuresFor([u], () => {});
    ok("…and without a preview the song stays unknown (asked again later), not \"known with no sound\"", !u.f && u.pop === 61, { f: u.f, pop: u.pop });
    /* a song stored before this fix with popularity alone is asked again */
    const old = { id: "dz:771007", isrc: "XX0000000003", t: "Song 7", a: "Artist 7", f: { pop: 40, sp: "https://open.spotify.com/track/y" } }; let asked = 0;
    Cat.ReccoBeats.features = async isrcs => { asked++; const m = new Map(isrcs.map(i => [i, { e: .6, d: .5, v: .4, bpm: 100, pop: 40 }])); m.checked = new Set(isrcs); return m; };
    await E.featuresFor([old], () => {});
    ok("a song stored with popularity alone is asked again and gets its sound", asked === 1 && old.f.e === .6, { asked, f: old.f });
    Cat.ReccoBeats.features = real; globalThis.Listen = realL; }

  /* 2.6 every direction edit is a new revision (a run started on the old one can't save into the new one) */
  { const pl = C.createPlaylist({ name: "Example_1", method: "ARTISTS_AND_SONGS", direction: { text: "", refs: [], artists: [], genres: [], exclude: { songs: [], artists: [] } }, capacity: 50, engine: { mode: "classic" } });
    const r0 = pl.dirRev || 0; C.editDirection(pl, Object.assign({}, pl.direction, { text: "something else" })); const r1 = pl.dirRev;
    C.editDirection(pl, Object.assign({}, pl.direction, { text: "again" }), { reset: true });
    ok("keeping the curation and resetting it both make a new direction revision", r1 === r0 + 1 && pl.dirRev === r0 + 2, { r0, r1, r2: pl.dirRev }); }

  /* 2.3 recording identity: what a bracket or dash tail names decides whether it's the same recording */
  const same = (a, b) => C.sameRecording({ t: a, a: "Artist 1" }, { t: b, a: "Artist 1" });
  ok("different movements and parts stay different: Movement - I / - II, Movement (I) / (II), Song (Pt. 1) / (Pt. 2)", !same("Movement - I", "Movement - II") && !same("Movement (I)", "Movement (II)") && !same("Song (Pt. 1)", "Song (Pt. 2)"));
  ok("a distinct feature stays apart, while editions and film credits merge: (with X), - Radio Edit, – From \"Frozen\", — From A Star Is Born Soundtrack",
    !same("Song (feat. Artist 2)", "Song") && same("Song (with Artist 2)", "Song") && same("Song - Radio Edit", "Song") && same("Let It Go – From \"Frozen\"", "Let It Go") && same("Shallow — From A Star Is Born Soundtrack", "Shallow"));
  ok("a re-recording such as Love Story (Taylor's Version) still counts as the same song, so a playlist doesn't get both", C.sameRecording({ t: "Love Story (Taylor’s Version)", a: "Taylor Swift" }, { t: "Love Story", a: "Taylor Swift" }));
  ok("editions the review found split still match their song: (REMASTERIZADO), (Stripped), (Directo), (w/ X), (Take 2)", same("Mi Razón de Ser (REMASTERIZADO)", "Mi Razón de Ser") && same("Without Me (Stripped)", "Without Me")
    && same("Song (Directo)", "Song") && same("Song (w/ Artist 2)", "Song") && same("Song (Take 2)", "Song"));

  /* table keys: a title that is all brackets keeps them (the builder does the same on its next build) */
  ok("a title that is all brackets keeps them as its key: 【reila】", Cat.SongTable.key("【reila】", "the GazettE") === "reila|thegazette", Cat.SongTable.key("【reila】", "the GazettE"));

  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
})();
