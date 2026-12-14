// A named or ruled-out style is answered by membership (compendium GEN-01/02/03/06/07, Dec 2026): the style itself, a spelling of it
// or a kind of it, never a neighbour, a parent, a scene or a place. Every case is a mechanism, not a pair: the tree decides when it
// knows both styles, words decide otherwise. Offline: artist readings set by hand.
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); globalThis.Catalog = require(APP + "/catalog.js"); globalThis.Themes = require(APP + "/themes.js");
globalThis.Reader = require(APP + "/reader.js"); const E = require(APP + "/engines.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
let id = 993000; const art = v => { id++; E.ART.set(id, { v, at: Date.now() }); return id; };
const S = (want, notS = []) => ({ want, broad: [], notS, taste: [], ref: .3, strict: want.length > 0, info: true });
const gets = (v, want) => E.styleOkAt({ aid: [art(v)] }, S(want)), outBy = (v, notS) => E.styleOkAt({ aid: [art(v)] }, S([], notS)) === false;
const has = typeof E.memberOf === "function";
ok("membership is its own measure (memberOf)", has);
if (has) {
  /* the style, a spelling, the same words in another order or language, a kind of it */
  ok("the style itself and its kinds get in (rock: hard rock, alternative rock; drill: uk drill; hip hop: trap)",
    gets([["hard rock", 1]], ["rock"]) && gets([["alternative rock", 1]], ["rock"]) && gets([["uk drill", 1]], ["drill"]) && gets([["trap", 1]], ["hip hop"]));
  ok("the same words in another order or language get in (trap latino for latin trap, pop latino for latin pop)", gets([["trap latino", 1]], ["latin trap"]) && gets([["pop latino", 1]], ["latin pop"]));
  ok("a genre that began as a fusion of the style counts (blues rock for blues and for rock)", gets([["blues rock", 1]], ["blues"]) && gets([["blues rock", 1]], ["rock"]));
  ok("an umbrella word the tree has no node for stands for its kinds (indie rock, indie pop for indie)", gets([["indie rock", 1]], ["indie"]) && gets([["indie pop", 1]], ["indie"]));
  /* where the tree knows both, it decides over the words */
  ok("the tree decides over the words: lovers rock is reggae, not rock; jazz rap is hip hop, not jazz",
    !gets([["lovers rock", 1]], ["rock"]) && gets([["lovers rock", 1]], ["reggae"]) && !gets([["jazz rap", 1]], ["jazz"]) && gets([["jazz rap", 1]], ["hip hop"]));
  /* what used to stand in for the style (each passed the old gate) */
  ok("a neighbour doesn't prove its neighbour (bachata for salsa, latin trap for reggaeton, amapiano for afrobeats, tech house for deep house)",
    !gets([["bachata", 1]], ["salsa"]) && !gets([["latin trap", 1]], ["reggaeton"]) && !gets([["amapiano", 1]], ["afrobeats"]) && !gets([["tech house", 1]], ["deep house"]));
  ok("a scene's other styles don't prove it (indie rock for folk, contemporary r&b for soul, emo for folk)", !gets([["indie rock", 1]], ["folk"]) && !gets([["contemporary r&b", 1]], ["soul"]) && !gets([["emo", 1]], ["folk"]));
  ok("a parent doesn't prove a kind of it (r&b for soul, hip hop for trap), while a kind proves its parent (soul for r&b, trap for hip hop)",
    !gets([["r&b", 1]], ["soul"]) && !gets([["hip hop", 1]], ["trap"]) && gets([["soul", 1]], ["r&b"]) && gets([["trap", 1]], ["hip hop"]));
  ok("a place, a language or an instrument isn't a style (latin for salsa or cumbia, korean for k-pop, piano for ambient, south african for afrobeats)",
    !gets([["latin", 1]], ["salsa"]) && !gets([["latin", 1]], ["cumbia"]) && !gets([["korean", 1]], ["k-pop"]) && !gets([["piano", 1]], ["ambient"]) && !gets([["south african", 1]], ["afrobeats"]));
  ok("…but asking for that word itself still finds it (latin for latin)", gets([["latin", 1]], ["latin"]));
  ok("the style at a low weight isn't enough, as before (reggaeton at .3)", !gets([["latin trap", 1], ["reggaeton", .3]], ["reggaeton"]));
  ok("an artist with no tags isn't held back by this (nothing known)", E.styleOkAt({ aid: [992999999] }, S(["salsa"])) === true);
  /* a request for lofi is lofi, not golden-age jazz rap ("jazz hop" is the tree's name for jazz rap) */
  const lofi = E.wantStyles(Reader.read("lofi").traits);
  ok("a lofi request asks for lo-fi hip hop, not jazz hop", lofi.includes("lo-fi hip hop") && !lofi.includes("jazz hop"), lofi);
  ok("…so a jazz rap artist isn't lofi", !gets([["jazz rap", 1], ["boom bap", 1]], lofi), lofi);
  /* ruled-out styles: an artist known for a kind of it is out; a place or a neighbour doesn't rule anyone out */
  ok("\"no hip hop\" rules out an artist known for trap (a kind of hip hop); \"no rock\" one known for hard rock, as before", outBy([["trap", 1]], ["hip hop"]) && outBy([["hard rock", 1]], ["rock"]));
  ok("\"no salsa\" doesn't rule out an artist tagged latin; \"no reggaeton\" doesn't rule out latin trap", !outBy([["latin", 1]], ["salsa"]) && !outBy([["latin trap", 1]], ["reggaeton"]));
  ok("\"no reggaeton\" still rules out reggaeton and its spellings", outBy([["reggaeton", 1]], ["reggaeton"]) && outBy([["reguetón", 1]], ["reggaeton"]));
  /* the scene map adds a member's scene tags at full weight; an equal weight mustn't push the artist's own main tag out of its main
     styles (Television: listeners' top tag post-punk; the scene map lists it under punk, whose four tags come at the same weight) */
  const TV = 8213, tvTags = [["post-punk", 1], ["art punk", .95], ["art rock", .89], ["new wave", .77], ["proto-punk", .71], ["punk", .55], ["experimental rock", .45], ["rock", .45], ["punk rock", .32]];
  E.ART.set(TV, { v: tvTags, at: Date.now() }); const tvOut = notS => E.styleOkAt({ aid: [TV] }, S([], notS)) === false;
  ok("\"no post-punk\" rules out an artist whose own top tag is post-punk though the scene map adds punk tags at the same weight; \"no punk\" still does",
    tvOut(["post-punk"]) && tvOut(["punk"]), [tvOut(["post-punk"]), tvOut(["punk"])]);
  ok("equal weights don't change who gets in for a named style (post-punk, punk)", gets(tvTags, ["post-punk"]) && E.styleOkAt({ aid: [TV] }, S(["post-punk"])) && E.styleOkAt({ aid: [TV] }, S(["punk"])));
  /* scores: one answer per pair, whichever is asked first */
  ok("membership answers don't depend on the spelling asked first (hyper techno / hypertechno)", E.memberOf("techno", "hyper techno") === E.memberOf("techno", "hypertechno") && E.memberOf("hyper techno", "techno") === E.memberOf("hypertechno", "techno"),
    [E.memberOf("techno", "hyper techno"), E.memberOf("techno", "hypertechno")]);
}
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
