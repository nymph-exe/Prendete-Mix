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
/* "reading" is read as the Focus feel since 13 Dec 2026; a purpose no rule knows is still said back */
ok("a purpose with no rule is reported (“knitting”)", (un("music for knitting without lyrics") || []).includes("knitting"), un("music for knitting without lyrics"));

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

/* 8. independent review, 9 Dec */
for (const q of ["chill lo fi", "lo fi beats para estudiar"]) ok("“lo fi” is still lo-fi (the “pa la” guard is only for Spanish function words): " + q, R.read(q).traits.keywords.includes("lo-fi"), R.read(q).traits);
ok("“go go” is still read as it was", JSON.stringify(R.read("go go and funk").traits.keywords) !== "[]", R.read("go go and funk").traits);
for (const q of ["lofi, sin letras", "instrumentals for studying", "piano without singing", "música sin palabras"]) ok("instrumental: " + q, R.read(q).traits.instrumental === true, R.read(q).traits);
ok("“sin letras vulgares” (no vulgar lyrics) isn't instrumental", !R.read("dembow dominicano, sin letras vulgares").traits.instrumental, R.read("dembow dominicano, sin letras vulgares").traits);
ok("“no lyrics about drugs” isn't instrumental", !R.read("rap, no lyrics about drugs").traits.instrumental);
for (const [q, w] of [["pop, avoid Drake", "avoid"], ["rock, except Nickelback", "except"], ["afrobeats meets amapiano", "meets"], ["jazz-tinged hip hop", "tinged"], ["reggaeton con toques de dancehall", "toques"],
  ["reggaeton with spanish lyrics only", "lyrics"], ["pop, no explicit lyrics", "lyrics"], ["fiesta de año nuevo", "nuevo"], ["boda, sin baladas lentas", "lentas"]])
  ok(`“${w}” is read, not reported as not used: ${q}`, !un(q).some(x => x.toLowerCase().includes(w)), un(q));
ok("“not cheesy” is said back with its “not”", un("upbeat pop, not cheesy").includes("not cheesy"), un("upbeat pop, not cheesy"));
ok("“nothing too loud” is said back with its “nothing”", un("chill r&b, nothing too loud").includes("nothing too loud"), un("chill r&b, nothing too loud"));
{ const u = un("große Hits wie Rammstein, nothing sad, songs about loss");
  ok("ß doesn't shift what's said back", u.includes("nothing sad") && u.some(x => /\bloss\b/.test(x)) && !u.some(x => /^othing|^oss/.test(x)), u); }
for (const q of ["trap argentino 2020 en adelante", "reggaeton del 2015 para adelante", "indie 2018 onwards"]) {
  const r = R.read(q), y = +q.match(/\d{4}/)[0]; ok("“a year en adelante / onwards” runs to now (it read as that year alone): " + q, r.traits.era && r.traits.era[0] === y && r.traits.era[1] >= 2026 && !r.unread.length, [r.traits.era, r.unread]); }
