// The actual Classic pipeline with a deliberately repetitive, offline catalog.
const APP = __dirname + "/../../app/";
const C = global.Core = require(APP + "core.js");
const Cat = global.Catalog = require(APP + "catalog.js");
global.Themes = require(APP + "themes.js");
const E = require(APP + "engines.js");
global.fetch = async () => { throw Error("offline"); };
let pass = 0;
function ok(name, value) {
  if (!value) throw Error(name);
  console.log("ok  " + name); pass++;
}
const create = () => C.createPlaylist({ name: "Mix", capacity: 250, direction: { form: {}, artists: [], refs: [], exclude: {} }, engine: { mode: "classic" } });
const songs = new Map(), get = id => songs.get(id);
const song = (id, artist) => ({ id: "dz:" + id, dz: id, t: "Track " + id, a: "Artist " + artist, aid: [artist], full: true,
  y: 2024, firstY: 2024, dur: 201, lang: { main: "en", langs: ["en"], src: "lyrics" }, tg: [["pop", 1]], exp: "explicit" });
const pl = create();
for (let i = 0; i < 230; i++) {
  const artist = 99000 + (i % 100), t = song(i, artist);
  E.ART.set(artist, { v: [["pop", 1]] }); songs.set(t.id, t); C.addManual(pl, t, get);
}
const ev = C.evidence(pl, get);
const sample = (round, n = 40) => E.seedSongs({ pl: { round }, ev, refs: [] }, n);
const first = sample(1), second = sample(2);
ok("manual additions guide both small and large source budgets", [4, 6, 12, 40].every(n => sample(1, n).includes(get("dz:229"))));
ok("the older sample rotates between rounds", first.filter(t => !second.includes(t)).length >= 24);
ok("different leads get a turn", new Set(first.map(t => t.a)).size >= 30);
C.reorder(pl, "dz:229", 0);
ok("changing playback order leaves recent choices in place", C.evidence(pl, get).manual.at(-1).id === "dz:229");
const other = create(), t = { ...song(500, 765), isrc: "TEST00000001" };
songs.set(t.id, t);
C.appendCandidates(other, [t], { batchId: "test" }, get);
const count = other.history.length;
C.skip(other, [t.id], get);
const copy = JSON.parse(JSON.stringify(other)), twin = { ...t, id: "it:1", isrc: null };
ok("skip survives reload, across catalog IDs, without a preference", C.cooling(copy, twin) && !C.cooling(pl, twin) &&
  !C.evidence(copy, get).rejected.length && !C.evidence(copy, get).manual.length && copy.history.length === count);
ok("a matching ISRC also pauses a renamed listing", C.cooling(copy, { ...t, id: "it:2", t: "Renamed" }));
ok("a skip cannot come straight back in a generated batch or fill", !E.finalOk(twin, copy, [], get));
C.addManual(other, twin, get);
ok("a manual pick overrides the temporary pause", !C.cooling(other, twin) && C.counts(other).approved === 1);
for (let i = 1; i <= 5; i++) {
  C.clearUndecided(copy, { getTrack: get });
  ok("skip eligibility in round " + i, C.cooling(copy, twin) === (i <= 4));
}
const aged = JSON.parse(JSON.stringify(copy));
const initial = C.recentExposure(aged, twin);
for (let n = 0; n < 10; n++) C.clearUndecided(aged);
const halfway = C.recentExposure(aged, twin);
for (let n = 0; n < 10; n++) C.clearUndecided(aged);
ok("after eligibility returns the penalty fades across stores, then expires",
  initial === 1 && halfway > 0 && halfway < initial && C.recentExposure(aged, twin) === 0 && !aged.pauses);
ok("other songs by the same artist are unaffected", !C.recentExposure(copy, song(777,765)));
C.appendCandidates(copy, [t], {}, get);
C.clearUndecided(copy, { getTrack: get });
ok("waiting songs rotate out of Classic without becoming rejections", C.cooling(copy, twin, true) && !C.cooling(copy, twin) && !C.counts(copy).rejected);
C.clearUndecided(copy); C.clearUndecided(copy);
ok("waiting songs become eligible again", !C.cooling(copy, twin, true));

let spotifyCalls = 0, cached = 0;
global.Spotify = { ready: () => true, restore: () => { cached++; },
  matchAll: async () => { spotifyCalls++; }, artistGenres: async () => { spotifyCalls++; } };
