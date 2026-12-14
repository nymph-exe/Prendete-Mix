// Preview links: Deezer's stop working about 15 minutes after Deezer hands them out, and each says when it ends (exp=). A link is
// judged by that end, not by a fixed age; one ending soon is asked of Deezer again before it's heard. Before 13 Dec 2026 links
// were trusted for 30 minutes when heard (3 hours when played), so links 15–30 minutes old were heard as nothing.
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); globalThis.Catalog = require(APP + "/catalog.js"); globalThis.Themes = require(APP + "/themes.js");
const C = globalThis.Catalog, E = require(APP + "/engines.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
const link = (endsInMs, id = 1) => `https://cdnt-preview.dzcdn.net/api/1/1/a/b/c/${id}.mp3?hdnea=exp=${Math.round((Date.now() + endsInMs) / 1000)}~acl=/api/1/1/a/b/c/${id}.mp3*~data=user_id=0,application_id=42~hmac=00`;
let asked = [];
globalThis.fetch = async url => { const u = String(url); asked.push(u);
  const m = u.match(/api\.deezer\.com\/track\/(\d+)$/); if (m) return { ok: true, status: 200, json: async () => ({ id: +m[1], title: "Song 1", readable: true, preview: link(15 * 60e3, +m[1]), artist: { id: 5, name: "Artist 1" }, album: { title: "A" } }) };
  return { ok: false, status: 404, headers: { get: () => null }, json: async () => null }; };
(async () => {
  const has = ["prevLeft", "freshPrev"].filter(k => typeof C[k] !== "function");
  ok("the catalog judges preview links (prevLeft, freshPrev)", !has.length, has);
  if (has.length) { console.log(`${pass} passed, ${fail} failed`); process.exitCode = 1; return; }

  /* how long a link has left: from the link itself */
  const near = (a, b) => Math.abs(a - b) < 2000;
  ok("a link ending in 5 minutes has 5 minutes left", near(C.prevLeft({ prev: link(5 * 60e3) }), 5 * 60e3));
  ok("a link that ended has none left, whatever age the song claims", C.prevLeft({ prev: link(-60e3), prevAt: Date.now() }) < 0);
  ok("a link fetched 20 minutes ago (exp passed) is over, though under the old 30-minute rule", C.prevLeft({ prev: link(-5 * 60e3), prevAt: Date.now() - 20 * 60e3 }) < 0);
  ok("an Apple preview doesn't end", C.prevLeft({ prev: "https://audio-ssl.itunes.apple.com/itunes-assets/x.m4a" }) === Infinity);
  ok("a Deezer link without its end: 15 minutes from when it was fetched", near(C.prevLeft({ prev: "https://cdnt-preview.dzcdn.net/x.mp3", prevAt: Date.now() - 5 * 60e3 }), 10 * 60e3));
  ok("no link: nothing left", C.prevLeft({ prev: null }) === 0 && C.prevLeft(null) === 0);

  /* a link asked for again only when it ends soon */
  asked = []; const live = { dz: 11, prev: link(10 * 60e3, 11) }; const u1 = await C.freshPrev(live);
  ok("a link with time left is used as it is", u1 === live.prev && asked.length === 0, asked);
  asked = []; const over = { dz: 12, prev: link(-60e3, 12), prevAt: Date.now() - 16 * 60e3 }; const u2 = await C.freshPrev(over);
  ok("a link that ended is asked for again", asked.length === 1 && /track\/12$/.test(asked[0]) && u2 === over.prev && C.prevLeft(over) > 14 * 60e3 && Date.now() - over.prevAt < 5000, { asked, prev: over.prev });
  asked = []; const soon = { id: "dz:13", prev: link(30e3, 13) }; await C.freshPrev(soon);
  ok("a link ending within 90 s is asked for again, by the song's id when it has no dz", asked.length === 1 && /track\/13$/.test(asked[0]), asked);
  asked = []; const apple = { id: "it:5", prev: "https://audio-ssl.itunes.apple.com/x.m4a" }; await C.freshPrev(apple);
  ok("an Apple preview is never asked for again", asked.length === 0, asked);
  asked = []; const artist = { id: 4242, prev: link(-60e3) }; const u3 = await C.freshPrev(artist);
  ok("something that isn't a Deezer song (an artist id) is left as it is", asked.length === 0 && u3 === artist.prev, asked);

  /* listening: a song whose link ended is heard on a fresh link, not on the dead one */
  const heard = []; const snd = { ready: async () => {}, fromUrl: async url => { heard.push(url); return [{ genre: "Latin", style: "Reggaeton", p: .8 }]; } };
  const S = { want: [], broad: [], notS: ["reggaeton"], taste: [], ref: .3, strict: false, info: false };
  asked = []; const dead = link(-2 * 60e3, 21);
  await E.earListen([{ id: "dz:21", prev: dead, t: "Song 1", a: "Artist 1" }], S, E.runTrace(null, "test"), snd, { n: 5 });
  ok("a song whose link ended is heard on a fresh link", heard.length === 1 && heard[0] !== dead && C.prevLeft({ prev: heard[0] }) > 14 * 60e3 && asked.length === 1, { heard, asked });
  heard.length = 0; asked = []; const good = link(8 * 60e3, 22);
  await E.earListen([{ id: "dz:22", prev: good, t: "Song 2", a: "Artist 1" }], S, E.runTrace(null, "test"), snd, { n: 5 });
  ok("a song whose link works is heard on it, with no extra request", heard[0] === good && asked.length === 0, { heard, asked });

  console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(e => { console.log("FAIL crashed", e && e.stack); console.log(`${pass} passed, ${fail + 1} failed`); process.exit(1); });
