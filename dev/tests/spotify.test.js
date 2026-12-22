// Spotify: sign-in (PKCE), token renewal, exact matching, saving playlists and the merged catalog search, with no network
// (fetch, the page address and storage are stubbed). The Client ID here is made up.
const APP = __dirname + "/../../app";
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
const store = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m }; };
let href = "https://nymph-exe.github.io/Prendete-Mix/index.html#/settings", assigned = null;
const loc = { get href() { return href; }, get origin() { return new URL(href).origin; }, get pathname() { return new URL(href).pathname; }, get hash() { return new URL(href).hash; }, get search() { return new URL(href).search; }, assign: u => { assigned = u; } };
Object.assign(globalThis, { location: loc, sessionStorage: store(), localStorage: store(), history: { replaceState: (a, b, u) => { href = new URL(u, href).href; } } });
const SP = require(APP + "/spotify.js");
const ID = "0123456789abcdef0123456789abcdef";
const calls = []; let tokN = 0, rotateBad = false, refuse429 = 1;
const reply = (status, body, hdr = {}) => ({ ok: status < 400, status, headers: { get: k => hdr[k] || null }, json: async () => body });
const T = (id, name, artist, isrc, explicit, ms = 200000) => ({ id, name, artists: [{ id: "a" + id, name: artist }], external_ids: { isrc }, explicit, duration_ms: ms, album: { name: "Al", release_date: "2019-02-08", images: [{ url: "https://i/" + id }] }, external_urls: { spotify: "https://open.spotify.com/track/" + id } });
globalThis.fetch = async (url, o = {}) => { const u = new URL(url); calls.push({ u, o }); if (globalThis.__hook) { const h = globalThis.__hook(u, o); if (h) return h; }
  if (u.pathname === "/api/token") { const b = new URLSearchParams(o.body);
    if (b.get("grant_type") === "authorization_code") return b.get("code_verifier") && b.get("code") === "C1" ? reply(200, { access_token: "AT" + ++tokN, refresh_token: "RT1", expires_in: 3600 }) : reply(400, { error: "invalid_grant" });
    if (b.get("grant_type") === "refresh_token") return rotateBad ? reply(400, { error: "invalid_grant", error_description: "Refresh token revoked" }) : reply(200, { access_token: "AT" + ++tokN, refresh_token: "RT" + (tokN + 1), expires_in: 3600 });
  }
  const auth = (o.headers || {}).Authorization;
  if (auth === "Bearer AT1" && u.pathname === "/v1/me" && refuse429) return reply(401, { error: { status: 401, message: "The access token expired" } });
  if (u.pathname === "/v1/me") return reply(200, { id: "tester", display_name: "Tester" });
  if (u.pathname === "/v1/search") { const q = u.searchParams.get("q");
    if (q === "isrc:USUM71900764") return reply(200, { tracks: { items: [T("7rings0000000000000000", "7 rings", "Ariana Grande", "USUM71900764", true)] } });
    if (/Mayores/.test(q)) return reply(200, { tracks: { items: [T("may000000000000000000a", "Mayores (Remix)", "Becky G", "X1", true, 240000), T("may000000000000000000b", "Mayores", "Becky G; Bad Bunny", "USSD11700287", true, 202000)] } });
    if (/Nowhere/.test(q)) return reply(200, { tracks: { items: [] } });
    if (u.searchParams.get("type") === "artist") return reply(200, { artists: { items: [{ name: "Young Miko", genres: ["trap latino", "reggaeton"] }] } });
    if (q === "slow 429" && refuse429-- > 0) return reply(429, {}, { "Retry-After": "0" });
    return reply(200, { tracks: { items: [T("only00000000000000000x", "Only On Spotify", "Someone", "QZ0000000001", false)] } }); }
  if (u.pathname === "/v1/tracks/rb0000000000000000000z") return reply(200, T("rb0000000000000000000z", "Linked", "Ana", "RB1", false));
  if (u.pathname === "/v1/me/playlists" && o.method === "POST") return reply(201, { id: "PL1", external_urls: { spotify: "https://open.spotify.com/playlist/PL1" } });
  if (/\/v1\/playlists\/PL1\/items/.test(u.pathname)) return reply(201, { snapshot_id: "s" });
  if (/\/v1\/playlists\/GONE\/items/.test(u.pathname)) return reply(404, { error: { status: 404, message: "Not found" } });
  return reply(404, { error: { message: "no route " + u.pathname } }); };
