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

(async () => {
const before = await E.fillRank(pend, profile(loud), S), after = await E.fillRank(pend, profile(quiet), S);
ok("with the loud direction, the loud recommendations are filled and the quiet ones aren't", ids(before).sort().join() === wasLoud.map(t => t.id).sort().join(), ids(before));
ok("after the direction changed, recommendations now far from it aren't filled in", !ids(after).some(x => wasLoud.some(t => t.id === x)), ids(after));
ok("…and the ones that fit the new direction are", nowQuiet.every(t => ids(after).includes(t.id)), ids(after));

/* closer songs rank first: among songs that all pass, the one nearest the starting songs leads */
const near = song({ e: .83, d: .82, v: .58, ac: .07, sc: .25 }, { sex: .65, party: .65 }, "explicit"), farther = song({ e: .66, d: .62, v: .45, ac: .25, sc: .3 }, { sex: .35, party: .3 }, "explicit");
const r = await E.fillRank([farther, near], profile(loud), S);
ok("the waiting song closest to the direction ranks first", r.length === 2 && r[0].t.id === near.id, r.map(x => [x.t.id, +x.s.toFixed(2)]));

/* a song nothing can be measured on isn't dropped, but it ranks below one that was checked and fits */
const blank = song(null, null, "");
const r2 = await E.fillRank([blank, near], profile(loud), S);
ok("a song nothing could be measured on stays eligible, below a checked one that fits", r2.length === 2 && r2[0].t.id === near.id, r2.map(x => x.t.id));

/* the request still counts: years asked for, and well-known songs for a crowd */
const old = song({ e: .83, d: .82, v: .58, ac: .07, sc: .25 }, { sex: .65, party: .65 }, "explicit", { y: 1979 }), recent = song({ e: .83, d: .82, v: .58, ac: .07, sc: .25 }, { sex: .65, party: .65 }, "explicit", { y: 2019 });
const r3 = await E.fillRank([old, recent], profile(loud, { yr: { lo: 2015, hi: 2023 } }), S);
ok("a song from the years asked for ranks above one decades off", r3[0].t.id === recent.id, r3.map(x => [x.t.id, +x.s.toFixed(2)]));
const obscure = song({ e: .83, d: .82, v: .58, ac: .07, sc: .25 }, { sex: .65, party: .65 }, "explicit", { rank: 120000 }), hit = song({ e: .83, d: .82, v: .58, ac: .07, sc: .25 }, { sex: .65, party: .65 }, "explicit", { rank: 820000 });
const crowdP = profile(loud); crowdP.R.crowd = true;
const r4 = await E.fillRank([obscure, hit], crowdP, S);
ok("\"hits everyone knows\": a little-known song isn't filled in", ids(r4).join() === hit.id, ids(r4));

/* past 12 starting and approved songs a run no longer leaves far songs out, it ranks them lower: so does the fill */
const many = [...loud, ...Array.from({ length: 12 }, () => song({ e: .8, d: .8, v: .55, ac: .1, sc: .25 }, { sex: .6, party: .6 }, "explicit"))];
const r5 = await E.fillRank([...nowQuiet, near], profile(many), S);
ok("with more than 12 anchors, a far song stays eligible but ranks below a close one", r5.length === 3 && r5[0].t.id === near.id, r5.map(x => [x.t.id, +x.s.toFixed(2)]));

/* a song by one of the reference artists counts as in a run: a lower sound-fit floor and a small lift */
const refSong = song({ e: .83, d: .82, v: .58, ac: .07, sc: .25 }, { sex: .65, party: .65 }, "explicit"), plain = song({ e: .83, d: .82, v: .58, ac: .07, sc: .25 }, { sex: .65, party: .65 }, "explicit");
const refP = profile(loud, { W: new Map([[refSong.aid[0], { tags: new Set(["ref"]) }]]) });
const r6 = await E.fillRank([plain, refSong], refP, S);
ok("a reference artist's song gets the run's lift", r6[0].t.id === refSong.id && r6[0].s > r6[1].s + .25, r6.map(x => [x.t.id, +x.s.toFixed(2)]));
const lowFit = (t, fit) => Object.assign(t, { f: Object.assign({}, t.f, { e: fit }) });
const tgtP = (W) => profile(loud, { tgt: { e: [.75, .95] }, W });
const shaky = lowFit(song({ e: .5, d: .82, v: .58, ac: .07, sc: .25 }, { sex: .65, party: .65 }, "explicit"), .63), shakyRef = lowFit(song({ e: .5, d: .82, v: .58, ac: .07, sc: .25 }, { sex: .65, party: .65 }, "explicit"), .63);
const fitA = E.fitOf(shaky, tgtP(new Map())).fit;
const r7 = await E.fillRank([shaky], tgtP(new Map()), S), r8 = await E.fillRank([shakyRef], tgtP(new Map([[shakyRef.aid[0], { tags: new Set(["ref"]) }]])), S);
ok("a sound fit between the reference floor and the usual one passes only for a reference artist's song", fitA > .3 && fitA < .42 && r7.length === 0 && r8.length === 1, { fitA, r7: r7.length, r8: r8.length });

/* hundreds of waiting songs against 40 tagged anchors: only the best few are compared, and the page gets its turn in between */
const tags = ["reggaeton", "latin trap", "dembow", "perreo", "latin pop", "urbano latino", "trap", "hip hop", "dancehall", "moombahton"];
const tgOf = () => tags.slice().sort(() => Math.random() - .5).slice(0, 8).map((t, i) => [t, 1 - i * .1]);
const big = Array.from({ length: 40 }, () => Object.assign(song({ e: .8, d: .8, v: .55, ac: .1, sc: .25 }, { sex: .6, party: .6 }, "explicit"), { tg: tgOf() }));
const waiting = Array.from({ length: 240 }, () => Object.assign(song({ e: .8, d: .8, v: .55, ac: .1, sc: .25 }, { sex: .6, party: .6 }, "explicit"), { tg: tgOf() }));
let ticks = 0; const iv = setInterval(() => ticks++, 0); const t0 = Date.now();
const r9 = await E.fillRank(waiting, profile(big), S, 40); const ms = Date.now() - t0; clearInterval(iv);
ok("only the best `keep` are compared in full", r9.length <= 40, r9.length);
ok("the page gets its turn while it works (it yields)", ticks > 0 || ms < 30, { ticks, ms });

/* the first, cheap ranking also sees closeness: 60 songs recommended before the direction changed and 10 after, with no sound profile
   to tell them apart otherwise (review, 8 Dec: the 40 kept were all old ones, so nothing could be filled in) */
const oldOnes = Array.from({ length: 60 }, () => song({ e: .84, d: .8, v: .58, ac: .06, sc: .22 }, { sex: .66, party: .62 }, "explicit"));
const newOnes = Array.from({ length: 10 }, () => song({ e: .23, d: .33, v: .31, ac: .8, sc: .06 }, { love: .78 }, "clean"));
const r10 = await E.fillRank([...oldOnes, ...newOnes], profile(quiet), S, 40);
ok("after a direction change, the fill's cut keeps the songs that fit it now (10 of 10), not the oldest", newOnes.every(t => ids(r10).includes(t.id)) && !ids(r10).some(x => oldOnes.some(t => t.id === x)), { kept: r10.length, newKept: newOnes.filter(t => ids(r10).includes(t.id)).length });

/* the waiting songs a fill picks and the new songs it finds share one count per artist and one duplicate check */
{ const take = E.fillTaker(new Map([["artist 9", 4]]), 5), s1 = (t, a) => ({ id: "x" + Math.random(), t, a });
  const got = [take(s1("Song A", "Artist 9")), take(s1("Song B", "Artist 9")), take(s1("Song C", "Artist 8")), take(s1("Song C", "Artist 8")), take(s1("Song D", "Artist 8")), take(s1("Song E", "Artist 8"))];
  ok("one more song by an artist already near the limit, the same recording never twice, at most two per artist in one fill", got.join() === "true,false,true,false,true,false", got); }

/* Identity, as it stands (audit R7): the per-artist limit goes by the artist's name, not the catalog ID. Two catalog profiles with one
   name share a limit. That is deliberate for now: the catalogs often hold several profiles for one artist, and limiting by ID would let
   one artist fill a list through its duplicates. The cost is that two different artists with the same name also share a limit.
   This test records the trade-off; if it fails, the limit changed what it counts and the change needs its own decision. */
{ const take = E.fillTaker(new Map(), 9), s2 = (t, a, aid) => ({ id: "y" + Math.random(), t, a, aid: [aid] });
  const got = [take(s2("Song F", "Artist 7", 101)), take(s2("Song G", "Artist 7", 202)), take(s2("Song H", "Artist 7", 303)), take(s2("Song I", "Artist 6", 404))];
  ok("the per-artist limit counts one name once, whatever catalog profile each song came from (two profiles, one limit)", got.join() === "true,true,false,true", got); }

/* the same terms as a recommendation run: requestFit gives one answer for both */
const q = E.requestFit(farther, profile(loud), 2.2);
ok("the run and the fill share one measure of closeness", q && typeof q.ssB === "number" && q.okReq === true && q.ss != null, q);

console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
})();
