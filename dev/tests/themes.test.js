// Lyric themes and song closeness (no network). The texts are bare word lists that exercise the counting rules: they are not lyrics
// and don't imitate any song. How the lists read real songs is measured on real songs, lyrics fetched at run time and never stored.
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); const Th = require(APP + "/themes.js"); const E = require(APP + "/engines.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
const pad = s => (s + " " + "the and a to of in on with for at from by it is was be this that ".repeat(3)).trim(); /* neutral filler words */
const money = Th.of(pad("money cash diamonds chain ice racks bank rolex gucci money money cash"), "en");
const sadEn = Th.of(pad("cry alone tears night miss goodbye hurts without broken lonely"), "en");
const flirt = Th.of(pad("cuerpo caliente cama ropa bellaqueo noche mojada encima piel cuerpo"), "es");
const sadEs = Th.of(pad("lloro lágrimas triste adiós extraño dolor duele fuiste vuelves"), "es");
ok("money words read as flex", money && money.flex >= .6, money);
ok("heartbreak words read as sad (English)", sadEn && sadEn.sad >= .6, sadEn);
ok("heartbreak words read as sad (Spanish)", sadEs && sadEs.sad >= .6, sadEs);
ok("flirty words read as sex (Spanish)", flirt && flirt.sex >= .6, flirt);
ok("accents don't matter (lágrimas = lagrimas)", JSON.stringify(Th.of(pad("lagrimas triste adios dolor duele"), "es")) === JSON.stringify(Th.of(pad("lágrimas triste adiós dolor duele"), "es")));
ok("another language isn't read with these word lists", Th.of(pad("gün gun gün money"), "tr") === null);
ok("too little text says nothing", Th.of("money cash", "en") === null);
ok("same themes are close", Th.sim(sadEn, sadEs) >= .8, Th.sim(sadEn, sadEs));
ok("different themes are far", Th.sim(sadEn, flirt) <= .35, Th.sim(sadEn, flirt));
ok("nothing to compare gives nothing", Th.sim(null, sadEn) === null);
ok("sharp themes listed strongest first", Th.top(money)[0] === "flex", Th.top(money));
/* closeness to the starting songs: their shared direction (sound, what the lyrics are about, explicit or not) */
const f = (e, d, v) => ({ e, d, v, bpm: 100 });
const dirP = (...anchors) => { const A = anchors.map(t => ({ t, w: 1 / anchors.length })); return { dir: E.directionOf(A), anchors: [] }; };
const P = dirP({ f: f(.8, .8, .7), th: flirt, exp: "explicit" });
const near = E.songSim({ f: f(.78, .82, .66), th: flirt, exp: "explicit" }, P), offTheme = E.songSim({ f: f(.78, .82, .66), th: sadEs, exp: "explicit" }, P);
const offSound = E.songSim({ f: f(.2, .3, .1), th: flirt, exp: "explicit" }, P), unreadT = { f: f(.78, .82, .66), exp: "explicit" }, unread = E.songSim(unreadT, P);
ok("same sound and same theme: close", near >= .85, near);
ok("same sound, other theme: further", offTheme < near - .3, [near, offTheme]);
ok("same theme, other sound: further", offSound < near - .2, [near, offSound]);
ok("lyrics not read yet: judged on sound only, and marked as measured on less", unread != null && unreadT._dir.cover < .7, [unread, unreadT._dir && unreadT._dir.cover]);
ok("clean next to explicit costs a little", E.songSim({ f: f(.78, .82, .66), th: flirt, exp: "clean" }, P) < near, null);
ok("no starting songs: nothing to compare", E.songSim({ f: f(.5, .5, .5) }, { anchors: [] }) === null);
const P2 = dirP({ f: f(.3, .4, .2), th: sadEn }, { f: f(.8, .8, .7), th: flirt });
ok("two different starting songs: what varies between them stays open", E.songSim({ f: f(.3, .42, .22), th: sadEn }, P2) >= .7 && E.songSim({ f: f(.8, .8, .7), th: flirt }, P2) >= .7,
  [E.songSim({ f: f(.3, .42, .22), th: sadEn }, P2), E.songSim({ f: f(.8, .8, .7), th: flirt }, P2)]);
ok("half or double time is the same tempo", E.featSim({ e: .5, d: .5, v: .5, bpm: 70 }, { e: .5, d: .5, v: .5, bpm: 140 }) >= .99);
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