(async () => {
  let saved = null; SP.configure({ id: ID, tok: null, save: t => { saved = t; } });
  ok("the redirect address is this page without index.html", SP.redirectUri() === "https://nymph-exe.github.io/Prendete-Mix/");
  ok("not ready before signing in", !SP.ready());
  await SP.connect("#/settings"); const a = new URL(assigned);
  ok("sign-in goes to Spotify with PKCE and no secret", a.origin === "https://accounts.spotify.com" && a.searchParams.get("code_challenge_method") === "S256" && a.searchParams.get("code_challenge").length === 43 && a.searchParams.get("client_id") === ID && !a.searchParams.has("client_secret"), assigned);
  ok("it asks for playlist and library access", /playlist-modify-private/.test(a.searchParams.get("scope")) && /user-top-read/.test(a.searchParams.get("scope")));
  href = "https://nymph-exe.github.io/Prendete-Mix/?code=C1&state=WRONG"; let r = await SP.finish();
  ok("a sign-in from somewhere else is refused", r && r.error && !SP.ready(), r);
  await SP.connect("#/p/x/playlist"); const st = new URL(assigned).searchParams.get("state");
  href = `https://nymph-exe.github.io/Prendete-Mix/?code=C1&state=${st}`; r = await SP.finish();
  ok("coming back signs in", r && r.ok && SP.ready() && saved && saved.rt === "RT1", r);
  ok("the code is cleaned out of the address and the page returns where it was", href === "https://nymph-exe.github.io/Prendete-Mix/#/p/x/playlist", href);
  ok("the code exchange sends the verifier, not a secret", (() => { const b = new URLSearchParams(calls.find(c => c.u.pathname === "/api/token").o.body); return b.get("code_verifier").length === 64 && !b.has("client_secret"); })());
  href = "https://nymph-exe.github.io/Prendete-Mix/?error=access_denied&state=x"; sessionStorage.setItem("mixer-sp-pkce", JSON.stringify({ state: "x" }));
  ok("cancelling on Spotify says so", (await SP.finish()).error === "Spotify sign-in was cancelled.");
  const me = await SP.me(); ok("an expired token is renewed once and the request repeated", me.display_name === "Tester" && saved.at === "AT2", saved);
  const t7 = { id: "dz:1", t: "7 rings", a: "Ariana Grande", isrc: "USUM71900764", exp: "" };
  await SP.match(t7); ok("a song with an ISRC is matched by it", t7.spid === "7rings0000000000000000" && t7.spl === "https://open.spotify.com/track/7rings0000000000000000" && t7.exp === "explicit" && t7.spx === 1, t7);
  const may = { id: "dz:2", t: "Mayores", a: "Becky G; Bad Bunny", dur: 203 };
  await SP.match(may); ok("without an ISRC: same title and artist and length, not the remix", may.spid === "may000000000000000000b" && may.isrc === "USSD11700287", may);
  const n = calls.length; const may2 = { id: "dz:2", t: "Mayores", a: "Becky G" }; await SP.match(may2);
  ok("a match is remembered (no second request)", calls.length === n && may2.spid === "may000000000000000000b");
  const none = { id: "dz:3", t: "Nowhere Song", a: "Nobody" }; await SP.match(none); const n2 = calls.length; await SP.match({ id: "dz:3", t: "Nowhere Song", a: "Nobody" });
  ok("a song Spotify lacks is remembered as missing", !none.spid && calls.length === n2);
  const rb = { id: "dz:4", t: "Linked", a: "Ana", f: { sp: "https://open.spotify.com/track/rb0000000000000000000z" } }; await SP.match(rb);
  ok("ReccoBeats' Spotify link is used directly", rb.spid === "rb0000000000000000000z" && rb.spx === 0 && !rb.exp, rb);
  ok("Spotify's 'not explicit' isn't shown as a clean edit", rb.exp === undefined || rb.exp === "");
  /* exact matching: a similar title, another version, the other explicit/clean edit or a different length is not the same recording */
  const only = items => ({ tracks: { items } });
  globalThis.__hook = (u, o) => { if (u.pathname !== "/v1/search") return null; const q = u.searchParams.get("q") || "";
    if (/track:Stay artist/.test(q)) return reply(200, only([T("stay00000000000000000a", "Stay With Me", "Rihanna", "S1", false)]));
    if (/track:34\+35/.test(q)) return reply(200, only([T("ari000000000000000000r", "34+35 (Remix)", "Ariana Grande", "R1", true, 200000)]));
    if (/track:Kept/.test(q)) return reply(200, only([T("kept00000000000000000c", "Kept", "Edit Band", "K1", false, 200000)]));
    if (/track:Long/.test(q)) return reply(200, only([T("long00000000000000000l", "Long", "Len", "L1", false, 260000)]));
    if (/track:夜に駆ける/.test(q)) return reply(200, only([T("yoru00000000000000000j", "夜に駆ける", "YOASOBI", "J1", false, 261000)]));
    if (/track:Flaky/.test(q)) return reply(500, { error: { message: "busy" } });
    return null; };
  const stay = { id: "dz:40", t: "Stay", a: "Rihanna" }; await SP.match(stay); ok("'Stay' is not matched to 'Stay With Me'", !stay.spid, stay);
  const ari = { id: "dz:41", t: "34+35", a: "Ariana Grande", dur: 173 }; await SP.match(ari); ok("an original is not matched to its remix", !ari.spid, ari);
  const kept = { id: "dz:42", t: "Kept", a: "Edit Band", exp: "explicit", dur: 200 }; await SP.match(kept); ok("an explicit song is not matched to a non-explicit one", !kept.spid, kept);
  const lng = { id: "dz:43", t: "Long", a: "Len", dur: 200 }; await SP.match(lng); ok("a cut a minute longer is not the same recording", !lng.spid, lng);
  const jp = { id: "dz:44", t: "夜に駆ける", a: "YOASOBI", dur: 261 }; await SP.match(jp); ok("a Japanese title matches exactly", jp.spid === "yoru00000000000000000j", jp);
  const fl = { id: "dz:45", t: "Flaky", a: "Net" }; await SP.match(fl); const nf = calls.length; await SP.match({ id: "dz:45", t: "Flaky", a: "Net" });
  ok("a failed search isn't remembered as 'not on Spotify'", !fl.spid && calls.length > nf);
  const old = { id: "dz:46", t: "Stay", a: "Rihanna", spid: "stay00000000000000000a" }; await SP.match(old);
  ok("a link from the older, looser matching is checked again and dropped when it isn't the same recording", !old.spid, old);
  globalThis.__hook = null;
  ok("artist genres by exact name", JSON.stringify(await SP.artistGenres("Young Miko")) === JSON.stringify(["trap latino", "reggaeton"]));
  ok("artist genres: a different name gives nothing", (await SP.artistGenres("Young M")) === null);
  refuse429 = 1; const sl = await SP.searchTracks("slow 429"); ok("a busy answer (429) waits and tries again", sl.length === 1);
  const list = [t7, may, none, ...Array.from({ length: 150 }, (_, i) => ({ id: "x" + i, t: "Filler " + i, a: "Someone", spid: "f" + String(i).padStart(21, "0"), spv: 3, spProof: { sp: "f" + String(i).padStart(21, "0"), t: "Filler " + i, a: "Someone" } }))];
  const res = await SP.savePlaylist({ name: "Préndete 🔥", tracks: list });
  const posts = calls.filter(c => /playlists\/PL1\/items/.test(c.u.pathname)).map(c => JSON.parse(c.o.body).uris.length);
  ok("saving makes a private playlist and adds songs 100 at a time", res.id === "PL1" && JSON.stringify(posts) === "[100,52]" && JSON.parse(calls.find(c => c.u.pathname === "/v1/me/playlists").o.body).public === false, posts);
  ok("songs Spotify lacks are listed", res.added === 152 && res.missing.length === 1 && res.missing[0].t === "Nowhere Song", res);
  const c0 = calls.length; const upd = await SP.savePlaylist({ name: "Préndete 🔥", tracks: list.slice(0, 2), id: "PL1" });
  const put = calls.slice(c0).find(c => c.o.method === "PUT"); ok("updating replaces the songs of the same playlist", upd.id === "PL1" && put && JSON.parse(put.o.body).uris.length === 2 && !calls.slice(c0).some(c => c.u.pathname === "/v1/me/playlists"));
  const gone = await SP.savePlaylist({ name: "X", tracks: list.slice(0, 2), id: "GONE" }); ok("a playlist deleted on Spotify is made again", gone.id === "PL1");
  // Regression for an unrelated recording supplied by a cached link, a provider link or an ISRC lookup.
  const badId = "z".repeat(22), goodId = "a".repeat(22);
  const desired = { t: "Not Like Us", a: "Kendrick Lamar", dur: 274, exp: "explicit" };
  const right = T(goodId, desired.t, desired.a, "TEST00000001", true, 274000);
  const wrong = T(badId, "Not Like Cheddar", "Unrelated artist", "TEST00000001", true, 274000);
  const candidate = (id, fields) => ({ id, ...desired, ...fields });
  let allow = true;
  globalThis.__hook = u => {
    if (u.pathname === "/v1/tracks/" + badId) return reply(200, wrong);
    if (u.pathname === "/v1/search") return reply(200, only(allow && u.searchParams.get("q").startsWith("track:") ? [wrong, right] : [wrong]));
  };
  for (const [id, fields] of [
    ["old", { spid: badId, spv: 2 }], ["isrc", { isrc: "TEST00000001" }],
    ["link", { f: { sp: "https://open.spotify.com/track/" + badId } }],
    ["cache", { spid: badId, spv: 3, spProof: SP.parse(wrong) }]
  ]) {
    const begin = calls.length;
    await SP.savePlaylist({ name: "Test", id: id === "link" ? undefined : "PL1", tracks: [candidate(id, fields)] });
    const sent = calls.slice(begin).find(c => c.u.pathname.endsWith("/items"));
    ok("direct save checks the " + id + " route and sends only the right track", sent && JSON.parse(sent.o.body).uris.join() === "spotify:track:" + goodId);
  }
  ok("a shared guest alone cannot identify an artist", !SP.same({ ...desired, a: desired.a + "; Common" }, { ...desired, a: "Other; Common" }));
  ok("even a matching code cannot override a different title", !SP.same(candidate("x", { isrc: "TEST00000001" }), SP.parse(wrong)));
  ok("conflicting codes stay unmatched", !SP.same(candidate("x", { isrc: "TEST00000002" }), SP.parse(right)));
  ok("a featured credit can move from title to artist list", SP.same({ t: "X (feat. B)", a: "A" }, { t: "X", a: "A; B" }));
  allow = false;
  const beforeWrites = calls.length;
  const empty = await SP.savePlaylist({ id: "PL1", tracks: [candidate("wrong-only")] }).catch(e => e);
  const missing = candidate("missing");
  const partial = await SP.savePlaylist({ id: "PL1", tracks: [t7, missing], confirmPartial: async rows => rows[0] !== missing }).catch(e => e);
  const stale = await SP.savePlaylist({ id: "PL1", tracks: [t7], current: async () => false }).catch(e => e);
  ok("unverified, cancelled or stale replacements never write", /No songs matched/.test(empty.message) && partial.code === "CANCELLED" &&
    /changed/.test(stale.message) && !calls.slice(beforeWrites).some(c => ["PUT", "POST"].includes(c.o.method)));
  globalThis.__hook = null;
  // Direct transfers may need the same plain title / artist query a CSV importer gets.
  const routeTrack = (id, fields = {}) => ({ id, ...desired, ...fields });
  const backup = "d".repeat(22);
  const plain = T(goodId, desired.t, desired.a, "USUG12400910", true, 274000);
  const alt = T(backup, desired.t, desired.a, "USUG12400911", true, 274000);
  const noWrite = start => !calls.slice(start).some(c => ["POST", "PUT"].includes(c.o.method));
  let retries = 0;
  globalThis.__hook = u => {
    if (u.pathname !== "/v1/search") return;
    const query = u.searchParams.get("q");
    if (query === "Not Like Us Kendrick Lamar") {
      if (!retries++) return reply(503, {});
      return reply(200, only([wrong, { ...plain, id:badId, is_playable:false }, alt, plain]));
    }
    return reply(200, only([wrong]));
  };
  const start = calls.length;
  const direct = routeTrack("fallback", { isrc:"USUG12400910" });
  await SP.savePlaylist({ name:"Test", tracks:[direct] });
  const savedItems = calls.slice(start).find(c => c.u.pathname.endsWith("/items"));
  ok("plain search recovers the correct song after a busy response and bad structured results",
    retries === 2 && JSON.parse(savedItems.o.body).uris.join() === "spotify:track:" + goodId);
  ok("unplayable, restricted and local tracks are never attached", ["is_playable", "is_local", "restrictions"].every(k =>
    !SP.attach(routeTrack(k), SP.parse({ ...plain, [k]:k === "is_local" ? true : k === "is_playable" ? false : {reason:"market"} }))));
  const fallbackStart = calls.length;
  globalThis.__hook = u => u.pathname === "/v1/search" ? reply(200, only([wrong,alt])) : null;
  const uncertain = routeTrack("uncertain",{isrc:plain.external_ids.isrc});
  const result = await SP.savePlaylist({ id:"PL1", tracks:[direct, uncertain], review: async () => null }).catch(e=>e);
  ok("a conflict requires review and cancelling leaves the remote playlist intact", result.code === "CANCELLED" && noWrite(fallbackStart));
  const restore = calls.length;
  await SP.savePlaylist({ id:"PL1", tracks:[direct, uncertain,t7], review: async rows => new Map([[rows[0], SP.parse(alt)]]) });
  const order = JSON.parse(calls.slice(restore).find(c=>c.o.method === "PUT").o.body).uris;
  ok("a manual choice keeps its position and cannot poison the automatic cache", order.join() === [goodId,backup,t7.spid].map(id=>"spotify:track:"+id).join() && !SP.verified(uncertain));
  const blockedStart = calls.length;
  globalThis.__hook = u => u.pathname === "/v1/search" ? reply(200,only([])) : /\/playlists\/PL1\/items/.test(u.pathname) ? reply(403,{}) : null;
  const denied = await SP.savePlaylist({ id:"PL1", tracks:[direct] }).catch(e=>e);
  ok("a forbidden update cannot silently create a second playlist", denied.status === 403 && !calls.slice(blockedStart).some(c=>c.o.method === "POST"));
  globalThis.__hook = null;
  // No implicit replacement when data changes between review and dispatch.
  const staleStart = calls.length;
  const changed = { ...direct };
  const midway = await SP.savePlaylist({id:"PL1", tracks:[changed,uncertain], review:async()=>{
    changed.t = "Another song";
    return new Map();
  }}).catch(e=>e);
  ok("a changed automatic match cancels even after review", /changed/.test(midway.message) && noWrite(staleStart));
  let reviewed = false;
  globalThis.__hook = u => u.pathname === "/v1/search" ? reply(503,{}) : null;
  const offline = await SP.savePlaylist({id:"PL1", tracks:[direct,routeTrack("service-miss")], review:async(m,n,failed)=>{
    reviewed = m.length === 1 && n === 1 && failed.has(m[0]);
    return null;
  }}).catch(e=>e);
  ok("isolated service failures are identified in review without a write",reviewed && offline.code === "CANCELLED" && noWrite(staleStart));
  globalThis.__hook = u => u.pathname === "/v1/search" ? reply(200,only(u.searchParams.get("q") === "not like us Kendrick Lamar" ? [plain] : [])) : null;
  const decorated = routeTrack("edition", { t:"Not Like Us (Explicit)" });
  await SP.match(decorated, true);
  ok("a credit-free query recovers compatible edition formatting", SP.verified(decorated) && decorated.spid === goodId);
  globalThis.__hook = null;
  /* the merged search: one song from three catalogs becomes one record */
  globalThis.Core = require(APP + "/core.js"); globalThis.Spotify = SP; const C = require(APP + "/catalog.js");
  C.Deezer.search = async () => [{ id: "dz:10", dz: 10, t: "Mayores", a: "Becky G; Bad Bunny", aid: [1], isrc: null, exp: "", prev: "https://cdn/p.mp3", rank: 900000, dur: 202 }];
  C.ITunes.search = async () => [{ id: "it:20", it: 20, t: "Mayores", a: "Becky G & Bad Bunny", aid: [], exp: "explicit", link: "https://music.apple.com/x", dur: 202 }, { id: "it:21", it: 21, t: "Apple Only", a: "Becky G", aid: [], exp: "" }];
  C.Deezer.byIsrc = async isrc => isrc === "QZ0000000001" ? { id: "dz:30", dz: 30, t: "Only On Spotify", a: "Someone", aid: [3], isrc, exp: "" } : null;
  const sr = await C.searchAll("mayores");
  const m0 = sr.tracks.find(x => x.id === "dz:10");
  ok("one song from Deezer, Apple Music and Spotify is one result", sr.tracks.filter(x => /mayores/i.test(x.t)).length === 1, sr.tracks.map(x => x.id));
  ok("its details are merged", m0 && m0.exp === "explicit" && m0.it === 20 && m0.am === "https://music.apple.com/x" && m0.prev, m0);
  ok("a song only Apple Music has is added", sr.tracks.some(x => x.id === "it:21"));
  ok("a song only Spotify found is brought in from Deezer by its ISRC", sr.tracks.some(x => x.id === "dz:30" && x.spid === "only00000000000000000x"));
  ok("the answer says which catalogs replied", sr.from.deezer && sr.from.apple && sr.from.spotify);
  /* resolving a named song: the Spotify link goes to the same recording Deezer found (here the explicit one), never to its clean edit */
  globalThis.__hook = (u, o) => (u.pathname === "/v1/search" && /Edits Song/.test(u.searchParams.get("q") || "") ? reply(200, { tracks: { items: [T("cln000000000000000000c", "Edits Song", "Edit Artist", "QZCLEAN00001", false), T("exp000000000000000000e", "Edits Song", "Edit Artist", "QZEXPL000001", true)] } }) : null);
  const realFind = C.Deezer.find; C.Deezer.find = async () => ({ id: "dz:4040", dz: 4040, t: "Edits Song", a: "Edit Artist", aid: [4], exp: "explicit", dur: 200, full: true });
  const rv = await C.resolve("Edits Song", "Edit Artist");
  ok("a resolved song gets the Spotify link of the same recording (explicit), not its clean edit", rv && rv.spid === "exp000000000000000000e", rv && rv.spid);
  C.Deezer.find = realFind; globalThis.__hook = null;
  C.Deezer.search = async () => { throw new Error("down"); }; C.ITunes.search = async () => { throw new Error("down"); }; SP.disconnect();
  let e = null; try { await C.searchAll("x"); } catch (x) { e = x; } ok("with every catalog down it says offline", e && e.code === "OFFLINE");
  /* another tab renewed the sign-in first: its newer token is used instead of signing out */
  SP.configure({ id: ID, tok: { at: "", rt: "OLD", exp: 0 }, fresh: async () => ({ at: "ATX", rt: "NEWER", exp: Date.now() + 3e6 }) }); rotateBad = true;
  const me2 = await SP.me().catch(x => x); ok("a sign-in renewed in another tab is picked up", me2 && me2.display_name === "Tester" && SP.ready(), me2 && me2.message);
  SP.configure({ tok: { at: "", rt: "OLD", exp: 0 }, fresh: async () => null }); const e2 = await SP.me().catch(x => x);
  ok("a revoked sign-in disconnects", e2 instanceof Error && !SP.ready() && saved === null);
  /* Spotify not answering: the request gives up instead of waiting forever */
  const realFetch = globalThis.fetch; globalThis.fetch = (u, o = {}) => new Promise((_, rej) => { if (o.signal) o.signal.addEventListener("abort", () => rej(new Error("aborted"))); });
  SP.configure({ id: ID, tok: { at: "AT9", rt: "R", exp: Date.now() + 3e6 }, timeout: 150 }); const t0 = Date.now(); const e3 = await SP.me().catch(x => x);
  ok("a request Spotify never answers gives up with a message", e3 && e3.code === "TIMEOUT" && Date.now() - t0 < 2000, e3 && e3.message);
  globalThis.fetch = realFetch;
  /* Spotify sends the user back in a new tab (this tab's storage is empty): the sign-in still finishes */
  SP.configure({ id: ID, tok: null, timeout: 15000 }); await SP.connect("#/settings"); const st2 = new URL(assigned).searchParams.get("state"); sessionStorage.m.clear();
  href = `https://nymph-exe.github.io/Prendete-Mix/?code=C1&state=${st2}`; const r2 = await SP.finish();
  ok("coming back in a new tab still signs in", r2 && r2.ok && SP.ready() && !localStorage.getItem("mixer-sp-pkce"), r2);
  /* Spotify stops answering halfway through a save: the error says which playlist and how far it got, so it's finished by updating */
  SP.configure({ id: ID, tok: { at: "ATP", rt: "R", exp: Date.now() + 3e6 }, timeout: 15000 }); let posts2 = 0;
  globalThis.__hook = (u, o) => (/\/v1\/playlists\/PL1\/items/.test(u.pathname) && o.method === "POST" && ++posts2 === 2 ? reply(500, { error: { message: "Spotify broke" } }) : null);
  const big = Array.from({ length: 250 }, (_, i) => ({ id: "y" + i, t: "Y " + i, a: "Someone", spid: "g" + String(i).padStart(21, "0"), spv: 3, spProof: { sp: "g" + String(i).padStart(21, "0"), t: "Y " + i, a: "Someone" } }));
  const pe = await SP.savePlaylist({ name: "Half", tracks: big }).catch(x => x);
  ok("a save that breaks halfway reports the playlist and how many songs it has", pe instanceof Error && pe.pid === "PL1" && pe.added === 100 && pe.total === 250, pe && { pid: pe.pid, added: pe.added, total: pe.total });
  globalThis.__hook = null;
  // The long cooldown also protects subsequent requests, so run this case last.
  const blockedStart429 = calls.length;
  globalThis.__hook = u => u.pathname === "/v1/search" ? reply(429, {}, {"Retry-After":"600"}) : null;
  const quota = await SP.savePlaylist({ id:"PL1", tracks:[direct,routeTrack("quota")], review: async () => new Map() }).catch(e=>e);
  ok("a long rate limit stops the transfer before any replacement", quota.status === 429 && noWrite(blockedStart429));
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
})().catch(e => { console.log("FAIL crashed", e && e.stack); process.exitCode = 1; });