ok("said back without the part a rule took, in the user's own negation word", JSON.stringify(un("pop, no reggaeton or sad songs")) === '["no sad"]' && un("sin reggaeton ni canciones tristes").some(u => /^(sin|ni) /.test(u) && /tristes/.test(u) && !/reggaeton/.test(u)), [un("pop, no reggaeton or sad songs"), un("sin reggaeton ni canciones tristes")]);
ok("“pa' la fiesta”: “pa'” is filler", !un("perreo pa' la fiesta").some(x => /pa'/.test(x)), un("perreo pa' la fiesta"));
for (const [q, w] of [["pop, no reggaeton or sad songs", "sad"], ["rap, nothing in english or too slow", "slow"], ["sin reggaeton ni canciones tristes", "tristes"]])
  ok(`the second thing ruled out is said back when no rule uses it: ${q}`, (un(q) || []).some(x => x.includes(w)), un(q));
ok("“canciones tristes” (plural) is the sad feel", R.read("canciones tristes para llorar").traits.moods.includes("Sad"), R.read("canciones tristes para llorar").traits);
ok("“canciones melancólicas” is too", R.read("canciones melancólicas").traits.moods.includes("Sad"), R.read("canciones melancólicas").traits);
ok("“sin canciones tristes” isn't an artist called “tristes”", !R.read("pop sin canciones tristes").excludeArtists.length, R.read("pop sin canciones tristes").excludeArtists);
{ const r = R.read("Straße songs, no ballads, like Bonez MC");
  ok("names after a ß keep their first letter (“Bonez MC”, not “onez MC”)", r.referenceArtists.includes("Bonez MC") && !r.excludeArtists.some(n => /^allads/.test(n)), [r.referenceArtists, r.excludeArtists]); }
ok("“sin voz de mujer, solo instrumentales” has no stray name", !R.read("sin voz de mujer, solo instrumentales").excludeArtists.some(n => /\bes$/.test(n.trim())), R.read("sin voz de mujer, solo instrumentales").excludeArtists);
ok("“pa' la disco” isn't the genre pala either", !R.read("perreo pa' la disco").traits.keywords.includes("pala"), R.read("perreo pa' la disco").traits);
ok("a ruled-out phrase is said back once, not again in pieces", JSON.stringify(un("gym playlist, no slow jams")) === '["no slow jams"]', un("gym playlist, no slow jams"));
ok("“party songs, no slow jams” isn't slow", R.read("party songs, no slow jams").traits.tempo !== "slow", R.read("party songs, no slow jams").traits);
ok("“slow jams for the night” still is", R.read("slow jams for the night").traits.tempo === "slow", R.read("slow jams for the night").traits);
ok("“viral on tiktok” without a “no”: no rule uses it, so it's said back", un("reggaeton, viral on tiktok").some(x => /viral|tiktok/i.test(x)), un("reggaeton, viral on tiktok"));
ok("“no viral songs” is still read (it avoids hits)", R.read("pop, no viral songs").traits.avoidHits === true && !un("pop, no viral songs").length, [R.read("pop, no viral songs").traits.avoidHits, un("pop, no viral songs")]);
ok("a reader helper says whether a phrase is asked for or ruled out", typeof R.mentions === "function" && R.mentions("pop, no joke songs", /joke songs?/) === "no" && R.mentions("funny songs and joke songs", /joke songs?/) === "yes" && R.mentions("pop", /joke songs?/) === null);

{ const E = globalThis.Engines || require(APP + "/engines.js"), pl = text => ({ direction: { text }, form: {} });
  const ru = text => { try { return E.rules(pl(text)); } catch (e) { return { err: String(e) }; } };
  ok("“no joke songs” keeps joke songs out (it used to let them in)", ru("pop, no joke songs").novelty === false, ru("pop, no joke songs"));
  ok("“funny songs for kids” lets them in", ru("funny songs for kids").novelty === true, ru("funny songs for kids"));
  ok("“no christmas songs” keeps seasonal songs out", ru("no christmas songs, cozy winter jazz").holiday === false, ru("no christmas songs, cozy winter jazz"));
  ok("“christmas songs for the family” lets them in", ru("christmas songs for the family").holiday === true, ru("christmas songs for the family"));
  /* second review: a "no" earlier in the clause doesn't rule out a phrase several words later */
  ok("“no sad songs at the wedding please”: still a wedding", R.mentions("no sad songs at the wedding please", /wedding/) === "yes");
  ok("“sin groserías para la boda de mi hermana”: still a wedding", R.mentions("sin groserías para la boda de mi hermana", /boda/) === "yes");
  ok("“no explicit lyrics on these christmas songs”: still christmas", ru("no explicit lyrics on these christmas songs").holiday === true, ru("no explicit lyrics on these christmas songs"));
  ok("“joke songs are fine”: allowed means asked for", ru("joke songs are fine").novelty === true, ru("joke songs are fine"));
  ok("“nada de canciones navideñas”: ruled out", ru("nada de canciones navideñas").holiday === false, ru("nada de canciones navideñas"));
  ok("“no quiero canciones de navidad”: ruled out (the cue is “no quiero”, not “no”)", ru("no quiero canciones de navidad").holiday === false, ru("no quiero canciones de navidad"));
  ok("“party songs, no slow jams” doesn't ask the engine for slow jams", E.asks("party songs, no slow jams", E.SLOWJAM) === false);
  ok("“boda, sin baladas lentas” doesn't either", E.asks("boda, sin baladas lentas", E.SLOWJAM) === false);
  ok("“slow jams for the night” does", E.asks("slow jams for the night", E.SLOWJAM) === true); }

console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
