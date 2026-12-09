// What the description reader couldn't use is said back, not dropped (audit of 9 Dec 2026, R4), plus the reader defects that showed up
// once it was said back. Offline: the reader alone, with the engine loaded so the words the engine reads from the text count as read.
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); globalThis.Catalog = require(APP + "/catalog.js"); globalThis.Themes = require(APP + "/themes.js");
const R = globalThis.Reader = require(APP + "/reader.js");
require(APP + "/engines.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
const un = q => R.read(q).unread || null;

/* 1. ordinary requests: nothing to report (a false alarm would teach people to ignore the line) */
for (const q of [
  "reggaeton y trap latino para el gym, tipo Bad Bunny, Feid y Young Miko, sin Daddy Yankee, desde 2019, en español",
  "chill lofi beats to study, nothing in english, around 80 bpm",
  "Feel-good songs for a road trip, any language. Mellow is fine. No overplayed hits, joke songs or throwback anthems. 2015–2024. No Drake.",
  "90s and early 2000s R&B slow jams, clean versions, like Aaliyah and Brandy",
  "80s synthpop and new wave for a retro night",
  'Sunny Brazilian funk for the beach. Must have "Envolver" by Anitta. Something like Bola Rebola by Tropkillaz. Remixes are welcome.',
  "energetic soul for the gym"])
  ok("nothing reported as unread: " + q.slice(0, 50), Array.isArray(un(q)) && un(q).length === 0, un(q));

/* 2. meaning the reader has no rule for is kept, in the user's words, and shown in the summary */
{ const r = R.read("songs about loss and mourning");
  ok("a theme with no rule is reported", (r.unread || []).includes("loss and mourning"), r.unread);
  ok("…and said back in the summary", /Not used: “loss and mourning”/.test(r.summary), r.summary); }
ok("a purpose with no rule is reported (“reading”)", (un("music for reading without lyrics") || []).includes("reading"), un("music for reading without lyrics"));

/* 3. a ruled-out feel has no rule yet: said back with its own wording, never silently dropped, never reworded */
ok("“nothing sad” next to a feel that is used: reported", (un("chill songs, nothing sad") || []).some(x => /sad/.test(x)), un("chill songs, nothing sad"));
ok("“less sad” is reported as written, not as “no sad”", (un("songs like Hotline Bling but less sad") || []).includes("less sad"), un("songs like Hotline Bling but less sad"));
ok("a ruled-out throwback with no years given: reported", (un("no throwbacks, upbeat pop") || []).some(x => /throwback/.test(x)), un("no throwbacks, upbeat pop"));

/* 4. instrumental requests: one trait, and its words are never artist names (they used to become “no vocals” the artist) */
{ const r = R.read("instrumental music with no vocals");
  ok("“no vocals” is not an artist, to like or to rule out", !r.referenceArtists.length && !r.excludeArtists.length, [r.referenceArtists, r.excludeArtists]);
  ok("“instrumental … no vocals” sets the instrumental trait", r.traits.instrumental === true, r.traits); }
{ const r = R.read("music for reading without lyrics");
  ok("“without lyrics” sets the instrumental trait", r.traits.instrumental === true, r.traits);
  ok("…and the summary says so", /Instrumental/.test(r.summary), r.summary); }
ok("“sin letra” sets the instrumental trait", R.read("piano para estudiar sin letra").traits.instrumental === true);
ok("a plain request isn't instrumental", !R.read("upbeat pop for a party").traits.instrumental);

/* 5. negation reaches the ballad rule: “nada de baladas” used to set low energy */
ok("“nada de baladas” doesn't make the list low-energy", R.read("perreo sucio pa la disco, nada de baladas").traits.energy !== "low", R.read("perreo sucio pa la disco, nada de baladas").traits);
ok("“baladas para llorar” still does", R.read("baladas para llorar").traits.energy === "low", R.read("baladas para llorar").traits);

/* 6. Spanish “pa la disco” (to the club) is neither the genre “pala” nor the genre disco */
{ const t = R.read("perreo sucio pa la disco, nada de baladas").traits;
  ok("“pa la” is not a genre", !t.keywords.includes("pala") && !t.genres.some(g => /pala/i.test(g)), t);
  ok("“la disco” (the club) is not the disco genre", !t.keywords.includes("disco") && !t.genres.some(g => /^disco$/i.test(g)), t); }
{ const t = R.read("disco and funk from the 70s").traits;
  ok("“disco and funk” is still disco", t.keywords.includes("disco") || t.genres.some(g => /disco/i.test(g)), t); }

/* 7. found by saying things back, on public playlist titles: common spellings and "old" words the reader missed */
for (const q of ["reggaton viejo", "regeton viejo", "regaeton", "reggeaton 2010"]) {
  const t = R.read(q).traits; ok("a common misspelling of reggaetón is reggaetón: " + q, t.genres.includes("Reggaeton") && t.keywords.includes("reggaeton"), t); }
ok("…and ruled out when ruled out", (R.read("pop, no regeton").traits.notStyles || []).includes("reggaeton"), R.read("pop, no regeton").traits);
for (const q of ["Reggaetón viejo", "REGGAETON ANTIGUO", "perreo #OldSchool"]) {
  const r = R.read(q); ok("an “old” word sets older songs: " + q, Array.isArray(r.traits.era) && r.traits.era[1] < new Date().getFullYear() - 1 && !r.unread.length, [r.traits.era, r.unread]); }
ok("“mi viejo” (my dad) isn't a year range", !R.read("canciones para mi viejo").traits.era, R.read("canciones para mi viejo").traits.era);
ok("“classic rock” is a style, not a year range", !R.read("classic rock for the road").traits.era, R.read("classic rock for the road").traits.era);
ok("“viejo y nuevo” (old and new) isn't a call for older songs", !R.read("Mix Reggaeton Viejo y Nuevo").traits.era, R.read("Mix Reggaeton Viejo y Nuevo").traits.era);
{ const t = R.read("Best Regaeton Hits 2020 REGGETON ft Yo Perreo Sola").traits;
  ok("a misspelled reggaetón next to perreo keeps the style (the perreo-with-other-styles rule doesn't count it as another style)", t.genres.includes("Reggaeton"), t);
  ok("…and the misspelling itself isn't kept as a style word", !t.keywords.some(k => /^reg(?!gaeton$)/.test(k)), t.keywords); }
for (const q of ["Bachata Mix 2026 : Las mejores bachatas", "Drill $ Trap Latino 2024 Lo Mejor", "funk workout top"])
  ok("ranking words aren't reported as not used: " + q, !un(q).length, un(q));

console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
