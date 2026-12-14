// The optional relay (worker/): Deezer look-ups made together go out as one request; whatever the relay can't answer goes to
// Deezer directly; a relay that fails rests for a few minutes; and songs from an answer the relay kept carry that answer's age,
// so an expired preview link is refreshed instead of played. (Each case failed before the relay existed.)
globalThis.Core = require(__dirname + "/../../app/core.js"); const C = require(__dirname + "/../../app/catalog.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
const RELAY = "https://relay.test";
const song = (id, title, artist, preview = "https://cdnt-preview.dzcdn.net/x" + id + ".mp3") =>
  ({ id, title, readable: true, preview, duration: 200, rank: 500000, artist: { id: id * 10, name: artist }, album: { title: "A" } });
/* Deezer's answer for each path: a search answers with one song named after the query */
const deezer = path => { const m = path.match(/^\/search\?q=([^&]*)/); if (m) { const q = decodeURIComponent(m[1]); return { data: [song(q.length * 7 + q.charCodeAt(0), q, "Artist 1")] }; }
  const t = path.match(/^\/track\/(\d+)$/); if (t) return song(+t[1], "Song " + t[1], "Artist 1");
  if (/^\/artist\/\d+\/top/.test(path)) return { data: [song(91, "Song 1", "Artist 1")] };
  if (path === "/genre") return { error: { type: "DataException", message: "no data", code: 800 } };
  return { data: [] }; };
let calls = [], relayMode = "up", itemFail = new Set(), quota = new Set(), atFor = () => Date.now();
globalThis.fetch = async (url, opt = {}) => { const u = String(url);
  if (u.startsWith(RELAY)) { calls.push({ relay: JSON.parse(opt.body).p });
    if (relayMode === "down") throw new TypeError("Failed to fetch");
    if (relayMode === "short") return { ok: true, status: 200, json: async () => [] };
    const p = JSON.parse(opt.body).p;
    return { ok: true, status: 200, json: async () => p.map(x => (itemFail.has(x) ? { s: 0, at: Date.now(), b: null } : quota.has(x) ? { s: 200, at: Date.now(), b: { error: { type: "Exception", message: "Quota limit exceeded", code: 4 } } } : { s: 200, at: atFor(x), b: deezer(x) })) }; }
  if (u.startsWith("https://api.deezer.com")) { calls.push({ direct: u.slice(22) }); return { ok: true, status: 200, json: async () => deezer(u.slice(22)) }; }
  if (u.startsWith("https://itunes.apple.com")) return { ok: true, status: 200, json: async () => ({ results: [] }) };
  return { ok: false, status: 404, headers: { get: () => null }, json: async () => null }; };
const relayed = () => calls.filter(c => c.relay), direct = () => calls.filter(c => c.direct);
(async () => {
  /* no relay named: every look-up goes to Deezer itself, as before */
  calls = []; const s0 = await C.Deezer.search("Song 1 Artist 1", 25);
  ok("without a relay, look-ups go straight to Deezer", relayed().length === 0 && direct().length === 1 && s0.length === 1, calls);

  C.setRelay(RELAY + "/");
  calls = []; const qs = ["Song 1", "Song 2", "Song 3", "Song 4", "Song 5"];
  const [r, top] = await Promise.all([Promise.all(qs.map(q => C.Deezer.search(q + " Artist 1", 25))), C.Deezer.top(5, 10)]);
  ok("look-ups made together go out as one relay request", relayed().length === 1 && relayed()[0].relay.length === 6 && direct().length === 0, calls);
  ok("each caller gets its own answer", r.every((x, i) => x.length === 1 && x[0].t === qs[i] + " Artist 1") && top[0].t === "Song 1", r.map(x => x[0] && x[0].t));

  calls = []; await Promise.all(Array.from({ length: 20 }, (_, i) => C.Deezer.track(1000 + i)));
  ok("at most 16 look-ups per relay request", relayed().map(c => c.relay.length).join() === "16,4" && direct().length === 0, relayed().map(c => c.relay.length));

  /* a kept answer: the preview link is two hours old, and the song says so; a fresh one is fresh */
  const old = Date.now() - 2 * 3600e3; atFor = p => (p.startsWith("/search") ? old : Date.now());
  const [kept] = await C.Deezer.search("Song 6 Artist 1", 25), fresh = await C.Deezer.track(777);
  ok("a song from a kept answer carries that answer's age", kept.prevAt === old, kept.prevAt);
  ok("a song from a fresh answer is fresh", Date.now() - fresh.prevAt < 5000, fresh.prevAt);
  /* the same age survives when the song's preview is copied onto a twin of it */
  const twin = { data: [Object.assign(song(55, "Song 7", "Artist 1"), { preview: "" }), song(56, "Song 7", "Artist 1")] };
  const realFetch = globalThis.fetch; globalThis.fetch = async (url, opt) => (String(url).startsWith(RELAY) ? { ok: true, status: 200, json: async () => JSON.parse(opt.body).p.map(() => ({ s: 200, at: old, b: twin })) } : realFetch(url, opt));
  const all = (await C.searchAll("Song 7 Artist 1", 15)).tracks; globalThis.fetch = realFetch;
  const t7 = all.find(x => x.t === "Song 7");
  ok("a preview copied from a twin keeps the twin's age", t7 && t7.prev && t7.prevAt === old, t7 && { prev: t7.prev, prevAt: t7.prevAt });
  atFor = () => Date.now();

  /* Deezer's own "no data" answer through the relay means the same as directly */
  ok("Deezer's 'no data' answer through the relay reads as nothing", (await C.dz("/genre")) === null);

  /* Deezer's "too many requests" for the relay: that look-up is made directly at once, and the relay is left alone for two seconds */
  calls = []; quota = new Set(["/track/6001"]); const q0 = Date.now();
  const [t61, t62] = await Promise.all([C.Deezer.track(6001), C.Deezer.track(6002)]);
  ok("a look-up Deezer refused the relay (quota) is made directly, without waiting", t61 && t61.dz === 6001 && t62 && t62.dz === 6002 && direct().length === 1 && /track\/6001$/.test(direct()[0].direct) && Date.now() - q0 < 1000, { calls, ms: Date.now() - q0 });
  ok("…and the relay is left alone for a moment, not rested", C.relay().busy && !C.relay().resting && C.relay().over === 1, C.relay());
  calls = []; await C.Deezer.track(6003);
  ok("look-ups in that moment are made directly", relayed().length === 0 && direct().length === 1, calls);
  await new Promise(r => setTimeout(r, 2100)); calls = []; quota = new Set(); await C.Deezer.track(6004);
  ok("two seconds later the relay is used again", relayed().length === 1 && direct().length === 0, calls);

  /* one look-up the relay couldn't make goes to Deezer directly; the rest come from the relay, and the relay keeps working */
  calls = []; itemFail = new Set(["/search?q=" + encodeURIComponent("Song 8 Artist 1") + "&limit=25"]);
  const r8 = await Promise.all(["Song 8", "Song 9", "Song 10"].map(q => C.Deezer.search(q + " Artist 1", 25)));
  ok("a look-up the relay couldn't make is made directly", r8.every(x => x.length === 1) && direct().length === 1 && /Song%208/.test(direct()[0].direct), calls);
  ok("one failed look-up doesn't rest the relay", !C.relay().resting, C.relay());

  /* most of a batch unanswered (Deezer turning the relay away): all made directly, and the relay rests */
  calls = []; itemFail = new Set(["/track/2001", "/track/2002"]);
  const r9 = await Promise.all([2001, 2002, 2003].map(id => C.Deezer.track(id)));
  ok("look-ups the relay couldn't make are made directly", r9.every(t => t && t.dz) && direct().length === 2, calls);
  ok("a batch mostly unanswered rests the relay", C.relay().resting, C.relay());
  calls = []; await C.Deezer.track(2004);
  ok("a resting relay isn't asked", relayed().length === 0 && direct().length === 1, calls);

  /* the relay down: everything goes directly, and the relay rests */
  C.setRelay(RELAY); itemFail = new Set(); relayMode = "down"; calls = [];
  const r10 = await Promise.all([3001, 3002].map(id => C.Deezer.track(id)));
  ok("with the relay down, look-ups are made directly", r10.every(t => t && t.dz) && direct().length === 2, calls);
  ok("a relay that's down rests", C.relay().resting, C.relay());
  calls = []; await C.Deezer.track(3003);
  ok("a resting relay isn't tried again", relayed().length === 0 && direct().length === 1, calls);

  /* an answer of the wrong shape counts as a failure too */
  C.setRelay(RELAY); relayMode = "short"; calls = [];
  const r11 = await C.Deezer.track(4001);
  ok("an answer of the wrong shape: made directly, and the relay rests", r11 && r11.dz === 4001 && direct().length === 1 && C.relay().resting, calls);

  /* an answer that breaks while being read: every look-up in it still gets an answer (made directly), none waits forever */
  C.setRelay(RELAY); relayMode = "up"; calls = []; const realF = globalThis.fetch;
  globalThis.fetch = async (url, opt) => (String(url).startsWith(RELAY) ? { ok: true, status: 200, json: async () => JSON.parse(opt.body).p.map((x, i) => (i === 1 ? new Proxy({}, { get() { throw new Error("broken"); } }) : { s: 200, at: Date.now(), b: deezer(x) })) } : realF(url, opt));
  const settled = await Promise.race([Promise.all([7001, 7002, 7003].map(id => C.Deezer.track(id))), new Promise(r => setTimeout(() => r("timeout"), 4000))]);
  globalThis.fetch = realF;
  ok("an answer that breaks while being read leaves no look-up waiting", settled !== "timeout" && settled.every(t => t && t.dz), settled === "timeout" ? "timeout" : settled.map(t => t && t.dz));

  /* a relay address that isn't https is ignored */
  C.setRelay("http://relay.test"); relayMode = "up"; calls = []; await C.Deezer.track(5001);
  ok("a relay address that isn't https is ignored", relayed().length === 0 && direct().length === 1, calls);

  console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(e => { console.log("FAIL crashed", e && e.stack); console.log(`${pass} passed, ${fail + 1} failed`); process.exit(1); });
