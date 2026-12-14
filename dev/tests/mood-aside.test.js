// A mood the title asks for that the playlist's own songs don't have (compendium O06): "soul crushing gym session" over 40 quiet, sad
// songs read as Workout, and asking for both the mood and the songs' sound let 5 of 445 candidates through. With 10+ measured songs and
// fewer than a quarter in the mood's range, the songs decide and the mood is set aside; with fewer songs the title's mood still counts.
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); globalThis.Catalog = require(APP + "/catalog.js"); globalThis.Themes = require(APP + "/themes.js");
globalThis.Reader = require(APP + "/reader.js"); const E = require(APP + "/engines.js");
let pass = 0, fail = 0; const eq = (n, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); ok ? pass++ : fail++; console.log(ok ? "ok  " : "FAIL", n, ok ? "" : `→ got ${JSON.stringify(a)}`); };
const songs = (n, e, v) => Array.from({ length: n }, (_, i) => ({ e: e + (i % 3) * .02, v: v, d: .5, bpm: 100 })), M = m => E.MOODS[m];
eq("40 quiet songs and a Workout title: Workout set aside", E.moodsAside(["Workout"], songs(40, .3, .3), M), ["Workout"]);
eq("the same with only 9 measured songs: too few to overrule the title", E.moodsAside(["Workout"], songs(9, .3, .3), M), []);
eq("songs that have the mood: kept", E.moodsAside(["Workout"], songs(20, .8, .5), M), []);
eq("a quarter or more in the mood's range: kept", E.moodsAside(["Workout"], songs(9, .3, .3).concat(songs(3, .8, .3)), M), []);
eq("only the moods the songs lack are set aside (quiet sad songs: Sad kept, Party set aside)", E.moodsAside(["Sad", "Party"], songs(12, .3, .2), M), ["Party"]);
eq("songs with nothing measured for the mood's measures don't count against it", E.moodsAside(["Workout"], Array.from({ length: 12 }, () => ({ v: .3 })), M), []);
console.log(`\n${pass} passed, ${fail} failed`); process.exitCode = fail ? 1 : 0;
