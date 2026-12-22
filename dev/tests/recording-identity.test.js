// Replay the observed collision, including both response orders. No network or credentials.
"use strict";
const C = require("../../app/core.js"), Cat = require("../../app/catalog.js");
const Sp = require("../../app/spotify.js"), E = require("../../app/engines.js");
let pass = 0;
function ok(name, value) {
  if (!value) throw Error(name);
  console.log("ok  " + name); pass++;
}
const isrc = "USUG12400910", original = "6AI3ezQ4o3HUoP6Dhudph3", other = "3DuwWefONx2FEgFafeHObv";
const release = (id, sp, trackTitle, name, durationMs, popularity) =>
  ({ id, isrc, href: "https://open.spotify.com/track/" + sp, trackTitle, artists: [{ name }], durationMs, popularity });
const a = release("first", original, "Not Like Us", "Kendrick Lamar", 274192, 87);
const b = release("second", other, "not like cheddar", "Bellamy ranger", 48018, 27);
const sound = ({ id, href }, tempo, energy) => ({ id, href, isrc, tempo, energy });
const first = sound(a, 101.061, .472), second = sound(b, 69.471, .459);
const track = x => ({ id: "dz:" + x.id, t: x.trackTitle, a: x.artists[0].name, isrc, dur: Math.round(x.durationMs / 1000) });
const reply = data => ({ ok: true, status: 200, json: async () => data });
let rows = [a, b], audio = [first, second], calls = 0;
const provider = async url => {
  calls++;
  if (!url.startsWith("https://api.reccobeats.com/v1/")) throw Error("unexpected request");
  const content = url.includes("/track?") ? rows : audio;
  if (!content) throw Error("unreachable");
  return reply({ content });
};
global.fetch = provider;
(async () => {
  const t = track(a), u = track(b);
  t.f = { e: .459, bpm: 69.471, sp: b.href, pop: 27 };
  await E.featuresFor([t, u]);
  ok("a legacy link and its measurements are replaced together", t.f?.e === .472 && t.f.bpm === 101.061 && t.f.sp === a.href && t.f.pop === 87);
  ok("the same code can simultaneously describe a different track", u.f?.bpm === 69.471 && u.f.sp === b.href && u.f.pop === 27 && calls === 2);
  ok("a shared code cannot merge unrelated playlist decisions", !C.sameRecording(t, u));
  const pl = C.createPlaylist({ name: "Identity", direction: {}, capacity: 20 });
  const get = id => id === t.id ? t : u;
  C.appendCandidates(pl, [t], {}, get);
  C.skip(pl, [t.id], get);
  ok("one Skip pauses only the matching artist and song", C.cooling(pl, t) && !C.cooling(pl, u));
  const stored = C.checkTrack(JSON.parse(JSON.stringify(t)));
  await E.featuresFor([stored]);
  ok("a checked binding survives a reload without more traffic", calls === 2 && stored.f.sp === a.href);
  ok("old catalog sound cannot steer a new session", !C.checkTrack({ ...t, f: { e: .459, sp: b.href } }).f);
  const preview = C.checkTrack({ ...t, f: { e: .6, est: 1, sp: b.href, pop: 27 } });
  ok("a preview keeps its own measurements, dropping old links and popularity", preview.f.e === .6 && !preview.f.sp && !preview.f.pop);
  rows = [b, a];
  const map = await Cat.ReccoBeats.features([isrc]);
  ok("a colliding code has no single default answer", !map.has(isrc));
  ok("catalog order cannot cross the two releases", map.forTrack(t).bpm === first.tempo && map.forTrack(u).bpm === second.tempo);
  audio.reverse();
  const reversed = await Cat.ReccoBeats.features([isrc]);
  ok("audio response order cannot change artist or tempo", reversed.forTrack(t).sp === a.href && reversed.forTrack(t).bpm === first.tempo);
  audio = [second, { ...first, href: b.href }];
  const partial = track(a);
  await E.featuresFor([partial]);
  ok("conflicting ID and link cannot attach the other song's sound", partial.f.none && !partial.f.e && partial.f.sp === a.href && partial.f.pop === 87);
  rows = [b]; audio = [second];
  const wrongOnly = track(a);
  await E.featuresFor([wrongOnly]);
  ok("a single contradictory candidate supplies neither Spotify ID nor measurements", wrongOnly.f.none && !wrongOnly.f.sp && wrongOnly.f.pop == null);
  rows = null;
  const timeout = track(a);
  await E.featuresFor([timeout]);
  ok("metadata failure leaves audio unconfirmed and retryable", !timeout.f);
  const pair = { ...t, a: "Artist A; Artist B" }, swap = { ...t, a: "Artist B; Artist A" };
  ok("reversed joint billing needs identical credits, duration and code", Sp.same(pair, swap) &&
    !Sp.same(pair, { ...swap, dur: t.dur + 3 }) && !Sp.same(pair, { ...swap, isrc: null }) && !Sp.same(pair, { ...swap, a: swap.a + "; C" }));
  const feat = { t: "Song (feat. B & C)", a: "A" };
  ok("an ampersand credit needs both guests in the artist list", Sp.same(feat, { t: "Song", a: "A; B; C" }) && !Sp.same(feat, { t: "Song", a: "A; B" }));
  const writes = [], reads = [];
  Sp.configure({ id: "0".repeat(32), tok: { at: "test", rt: "test", exp: Date.now() + 3600000 } });
  global.fetch = async (url, opt = {}) => {
    const path = new URL(url).pathname;
    if (path === "/v1/tracks/" + original) {
      reads.push(path);
      return reply({ id: original, name: a.trackTitle, artists: a.artists, duration_ms: a.durationMs, external_ids: { isrc }, explicit: true });
    }
    if (path === "/v1/me/playlists") return reply({ id: "example" });
    if (path === "/v1/playlists/example/items") { writes.push([opt.method, ...JSON.parse(opt.body).uris]); return reply({ snapshot_id: "new" }); }
    throw Error("unexpected request");
  };
  ok("provider evidence alone never counts as Spotify verification", !Sp.verified(t));
  await Sp.savePlaylist({ name: "Replay", tracks: [t] });
  await Sp.savePlaylist({ id: "example", name: "Replay", tracks: [t] });
  ok("Save and Update verify and transfer the original recording", reads.length === 1 && Sp.verified(t) &&
    JSON.stringify(writes) === JSON.stringify([["POST", "spotify:track:" + original], ["PUT", "spotify:track:" + original]]));
  console.log("\n" + pass + " passed, 0 failed");
})().catch(error => { console.error("FAIL", error); process.exitCode = 1; });
