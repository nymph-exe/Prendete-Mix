// The relay server (worker/index.js), run in Node with Deezer and the cache stood in for: it relays only the Deezer paths the
// page itself asks for, keeps answers in the order asked, keeps search answers but never song pages (their preview links expire),
// never keeps Deezer's error answers, says when each answer was made, stays within the free plan's 50 calls per request, and
// answers only the site's own pages.
globalThis.Core = require(__dirname + "/../../app/core.js"); const C = require(__dirname + "/../../app/catalog.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
(async () => {
  const W = await import(require("url").pathToFileURL(__dirname + "/../../worker/index.js").href);

  /* every Deezer path the page asks for is one the relay accepts: the page's own calls are recorded, not listed by hand */
  const asked = []; globalThis.fetch = async url => { asked.push(String(url).replace("https://api.deezer.com", "")); return { ok: true, status: 200, json: async () => ({ data: [] }) }; };
  const D = C.Deezer, q = "Tití Me Preguntó (feat. Artist 1) & ¿Qué? 100% Bad Bunny";
  await Promise.all([D.search(q, 25), D.artists(q, 6), D.artist(13), D.track(3135556), D.byIsrc("USUM71703861"), D.related(13, 20), D.radio(13, 25), D.top(13, 100),
    D.genres(), D.chart(0, 50), D.playlists(q, 4), D.playlistTracks(908622995, 100), D.artistByName(q)]);
  const notOk = asked.filter(p => !W.PATH.test(p));
  ok("the relay accepts every Deezer path the page asks for", asked.length >= 13 && !notOk.length, notOk);
  const helpers = Object.keys(D).filter(k => typeof D[k] === "function" && !["parse", "find", "artistByName"].includes(k));
  ok("every Deezer helper was covered by the check above", helpers.length === 12, helpers);
  const bad = ["/user/me", "/user/me/flow", "//evil.example/x", "/search?q=a&limit=5&access_token=x", "/track/1?x=1", "/../x", "/search?q=a b&limit=1",
    "/oauth/access_token.php", "/artist/1/top?limit=5#x", "/track/isrc:short", "/playlist/1", "/search?q=&limit=5", "https://api.deezer.com/track/1", "/track/1\n"];
  ok("anything else is refused", bad.every(p => !W.PATH.test(p)), bad.filter(p => W.PATH.test(p)));

  /* the batch: Deezer and the cache stood in for */
  const store = new Map(); let ops = 0, upstream = [];
  const cache = { match: async k => { ops++; const v = store.get(k); return v ? new Response(v.body, { headers: v.headers }) : undefined; },
    put: async (k, r) => { ops++; store.set(k, { body: await r.text(), headers: Object.fromEntries(r.headers) }); } };
  let mode = "ok";
  globalThis.fetch = async url => { ops++; const p = String(url).replace("https://api.deezer.com", ""); upstream.push(p);
    if (mode === "down") throw new TypeError("network");
    if (p === "/genre") return new Response('{"error":{"type":"Exception","message":"Quota limit exceeded","code":4}}', { status: 200 });
    if (p === "/chart/0/tracks?limit=50") return new Response("<html>busy</html>", { status: 200 });
    if (p === "/artist/9") return new Response("nope", { status: 503 });
    return new Response(JSON.stringify({ data: [{ id: 1, title: p }] }), { status: 200 }); };
  let t = 1000; const clock = () => t;
  const P = ["/search?q=a&limit=25", "/track/5", "/genre", "/chart/0/tracks?limit=50", "/artist/9", "/user/me"];
  const out = JSON.parse(await W.batch(P, cache, clock));
  ok("answers come back in the order asked", out.length === 6 && out[0].b.data[0].title === P[0] && out[1].b.data[0].title === P[1], out);
  ok("Deezer's own error answer is passed on as it came", out[2].s === 200 && out[2].b.error.code === 4, out[2]);
  ok("an answer that isn't JSON is a failure, with nothing passed on", out[3].s === 502 && out[3].b === null, out[3]);
  ok("Deezer's refusal is passed on as its status", out[4].s === 503 && out[4].b === null, out[4]);
  ok("a path not on the list is refused without asking Deezer", out[5].s === 400 && !upstream.includes("/user/me"), out[5]);
  ok("each answer says when it was made", out.every(x => x.at === 1000), out.map(x => x.at));

  upstream = []; t = 5000; const again = JSON.parse(await W.batch(P.slice(0, 3), cache, clock));
  ok("a search answer is kept, with its first time", !upstream.includes(P[0]) && again[0].at === 1000 && again[0].hit === 1, { upstream, a: again[0] });
  ok("a song page is never kept (preview links expire)", upstream.includes("/track/5") && again[1].at === 5000, { upstream, a: again[1] });
  ok("an error answer is never kept", upstream.includes("/genre"), upstream);
  ok("answers a time older than 2^31 ms intact", JSON.parse(await W.batch(["/track/6"], cache, () => 1797208097102))[0].at === 1797208097102);

  mode = "down"; const down = JSON.parse(await W.batch(["/track/7", "/search?q=zz&limit=5"], cache, clock));
  ok("Deezer unreachable: status 0 and nothing passed on", down.every(x => x.s === 0 && x.b === null), down);
  mode = "ok";

  /* how long answers are kept: songs' own pages never, anything listing songs 10 minutes (their links end), the rest 6 hours */
  const K = { "/track/5": 0, "/search?q=a&limit=25": 600, "/track/isrc:USUM71703861": 600, "/artist/1/top?limit=10": 600, "/artist/1/radio?limit=25": 600,
    "/chart/0/tracks?limit=50": 600, "/playlist/1/tracks?limit=100": 600, "/search/artist?q=a&limit=6": 21600, "/search/playlist?q=a&limit=4": 21600,
    "/artist/1": 21600, "/artist/1/related?limit=20": 21600, "/genre": 21600 };
  const wrongK = Object.entries(K).filter(([p, s]) => W.keepFor(p) !== s);
  ok("answers listing songs are kept 10 minutes, songs' pages never, the rest 6 hours", !wrongK.length, wrongK.map(([p]) => [p, W.keepFor(p)]));
  store.clear(); await W.batch(["/search?q=keep&limit=25", "/search/artist?q=keep&limit=6"], cache, clock);
  const cc = k => (store.get(W.cacheKey(k)) || { headers: {} }).headers["cache-control"];
  ok("…and stored that way", /max-age=600$/.test(cc("/search?q=keep&limit=25")) && /max-age=21600$/.test(cc("/search/artist?q=keep&limit=6")), [cc("/search?q=keep&limit=25"), cc("/search/artist?q=keep&limit=6")]);

  /* the free plan allows 50 fetches and cache calls per request: a full batch of new searches stays within it */
  ops = 0; await W.batch(Array.from({ length: W.MAX_BATCH }, (_, i) => `/search?q=n${i}&limit=25`), cache, clock);
  ok("a full batch stays within 50 calls", ops <= 50 && W.MAX_BATCH >= 10, { ops, max: W.MAX_BATCH });

  /* the handler: who may use it, and the shape of a request */
  const env = { ALLOW_ORIGINS: "https://nymph-exe.github.io,http://localhost:*,http://127.0.0.1:*" };
  globalThis.caches = { default: cache };
  const req = (origin, body, method = "POST", path = "/dz") => W.default.fetch(new Request("https://relay.example" + path, { method, headers: origin ? { origin, "content-type": "text/plain" } : {}, body: method === "POST" ? body : undefined }), env, {});
  const r1 = await req("https://nymph-exe.github.io", JSON.stringify({ p: ["/track/8"] }));
  ok("the site's own page gets an answer, allowed to read it", r1.status === 200 && r1.headers.get("access-control-allow-origin") === "https://nymph-exe.github.io" && (await r1.json())[0].s === 200, r1.status);
  ok("a page served from this computer is allowed", (await req("http://localhost:8123", JSON.stringify({ p: ["/track/8"] }))).status === 200);
  const others = ["https://evil.example", "http://localhost:8123.evil.example", "http://localhost:abc", "https://nymph-exe.github.io.evil.example", null];
  const st = []; for (const o of others) st.push((await req(o, JSON.stringify({ p: ["/track/8"] }))).status);
  ok("any other page (or none) is refused", st.every(s => s === 403), st);
  ok("more paths than a batch allows is refused", (await req("https://nymph-exe.github.io", JSON.stringify({ p: Array(W.MAX_BATCH + 1).fill("/track/1") }))).status === 400);
  ok("a body that isn't the expected shape is refused", (await req("https://nymph-exe.github.io", "not json")).status === 400 && (await req("https://nymph-exe.github.io", JSON.stringify({ p: [] }))).status === 400);
  const pre = await req("https://nymph-exe.github.io", null, "OPTIONS");
  ok("a preflight from the site is answered", pre.status === 204 && /POST/.test(pre.headers.get("access-control-allow-methods")), pre.status);
  ok("a preflight from elsewhere is refused", (await req("https://evil.example", null, "OPTIONS")).status === 403);
  ok("a GET for /dz is not a look-up", (await req("https://nymph-exe.github.io", null, "GET")).status === 404);
  const h = await req(null, null, "GET", "/health");
  ok("health answers", h.status === 200 && (await h.json()).ok === true);

  console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(e => { console.log("FAIL crashed", e && e.stack); console.log(`${pass} passed, ${fail + 1} failed`); process.exit(1); });