Cat.deezerReachable = async () => true;
Cat.deezerDown = () => false;
for (const key of ["related", "radio", "playlists", "playlistTracks", "search"]) Cat.Deezer[key] = async () => [];
Cat.Deezer.top = async a => Array.from({ length: 16 }, (_, i) => song(a * 100 + i, a));
Cat.themesOf = Cat.SongTable.of = Cat.Similar.of = Cat.MusicBrainz.firstYear = Cat.MusicBrainz.artistMbid = async () => null;
Cat.LB.lookup = Cat.LB.tags = async () => new Map();
const ctx = { latest: () => pl, getTrack: get, saveTracks: async () => {}, never: [], stopped: () => false };
(async () => {
  const seen = new Set();
  for (let i = 0; i < 20; i++) {
    C.clearUndecided(pl, { getTrack: get });
    Math.random = () => 0.41;
    await E.Classic.generate(ctx, { target: 10, onBatch: async list => {
      const tracks = list.map(x => x.t);
      tracks.forEach(t => songs.set(t.id, t));
      const a = C.appendCandidates(pl, tracks, { batchId: "batch" + i }, get);
      return { added: a.added.length, addedIds: a.added };
    } });
    const ids = C.idsIn(pl, "PENDING");
    ids.forEach(id => seen.add(id));
    if (i < 5) ok("230 manual picks and fixed randomness, ten fresh tracks in round " + (i + 1), ids.length === 10 && seen.size === 10 * (i + 1));
    else if (ids.length !== 10) throw Error("Incomplete round " + (i+1));
    C.skip(pl, ids, get);
  }
  ok("at least 180 distinct tracks in 200 recommendations against a fixed catalog", seen.size >= 180);
  ok("no negative feedback after skipping twenty rounds", !C.counts(pl).rejected && pl.order.length === 230);
  // The first 30 hits are on the playlist. The next is a recently skipped alternate listing.
  const skipped = get([...seen].at(-1));
  const fresh = song(456789, 99011);
  const queries = [], reasons = [];
  Cat.SongTable.of = async () => ({
    similar: [...ev.manual.slice(0, 30), skipped, fresh].map(({ t, a }) => ({ t, a, score: 1 }))
  });
  Cat.Deezer.find = async title => { queries.push(title); return title === fresh.t ? fresh : null; };
  pl.name = "A made up search phrase";
  Cat.Deezer.playlists = async () => [{ id: 1, n: 35 }];
  Cat.Deezer.playlistTracks = async () => [...ev.manual.slice(0, 30), song(985613, 99022)];
  C.clearUndecided(pl, { getTrack: get });
  await E.Classic.generate(ctx, { target: 10, onBatch: async list => {
    reasons.push(...list.map(x => x.why));
    return { added: list.length, addedIds: list.map(x => x.t.id) };
  } });
  ok("the full playlist and paused songs are filtered before lookup limits", queries.length === 1 && queries[0] === fresh.t);
  ok("the search phrase is never presented as another playlist's name", reasons.some(s => /1 public playlist/.test(s)) && reasons.every(s => !s?.includes(pl.name)));
  const appleCalls = [], offered = [];
  Cat.Deezer.playlists = Cat.Deezer.top = async () => [];
  const targets = Array.from({ length: 8 }, (_, i) => song(891000 + i, 99010 + i));
  Cat.SongTable.of = async () => ({ similar: targets.map(({ t, a }) => ({ t, a, score: 1 })) });
  Cat.Deezer.find = async title => title === targets[0].t ? { ...targets[0], t: title + " (Live)" } : null;
  Cat.ITunes.find = async (title, artist) => {
    appleCalls.push(title);
    const src = targets.find(t => t.t === title);
    return { ...src, id: "it:" + src.dz, it: src.dz, dz: null, a: appleCalls.length === 2 ? "Different artist" : artist };
  };
  C.clearUndecided(pl, { getTrack: get });
  await E.Classic.generate(ctx, { target: 10, onBatch: async list => {
    const ids = list.map(x => x.t.id);
    offered.push(...ids);
    return { added: ids.length, addedIds: ids };
  } });
  ok("Apple lookup budget is bounded even on a page of Deezer misses", appleCalls.length === 4);
  ok("wrong Deezer version recovers via Apple, wrong Apple lead stays out",
    offered.includes("it:891000") && !offered.includes("it:891001") && !offered.includes("dz:891000"));
  ok("Classic reuses saved evidence without spending Spotify lookup quota", cached > 0 && !spotifyCalls);
  console.log(pass + " passed, 0 failed");
})().catch(e => { console.error("FAIL", e); process.exitCode = 1; });
