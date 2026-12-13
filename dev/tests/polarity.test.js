// Polarity and spelling in the Classic reader (audit of 12 Dec 2026, §3 and listing 06): the same request in a different spelling
// or word order must give the same reading, an additive phrase must not become an exclusion, and a theme or a description must
// not become an artist to ban. Abstaining is allowed: a phrase the reader can't use is said back as not used, never misread.
const R = require(__dirname + "/../../app/reader.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
const rd = q => { const r = R.read(q), t = r.traits; return { q, not: t.notStyles || [], kw: t.keywords, g: t.genres, ex: r.excludeArtists, un: r.unread, langs: t.languages, notL: t.notLanguages, bpm: t.bpm, energy: t.energy, sum: r.summary }; };
const has = (a, x) => (a || []).some(v => R.gk(v) === R.gk(x));
const style = (r, x) => has(r.kw, x) || has(r.g, x);

// spelling: reguetón is reggaetón
for (const q of ["Trap latino sin reguetón", "Trap latino sin regueton", "Trap latino sin reggaetón", "Latin trap, not reggaeton"]) {
  const r = rd(q); ok(`“${q}” rules out reggaetón`, has(r.not, "reggaeton") && !r.un.length && !r.ex.length, r); }
{ const r = rd("Trap latino de 170–180 BPM, sin reguetón"); ok("…and with a BPM range both are kept", has(r.not, "reggaeton") && JSON.stringify(r.bpm) === "[170,180]", r); }
{ const r = rd("no quiero reguetón, solo trap latino"); ok("“no quiero reguetón, solo trap latino” rules out reggaetón and keeps trap latino", has(r.not, "reggaeton") && style(r, "trap latino") && !r.un.length, r); }
{ const r = rd("reguetón viejo"); ok("“reguetón” on its own is the style, one keyword", has(r.kw, "reggaeton") && !r.kw.includes("regueton"), r); }

// word order: Spanish puts "no" after the thing
{ const r = rd("Reguetón no, trap latino sí"); ok("“Reguetón no, trap latino sí” rules reggaetón out and trap latino in", has(r.not, "reggaeton") && style(r, "trap latino") && !style(r, "reggaeton"), r); }
{ const r = rd("Salsa no, bachata sí"); ok("…same for “Salsa no, bachata sí”", has(r.not, "salsa") && style(r, "bachata") && !style(r, "salsa"), r); }
{ const r = rd("No reggaeton, trap latino yes"); ok("…and the usual order still works", has(r.not, "reggaeton") && style(r, "trap latino"), r); }

// additive "no solo" / "not only"
{ const r = rd("No solo trap latino, también reguetón"); ok("“No solo trap latino, también reguetón” asks for both", !r.not.length && style(r, "trap latino") && style(r, "reggaeton") && !r.ex.length, r); }
{ const r = rd("Not only jazz but also soul"); ok("“Not only jazz but also soul” asks for both", !r.not.length && style(r, "jazz") && style(r, "soul"), r); }

// "it isn't X: it's Y"
{ const r = rd("No es reguetón: es trap latino"); ok("“No es reguetón: es trap latino” rules out reggaetón, keeps trap latino, bans no artist", has(r.not, "reggaeton") && style(r, "trap latino") && !has(r.not, "trap latino") && !r.ex.length, r); }
{ const r = rd("Excluding: reggaeton and salsa"); ok("…while a colon right after the cue still rules out what follows", has(r.not, "reggaeton") && has(r.not, "salsa"), r); }

// themes and descriptions are not artists
for (const q of ["Upbeat songs not about grief", "Música alegre, no sobre el duelo", "new artists in Spanish, no songs I already know", "a funeral song, not a wedding song"]) {
  const r = rd(q); ok(`“${q}” bans no artist`, !r.ex.length, r); }
{ const a = rd("Upbeat songs about grief"), b = rd("Upbeat songs not about grief"); ok("“not about grief” keeps the same energy as “about grief”, and the theme is said back as not used", a.energy === b.energy && b.un.some(u => /grief/.test(u)), b); }
{ const r = rd("a funeral song, not a wedding song"); ok("…and “not a” isn't the genre Nóta", !r.g.length && !r.kw.some(k => /^nota$/i.test(R.deacc(k))) && !r.not.length, r); }
{ const r = rd("no wave and post-punk"); ok("“no wave” is still a genre", has(r.kw, "no wave") && !r.not.length, r); }

// "any language except X"
{ const r = rd("songs in any language except English"); ok("“any language except English” rules out English", JSON.stringify(r.notL) === '["en"]' && !r.langs.length && !r.un.length && !r.ex.length, r); }
{ const r = rd("any language is fine"); ok("“any language” alone sets no language", !r.langs.length && !r.notL.length, r); }

// controls that already worked
{ const r = rd("Latin trap, no Daddy Yankee"); ok("“Latin trap, no Daddy Yankee” still bans the artist", JSON.stringify(r.ex) === '["Daddy Yankee"]', r); }
{ const r = rd("Latin trap, no reggaeton or salsa"); ok("“no reggaeton or salsa” rules out both", has(r.not, "reggaeton") && has(r.not, "salsa"), r); }
{ const r = rd("Soul, no jazz"); ok("“Soul, no jazz”", has(r.not, "jazz") && style(r, "soul"), r); }
{ const r = rd("Dub techno, no acid techno"); ok("“Dub techno, no acid techno”", has(r.not, "acid techno") && style(r, "dub techno"), r); }
{ const r = rd("sin Daddy Yankee, Feid ni Ozuna"); ok("“sin Daddy Yankee, Feid ni Ozuna” bans three artists, not “Feid ni Ozuna”", JSON.stringify(r.ex) === '["Daddy Yankee","Feid","Ozuna"]', r); }
const bans = r => [...r.excludeArtists, ...(r.maybeArtists || []).filter(c => c.role === "ex").map(c => c.name)], refs = r => [...r.referenceArtists, ...(r.maybeArtists || []).filter(c => c.role === "ref").map(c => c.name)];
{ const r = R.read("Bad Bunny no, Feid sí"); ok("“Bad Bunny no, Feid sí”: Bad Bunny is banned, Feid a reference", JSON.stringify(bans(r)) === '["Bad Bunny"]' && JSON.stringify(refs(r)) === '["Feid"]', r); }
{ const r = R.read("reggaeton, Daddy Yankee no"); ok("“reggaeton, Daddy Yankee no”: Daddy Yankee is banned, not a reference", JSON.stringify(bans(r)) === '["Daddy Yankee"]' && !refs(r).length, r); }
{ const m = R.read("Daddy Yankee and Don Omar").maybeArtists; ok("…while names with no “no” after them stay references", m.every(c => c.role === "ref") && m.length === 2, m); }
// review of 12 Dec: names that start with a copula word, "no es X, es Y" with a comma, and tag questions
{ const r = R.read("indie like Son Lux and Bon Iver"); ok("“Son Lux” keeps its name (only a lowercase “es/son/is” after “no” is dropped)", JSON.stringify(r.referenceArtists) === '["Son Lux","Bon Iver"]', r.referenceArtists); }
{ const r = R.read("pop, no Son Lux, no Is Tropical"); ok("“no Son Lux, no Is Tropical” bans the whole names", r.excludeArtists.includes("Son Lux") && r.excludeArtists.includes("Is Tropical") && !r.excludeArtists.includes("Lux"), r.excludeArtists); }
{ const r = R.read("no es Bad Bunny, es Feid"), ban = [...r.excludeArtists, ...(r.maybeArtists || []).filter(c => c.role === "ex").map(c => c.name)];
  ok("“no es Bad Bunny, es Feid” bans Bad Bunny only; Feid isn't banned", JSON.stringify(ban) === '["Bad Bunny"]', { ex: r.excludeArtists, maybe: r.maybeArtists }); }
{ const m = R.read("me gusta Feid no?").maybeArtists; ok("“me gusta Feid no?” (a tag question) is no ban", m.every(c => c.role !== "ex"), m); }
{ const r = rd("reguetón no?"); ok("“reguetón no?” doesn't rule reggaetón out", !has(r.not, "reggaeton"), r); }
{ const r = R.read("no Bad Bunny, pero tampoco Ozuna"), ban = [...r.excludeArtists, ...(r.maybeArtists || []).filter(c => c.role === "ex").map(c => c.name)];
  ok("“no Bad Bunny, pero tampoco Ozuna” bans both", ban.includes("Bad Bunny") && ban.includes("Ozuna") && !(r.maybeArtists || []).some(c => c.role === "ref"), { ex: r.excludeArtists, maybe: r.maybeArtists }); }
{ const r = R.read("sin Anuel, ni Ozuna"); ok("“sin Anuel, ni Ozuna” bans Anuel and Ozuna, not “ni Ozuna”", JSON.stringify(r.excludeArtists) === '["Anuel","Ozuna"]', r.excludeArtists); }
{ const r = R.read("no Drake, but no Future either"); ok("“no Drake, but no Future either” bans Drake and Future", JSON.stringify(r.excludeArtists) === '["Drake","Future"]', r.excludeArtists); }
{ const r = rd("No Bad Bunny, solo Feid"); ok("“No Bad Bunny, solo Feid” bans only Bad Bunny", JSON.stringify(r.ex) === '["Bad Bunny"]', r); }

console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
