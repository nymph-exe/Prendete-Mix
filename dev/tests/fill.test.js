// Random fill weighs waiting recommendations against the playlist as it is now (ruleset FILL-007/008): its current direction and
// request, the same way a recommendation run does. Before Dec 2026 it ranked them on sound targets and penalties only, so a song
// recommended before the direction changed was filled in however far it now was from the starting songs.
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); globalThis.Catalog = require(APP + "/catalog.js"); globalThis.Themes = require(APP + "/themes.js");
const E = require(APP + "/engines.js"), T = globalThis.Themes;
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
const th = o => Object.fromEntries(T.KEYS.map(k => [k, o[k] || 0]));
let nid = 0;
const song = (f, themes, exp, extra) => { nid++; return Object.assign({ id: "dz:" + (900100 + nid), t: "Song " + nid, a: "Artist " + nid, aid: ["a" + nid], f, th: themes ? th(themes) : undefined, exp: exp || "" }, extra || {}); };
/* a profile as buildProfile leaves it, with only what ranking reads */
const profile = (anchors, more) => Object.assign({ anchors, dir: E.directionOf(anchors.map(t => ({ t, w: 1 / anchors.length }))), R: { form: {}, langs: [], notLangs: [], dir: { text: "" } },
  tgt: {}, moodT: [], prof: {}, W: new Map(), pat: {}, ap: { f: [], hit: 0, obs: 0, kinds: new Map() }, ev: { manual: [], pending: [] }, home: null }, more || {});
const S = { info: false, strict: false, want: [] };
const ids = xs => xs.map(x => x.t.id);
if (typeof E.fillRank !== "function") { console.log("FAIL random fill has no ranking against the current direction"); console.log("\n0 passed, 1 failed"); process.exit(1); }

/* a loud, explicit party direction, and the same playlist after its direction changed to quiet, clean love songs */
const loud = [song({ e: .85, d: .8, v: .6, ac: .05, sc: .2 }, { sex: .7, party: .6 }, "explicit"), song({ e: .8, d: .85, v: .55, ac: .1, sc: .3 }, { sex: .6, party: .7 }, "explicit")];
const quiet = [song({ e: .2, d: .35, v: .3, ac: .85, sc: .05 }, { love: .8 }, "clean"), song({ e: .25, d: .3, v: .35, ac: .8, sc: .05 }, { love: .7, sad: .3 }, "clean")];
/* waiting recommendations made for the loud direction, and two that suit the quiet one */
const wasLoud = [song({ e: .82, d: .82, v: .6, ac: .08, sc: .25 }, { sex: .65, party: .65 }, "explicit"), song({ e: .88, d: .78, v: .5, ac: .06, sc: .2 }, { sex: .7, party: .5 }, "explicit")];
const nowQuiet = [song({ e: .22, d: .32, v: .32, ac: .82, sc: .05 }, { love: .75 }, "clean"), song({ e: .28, d: .36, v: .3, ac: .78, sc: .1 }, { love: .8, sad: .2 }, "clean")];
const pend = [...wasLoud, ...nowQuiet];

const before = E.fillRank(pend, profile(loud), S), after = E.fillRank(pend, profile(quiet), S);
ok("with the loud direction, the loud recommendations are filled and the quiet ones aren't", ids(before).sort().join() === wasLoud.map(t => t.id).sort().join(), ids(before));
ok("after the direction changed, recommendations now far from it aren't filled in", !ids(after).some(x => wasLoud.some(t => t.id === x)), ids(after));
ok("…and the ones that fit the new direction are", nowQuiet.every(t => ids(after).includes(t.id)), ids(after));

/* closer songs rank first: among songs that all pass, the one nearest the starting songs leads */
const near = song({ e: .83, d: .82, v: .58, ac: .07, sc: .25 }, { sex: .65, party: .65 }, "explicit"), farther = song({ e: .66, d: .62, v: .45, ac: .25, sc: .3 }, { sex: .35, party: .3 }, "explicit");
const r = E.fillRank([farther, near], profile(loud), S);
ok("the waiting song closest to the direction ranks first", r.length === 2 && r[0].t.id === near.id, r.map(x => [x.t.id, +x.s.toFixed(2)]));

/* a song nothing can be measured on isn't dropped, but it ranks below one that was checked and fits */
const blank = song(null, null, "");
const r2 = E.fillRank([blank, near], profile(loud), S);
ok("a song nothing could be measured on stays eligible, below a checked one that fits", r2.length === 2 && r2[0].t.id === near.id, r2.map(x => x.t.id));

/* the request still counts: years asked for, and well-known songs for a crowd */
const old = song({ e: .83, d: .82, v: .58, ac: .07, sc: .25 }, { sex: .65, party: .65 }, "explicit", { y: 1979 }), recent = song({ e: .83, d: .82, v: .58, ac: .07, sc: .25 }, { sex: .65, party: .65 }, "explicit", { y: 2019 });
const r3 = E.fillRank([old, recent], profile(loud, { yr: { lo: 2015, hi: 2023 } }), S);
ok("a song from the years asked for ranks above one decades off", r3[0].t.id === recent.id, r3.map(x => [x.t.id, +x.s.toFixed(2)]));
const obscure = song({ e: .83, d: .82, v: .58, ac: .07, sc: .25 }, { sex: .65, party: .65 }, "explicit", { rank: 120000 }), hit = song({ e: .83, d: .82, v: .58, ac: .07, sc: .25 }, { sex: .65, party: .65 }, "explicit", { rank: 820000 });
const crowdP = profile(loud); crowdP.R.crowd = true;
const r4 = E.fillRank([obscure, hit], crowdP, S);
ok("\"hits everyone knows\": a little-known song isn't filled in", ids(r4).join() === hit.id, ids(r4));

/* the same terms as a recommendation run: requestFit gives one answer for both */
const q = E.requestFit(farther, profile(loud), 2.2);
ok("the run and the fill share one measure of closeness", q && typeof q.ssB === "number" && q.okReq === true && q.ss != null, q);

console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
