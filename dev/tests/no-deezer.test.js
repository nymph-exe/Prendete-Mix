// No single catalog stops MIXER (compendium O01, owner 14 Dec 2026). Deezer unreachable: after two hard failures its requests fail at
// once (no waiting out retries) and the health check says so; any answer clears it. Apple Music: an artist's own best-known songs by
// name (no guest spots, one version each), and Apple's artist IDs remembered. Network stubbed: nothing leaves this machine.
const APP = __dirname + "/../../app";
let mode = "down"; const calls = { dz: 0, it: 0 };
globalThis.fetch = async url => { url = String(url);
  if (url.includes("api.deezer.com")) { calls.dz++; if (mode === "down") throw new Error("network"); return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ data: [{ id: 1, name: "Pop" }] }) }; }
  if (url.includes("itunes.apple.com/search") && url.includes("entity=song")) { calls.it++; return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ results: /Song%209/.test(url) ? [] : [{ kind: "song", trackId: 91, trackName: "Song 1", artistName: "Artist 1", artistId: 7, trackTimeMillis: 200000, previewUrl: "https://audio-ssl.itunes.apple.com/p91.m4a" }] }) }; }
  if (url.includes("itunes.apple.com/search") && url.includes("musicArtist")) { calls.it++; return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ results: [{ artistId: 77, artistName: "Karol G" }, { artistId: 78, artistName: "Karol G Tribute" }] }) }; }
  if (url.includes("itunes.apple.com/lookup")) { calls.it++; const S = (id, t, a) => ({ kind: "song", trackId: id, trackName: t, artistName: a, artistId: 77, trackTimeMillis: 200000, previewUrl: "https://audio-ssl.itunes.apple.com/p" + id + ".m4a" });
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ results: [{ wrapperType: "artist", artistId: 77 }, S(1, "TQG", "KAROL G & Shakira"), S(2, "Song With Guest", "Other Star, KAROL G"), S(3, "PROVENZA", "KAROL G"), S(4, "PROVENZA", "KAROL G"), S(5, "Bichota", "KAROL G")] }) }; }
  throw new Error("unexpected " + url); };
globalThis.Core = require(APP + "/core.js"); const C = require(APP + "/catalog.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
(async () => {
  ok("Deezer starts out reachable", C.deezerDown() === false);
  await C.Deezer.search("a", 1).catch(() => null); await C.Deezer.search("b", 1).catch(() => null);
  ok("two hard failures in a row: Deezer is down", C.deezerDown() === true);
  const n0 = calls.dz, t0 = Date.now(); let code = null; try { await C.Deezer.search("c", 1); } catch (e) { code = e.code; }
  ok("while down, a request fails at once without asking Deezer", code === "DZDOWN" && calls.dz === n0 && Date.now() - t0 < 50, { code, asked: calls.dz - n0 });
  const nn = C.net(); await C.Deezer.search("d", 1).catch(() => null); const nn2 = C.net();
  ok("…and isn't counted as a request made or failed (the run says Deezer wasn't answering instead)", JSON.stringify(nn) === JSON.stringify(nn2), [nn, nn2]);
  ok("the health check says unreachable at once", (await C.deezerReachable()) === false);
  const top = await C.ITunes.topSongs("Karol G", 10);
  ok("Apple: the artist's own songs, one version each, no guest spots", JSON.stringify(top.map(t => t.t)) === JSON.stringify(["TQG", "PROVENZA", "Bichota"]), top.map(t => t.t + " / " + t.a));
  ok("…as Apple Music songs with their previews", top.every(t => /^it:\d+$/.test(t.id) && /^https:/.test(t.prev)), top.map(t => t.id));
  const n1 = calls.it; await C.ITunes.artistId("Karol G"); ok("Apple's artist ID is remembered (no second search)", calls.it === n1, calls.it - n1);
  ok("no artist of exactly that name: none", (await C.ITunes.artistId("Karol")) === null);
  const n2 = calls.it; await Promise.all([C.ITunes.topSongs("Karol G", 10), C.ITunes.topSongs("Karol G", 10)]);
  ok("an artist's best-known songs are asked for once this visit", calls.it === n2, calls.it - n2);
  const n3 = calls.it, f1 = await C.ITunes.find("Song 1", "Artist 1"), n4 = calls.it, f2 = await C.ITunes.find("Song 1", "Artist 1");
  ok("a song found on Apple by title and artist is remembered (asked once)", f1 && f2 && f1.id === f2.id && n4 - n3 === 1 && calls.it === n4, [n4 - n3, calls.it - n4]);
  const n5 = calls.it; await C.ITunes.find("Song 9", "Artist 1"); const n6 = calls.it; const f3 = await C.ITunes.find("Song 9", "Artist 1");
  ok("…and so is a song Apple doesn't have", f3 === null && n6 - n5 === 1 && calls.it === n6, [n6 - n5, calls.it - n6]);
  mode = "up"; const now0 = Date.now; Date.now = () => now0() + 4 * 60e3;
  ok("after the rest, the health check asks again and Deezer is back", (await C.deezerReachable()) === true && C.deezerDown() === false);
  Date.now = now0;
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
})();
