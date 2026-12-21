// Only the public-playlist source is under test. No Spotify account or requests.
const fs = require("node:fs"), { createHash } = require("node:crypto");
global.Core = require("../../app/core.js");
global.Catalog = require("../../app/catalog.js");
global.Themes = require("../../app/themes.js");
const Engine = require("../../app/engines.js");
const hash = s => createHash("sha256").update(s).digest().readUInt32BE(0);
const pls = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const split = process.argv[3];
if (!["dev", "test", "reverse"].includes(split)) throw Error("Specify dev, test or reverse");
const mean = v => v.reduce((a, b) => a + b, 0) / v.length;
for (const p of pls) {
  p.fold = hash(p.id) % 20;
  p.tracks = Object.values(p.tracks);
  p.tracks.forEach(t => {
    t.key = Core.norm(Core.baseTitle(t.t) || t.t) + "|" + Core.norm(t.a);
    t.aid = [Core.norm(t.a)];
  });
}
const pool = pls.filter(p => (split === "reverse" ? p.fold >= 10 : p.fold < 10) && p.tracks.length >= 10);
const targets = pls.filter(p => (split === "dev" ? p.fold >= 10 && p.fold < 13 : split === "reverse" ? p.fold < 10 : p.fold >= 13) && p.tracks.length > 60);
// Optional additional comparison. Both arms retain the shipped artist rotation.
// Recreate unreviewed recommendations with the same core lifecycle as the app.
const repeat = process.argv[4] === "rotation";
const policies = repeat ? ["rotateArtists", "exposure"] : ["release", "rotateArtists"];
const results = [];
const discount = Array.from({ length: 20 }, (_, i) => 1 / Math.log2(i + 2));
function trial(neighbors, input, ans, round, history) {
  const P = { ev: { manual: input }, pl: { round }, refs: [] };
  const known = new Set(input.map(t => t.key)), held = new Set(ans.map(t => t.id));
  const sampled = Engine.seedSongs(P, 40);
  return policies.map((method, index) => {
    const past = history[index], cooling = new Set(past.slice(-2).flat());
    const own = sampled;
    const sk = new Set(own.map(t => t.key)), sid = new Set(own.map(t => t.id)), sa = new Set(own.map(t => t.aid[0]));
    const scores = new Map();
    for (const tr of neighbors) {
      const shared = t => sid.has(t.id) || sk.has(t.key);
      const shS = tr.filter(shared).length, shA = new Set(tr.filter(t => sa.has(t.aid[0])).map(t => t.aid[0])).size;
      const w = 1 + 7 * shS / Math.sqrt(own.length) + 3.5 * shA / Math.sqrt(sa.size);
      const once = new Set();
      for (const t of tr) {
        if (once.has(t.key) || shared(t) || known.has(t.key) || cooling.has(t.key)) continue;
        once.add(t.key);
        const g = scores.get(t.key) || { t, s: 0 };
        g.s += w; scores.set(t.key, g);
      }
    }
    const rows = [...scores.values()];
    if (method === "exposure") {
      const p = past.playlist;
      Core.clearUndecided(p, { getTrack: id => past.recordings.get(id) });
      for (const g of rows) if (past.recordings.has(g.t.id)) g.s *= 1 - .65 * Core.recentExposure(p, g.t);
    }
    const top = method === "release" ? rows.sort((a,b) => b.s-a.s).slice(0,40)
      : Engine.crowdOrder(rows, input.length, round);
    const out = top.slice(0,20).map(g => g.t);
    if (method === "exposure") {
      for (const t of out) {
        past.recordings.set(t.id, t);
        past.playlist.rels[t.id] = { state: "PENDING", round };
      }
    }
    past.push(out.map(t => t.key));
    for (const t of out) if (held.has(t.id)) past.hits.add(t.id);
    const hits = out.map(t => +held.has(t.id));
    const dcg = hits.reduce((sum, h, i) => sum + h * discount[i], 0);
    return [dcg / (20 * mean(discount)), hits.filter(Boolean).length / 20,
      new Set(out.map(t => t.aid[0])).size, out.length];
  });
}
for (const p of targets) {
  const neighbors = pool.filter(q => q.genre === p.genre && Core.norm(q.name) !== Core.norm(p.name))
    .sort((a,b) => (b.style === p.style) - (a.style === p.style) || hash(a.id) - hash(b.id))
    .slice(0,30).map(q => q.tracks.slice(0,100));
  const trials = [];
  for (let mask = 0; mask < 4; mask++) {
    const rows = mask ? p.tracks.slice().sort((a,b) => hash(mask+p.id+a.id) - hash(mask+p.id+b.id)) : p.tracks;
    const withheld = new Set(rows.slice(-20));
    const past = policies.map(method => Object.assign([], { hits: new Set() },
      method === "exposure" ? { playlist: Core.createPlaylist({ name: "Rotation", capacity: 250 }), recordings: new Map() } : {})), masks = [];
    for (let round = 1; round <= 6; round++)
      masks.push(trial(neighbors, p.tracks.filter(t => !withheld.has(t)), [...withheld], round, past));
    trials.push(policies.map((_,i) => [
      ...masks[0][i].map((_,k) => mean(masks.map(m => m[i][k]))),
      new Set(past[i].flat()).size,
      masks[0][i][0], masks[0][i][1], past[i].hits.size / 20
    ]));
  }
  results.push({ n:p.tracks.length - 20, metrics: policies.map((_,i) => trials[0][i].map((_,k) => mean(trials.map(t => t[i][k])))) });
}
// The playlist, not a mask or round, is the bootstrap unit.
function stats(rows) {
  console.log(split, rows.length, "targets", pool.length, "reference playlists");
  for (const [k, metric] of ["nDCG@20", "Recall@20", "Artists", "Count", "Unique@120", "First nDCG", "First recall", "Unique recall"].entries()) {
    const base = rows.map(x => x.metrics[0][k]), changed = rows.map(x => x.metrics[1][k]);
    const v = changed.map((x,i) => x-base[i]);
    let state = 173;
    const pick = () => v[Math.floor(((state = (Math.imul(state,1664525) + 1013904223) >>> 0) / 2**32) * v.length)];
    const ci = Array.from({length: 10000}, () => mean(v.map(pick))).sort((a,b) => a-b);
    console.log(metric, ...[mean(base), mean(changed), mean(v), ci[250], ci[9749]].map(x => x.toFixed(6)));
  }
}
stats(results);
for (const group of [results.filter(r => r.n <= 60),results.filter(r => r.n > 60)]) if(group.length) stats(group);
