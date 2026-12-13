// A language request is a requirement (owner, 13 Dec 2026): an English song by a US artist must never reach an "en español" playlist
// because its lyrics weren't on file. Songs get in on evidence: their own lyrics, the artist's other songs' lyrics, or the title read
// with the artist's country; the country alone never proves a language, but when it is the only clue and points elsewhere, no entry.
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); globalThis.Catalog = require(APP + "/catalog.js"); globalThis.Themes = require(APP + "/themes.js");
globalThis.Reader = require(APP + "/reader.js"); const E = require(APP + "/engines.js"), K = globalThis.Catalog;
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
const R = f => E.rules({ direction: { form: f } }, []), ES = R({ langs: ["es"] }), NOEN = R({ notLangs: ["en"] });
E.ART.set(7001, { v: [["pop", 1]], area: "United States", at: Date.now() }); E.ART.set(7002, { v: [["pop", 1]], area: "United States", at: Date.now() });
E.ART.set(7003, { v: [["pop", 1]], area: "United States", at: Date.now() }); E.ART.set(7004, { v: [["cumbia", 1]], area: "Mexico", at: Date.now() });
E.ART.set(7005, { v: [["reggaeton", 1]], area: "Puerto Rico", at: Date.now() });
const song = (id, aid, t, lang) => ({ id, t, a: "Artist " + aid, aid: [aid], lang });
const unk = { main: null, langs: [], src: "unknown" };
(async () => {
  // the artist's other songs: 7001 sings in English, 7002 in Spanish (a US artist who sings in Spanish), 7003 has no lyrics anywhere
  const keep = { top: K.Deezer.top, lang: K.languageOf };
  K.Deezer.top = async aid => [1, 2, 3, 4].map(i => ({ id: `t${aid}-${i}`, t: "Song " + i, a: "Artist " + aid, aid: [aid] }));
  K.languageOf = async x => { const aid = x.aid[0]; return aid === 7001 ? { main: "en", langs: ["en"], src: "lyrics" } : aid === 7002 ? { main: "es", langs: ["es"], src: "lyrics" } : { main: null, langs: [], src: "unknown" }; };
  const a = song("s1", 7001, "Song 1", { ...unk }), b = song("s2", 7002, "Song 2", { ...unk }), c = song("s3", 7003, "Song 3", { ...unk }), d = song("s4", 7004, "Song 4", { ...unk });
  await E.artistLangs([a, b, c, d], ES);
  ok("Spanish asked, US artist, no lyrics for the song, the artist's other songs in English: not admitted", E.eligible(a, ES, () => null) === "language" && a.lang.src === "artist", a.lang);
  ok("…a US artist whose other songs are in Spanish: admitted", E.eligible(b, ES, () => null) === null && b.lang.main === "es", b.lang);
  ok("…a US artist with no lyrics anywhere: not admitted (the only clue points to English)", E.eligible(c, ES, () => null) === "language", c.lang);
  ok("…a Mexican artist with no lyrics found: admitted, ranked lower as unknown", E.eligible(d, ES, () => null) === null && E.langVerdict(d, ES) === "unknown", E.langVerdict(d, ES));
  K.Deezer.top = keep.top; K.languageOf = keep.lang;
  ok("not looked up yet, US artist: not admitted until looked up", E.eligible(song("s5", 7003, "Song 5"), ES, () => null) === "language", E.langVerdict(song("s5", 7003, "Song 5"), ES));
  ok("lyrics in English: not admitted; lyrics in Spanish by a US artist: admitted", E.eligible(song("s6", 7003, "Song 6", { main: "en", langs: ["en"], src: "lyrics" }), ES, () => null) === "language" && E.eligible(song("s7", 7003, "Song 7", { main: "es", langs: ["es"], src: "lyrics" }), ES, () => null) === null, null);
  ok("a one-word English-looking title by a Puerto Rican artist isn't proof of English", E.eligible(song("s8", 7005, "Baby", { main: "en", langs: ["en"], src: "title" }), ES, () => null) === null, E.langVerdict(song("s8", 7005, "Baby", { main: "en", langs: ["en"], src: "title" }), ES));
  ok("an English title by a US artist, no lyrics: not admitted", E.eligible(song("s9", 7003, "Love Me Baby", { main: "en", langs: ["en"], src: "title" }), ES, () => null) === "language", null);
  ok("“nothing in English”: a US artist's song with no lyrics anywhere isn't admitted either", E.eligible(song("s10", 7003, "Song 10", { ...unk }), NOEN, () => null) === "language", E.langVerdict(song("s10", 7003, "Song 10", { ...unk }), NOEN));
  ok("an early pass before the lookup doesn't drop it (so a US artist singing in Spanish can still be checked)", E.eligible(song("s12", 7003, "Song 12"), ES, () => null, { beforeLookup: true }) === null, null);
  ok("an English song with a Spanish verse isn't “en español”; a Spanish song with an English hook is", E.eligible(song("s13", 7003, "Song 13", { main: "en", langs: ["en", "es"], src: "lyrics" }), ES, () => null) === "language" && E.eligible(song("s14", 7004, "Song 14", { main: "es", langs: ["es", "en"], src: "lyrics" }), ES, () => null) === null, null);
  ok("…and a bilingual request takes both", E.eligible(song("s15", 7003, "Song 15", { main: "en", langs: ["en", "es"], src: "lyrics" }), R({ langs: ["es", "en"] }), () => null) === null, null);
  ok("no language asked: nothing changes", E.eligible(song("s11", 7003, "Song 11", { ...unk }), R({}), () => null) === null, null);
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
})().catch(e => { console.log("FAIL crashed", e && e.stack); process.exitCode = 1; });
