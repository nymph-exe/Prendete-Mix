// Shared direction: what starting songs agree on counts, what varies stays open, unknown traits cast no vote, reasons come from the comparison.
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); globalThis.Catalog = require(APP + "/catalog.js"); globalThis.Themes = require(APP + "/themes.js");
const E = require(APP + "/engines.js"), T = globalThis.Themes;
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
const th = o => Object.fromEntries(T.KEYS.map(k => [k, o[k] || 0]));
const song = (f, themes, graphic, exp) => ({ f, th: themes ? th(themes) : undefined, trt: graphic == null ? undefined : { graphic, marks: {}, you: 0, me: 0 }, exp: exp || "" });
// two flirty, explicit, high-energy songs that differ in mood
const a = song({ e: .8, d: .8, v: .9, ac: .1, sc: .1 }, { sex: .8 }, 2, "explicit"), b = song({ e: .75, d: .85, v: .3, ac: .1, sc: .1 }, { sex: .7, raw: .5 }, 2, "explicit");
const D = E.directionOf([{ t: a, w: .5 }, { t: b, w: .5 }]); const words = E.directionWords(D);
ok("shared traits are named, what it's about first", words.shared[0] === "about sex" && words.shared.includes("sexually explicit") && words.shared.includes("high energy"), words);
ok("the explicit label isn't repeated next to 'sexually explicit'", !words.shared.includes("explicit"), words);
ok("what varies is named (mood)", words.varies.includes("mood"), words);
const fits = song({ e: .8, d: .8, v: .6, ac: .1, sc: .1 }, { sex: .75 }, 2, "explicit"), tame = song({ e: .8, d: .8, v: .6, ac: .1, sc: .1 }, { love: .6 }, 0, "clean");
const rf = E.dirFit(fits, D), rt = E.dirFit(tame, D);
ok("a song continuing the shared traits fits better than one that drops them", rf.fit > rt.fit + .2, [rf.fit, rt.fit]);
ok("mood varies among the starting songs, so it isn't held against a candidate", rf.fit > .9, rf);
ok("its reason names what it continues", rf.cont.includes("about sex"), rf.cont);
ok("the tame song's reason names where it differs", rt.diff.some(x => /less about sex|less graphic/.test(x)), rt.diff);
const soundOnly = song({ e: .8, d: .8, v: .6, ac: .1, sc: .1 });
const rs = E.dirFit(soundOnly, D);
ok("traits that couldn't be measured cast no vote (no guessed value)", rs && rs.fit > .9 && rs.cover < .6, rs);
ok("nothing measurable gives no score", E.dirFit(song(null), D) === null);
// one starting song: its own traits are the direction
const one = E.directionWords(E.directionOf([{ t: a, w: 1 }]));
ok("one starting song: its traits are named", one.shared.includes("about sex"), one);
ok("tempo and key are never named", !JSON.stringify(E.directionWords(D)).match(/fast|slow|major|minor/));
// tones come only from listeners' tags
ok("a tone listeners tagged counts", E.tonesOf({ tg: [["sad", 1], ["indie", .5]] }).sad === 1);
ok("lyrics alone don't decide a tone", E.tonesOf({ th: th({ sad: .9 }), trt: { graphic: 0, marks: { vulnerable: 2 }, you: 0, me: 5 } }) === null);
// graphic level from the word lists. These texts are synthetic word strings that exercise the counting rules; they don't imitate any
// song or genre. Whether the lists read real songs correctly is measured separately, on real songs fetched at run time (not stored).
const everyday = "gozar venir fiesta familia sol calle domingo amigos comida casa ".repeat(8);
ok("everyday words that double as slang (gozar, venir) don't count as graphic", T.treatment(everyday, "es").graphic === 0, T.treatment(everyday, "es"));
const bodies = "cuerpo cama piel caliente pegados perreo noche ".repeat(8);
ok("body and bed words read as suggestive (level 1)", T.treatment(bodies, "es").graphic === 1, T.treatment(bodies, "es"));
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
