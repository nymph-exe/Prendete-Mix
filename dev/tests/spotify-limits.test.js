// Exercise the shipped request queue with a simulated clock. No real Spotify traffic.
"use strict";
const { mock } = require("node:test");
const C = require("../../app/catalog.js");
const storage = new Map();
global.localStorage = { getItem: k => storage.get(k) || null, setItem: (k, v) => storage.set(k, v) };
const SP = require("../../app/spotify.js");
mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1800000000000 });
let passed = 0;
function ok(label, value) {
  if (!value) throw new Error(label);
  console.log("ok  " + label); passed++;
}
const tick = async ms => { mock.timers.tick(ms); await new Promise(resolve => setImmediate(resolve)); };
async function run(promise) {
  let settled = false, outcome;
  promise.then(x => { outcome = x; settled = true; }, e => { outcome = e; settled = true; });
  for (let i = 0; !settled && i < 1800; i++) await tick(250);
  if (!settled) throw new Error("Request did not settle");
  return outcome;
}
const track = i => ({ id: "dz:" + i, t: "Song " + i, a: "Example", dur: 210, isrc: "USABC" + String(i).padStart(7, "0") });
const link = i => "https://open.spotify.com/track/" + String(i).padStart(22, "0");
const ready = i => SP.attach(track(i), { ...track(i), sp: link(i).split("/").pop() });
const row = i => ({ id: link(i).split("/").pop(), name: track(i).t, artists: [{ name: "Example" }], duration_ms: 210000, external_ids: { isrc: track(i).isrc } });
const json = data => Response.json(data);
const rate = (seconds, quota = false) => Response.json({ error: quota ? { reason: "QUOTA_EXCEEDED" } : {} },
  { status: 429, headers: { "Retry-After": String(seconds) } });
const requests = [];
let serve;
global.fetch = async (url, options = {}) => {
  const u = new URL(url);
  requests.push({ time: Date.now(), url: u, method: options.method, body: options.body });
  return serve(u, options);
};
const signIn = (id, sp = SP) => sp.configure({ id, tok: { rt: "fake", at: "fake", exp: Date.now() + 3600000 } });
(async () => {
  signIn("one");
  let hits = 0, waited = "";
  serve = (u, o) => {
    if (u.pathname === "/v1/search") {
      if (!hits++) return rate(32);
      const i = Number(u.searchParams.get("q").slice(-1));
      return json({ tracks: { items: [row(i)] } });
    }
    return json({ id: "private" });
  };
  const saved = await run(SP.savePlaylist({ tracks: [track(1), track(2), track(3)], onWait: s => { if (s) waited = s; } }));
  ok("a 32 second pause resumes the original save", saved.added === 3 && /Retrying at/.test(waited));
  ok("queued lookups respect the same pause", requests[1].time - requests[0].time >= 32000 && hits === 4);
  ok("the save creates exactly one playlist", requests.filter(r => r.url.pathname === "/v1/me/playlists").length === 1);
  const fresh = Array.from({length:82}, (_,i) => track(2000+i));
  let hints = 0, bulk = 0, fallbackSearch = 0;
  serve = (u, o) => {
    if (u.hostname === "api.reccobeats.com") {
      hints++;
      return json({content:u.searchParams.get("ids").split(",").map(isrc => {
        const i = +isrc.slice(5);
        return { isrc, href:link(i), trackTitle:track(i).t, artists:[{name:"Example"}], durationMs:210000 };
      })});
    }
    if (u.pathname === "/v1/tracks") {
      bulk++;
      return json({tracks:u.searchParams.get("ids").split(",").map(id => row(+id))});
    }
    if (o.method === "PUT") return json({});
    fallbackSearch++;
    return json({tracks:{items:[]}});
  };
  const restored = await run(SP.savePlaylist({ id:"private", tracks:fresh, catalogLinks:C.ReccoBeats.transferLinks }));
  ok("82 uncached songs resolve in three public batches and one verified Spotify read",
    restored.added === 82 && hints === 3 && bulk === 1 && fallbackSearch === 0 && fresh.every(SP.verified));
  const writes = [];
  serve = (u, o) => {
    writes.push([o.method, Date.now(), JSON.parse(o.body).uris]);
    return writes.length === 2 ? rate(15) : json({});
  };
  const large = Array.from({length:205}, (_,i) => ready(1000 + i));
  const updated = await run(SP.savePlaylist({ id: "private", tracks: large }));
  ok("only the explicitly refused chunk is retried", updated.added === 205 && writes.map(r=>r[0]+r[2].length).join() === "PUT100,POST100,POST100,POST5" &&
    writes[2][1] - writes[1][1] >= 15000 && writes[1][2].join() === writes[2][2].join());
  let changes = 0;
  serve = () => { changes++; return rate(20); };
  const stale = await run(SP.savePlaylist({ id: "private", tracks:[ready(1)], current: async () => changes === 0 }));
  ok("a playlist edit during a pause prevents a stale replacement", /playlist changed/i.test(stale.message) && changes === 1);
  const ctrl = new AbortController();
  const cancel = await run(SP.savePlaylist({ id:"private", tracks:[ready(1)], signal:ctrl.signal, onWait:s=>{ if(s)ctrl.abort(); } }));
  ok("cancelling the wait stops the write", cancel.code === "CANCELLED" && changes === 2);
  await tick(21000);
  let uncertain = 0;
  serve = () => { uncertain++; throw new Error("disconnected"); };
  const lost = await run(SP.savePlaylist({ tracks:[ready(1)] }));
  ok("a dropped response cannot trigger another playlist creation", lost.code === "NET" && uncertain === 1);
  let pages = 0;
  serve = u => {
    if (u.pathname === "/v1/tracks") {
      if (++pages === 2) return rate(3600, true);
      return json({tracks:u.searchParams.get("ids").split(",").map(x=>row(+x))});
    }
    throw new Error("Unexpected request");
  };
  const makeList = () => Array.from({length:102}, (_,i) => ({ ...track(100+i), f:{sp:link(100+i)} }));
  const originals = makeList();
  const interrupted = await run(SP.savePlaylist({ id:"private", tracks: originals }));
  ok("quota exhaustion stops automatically without dropping completed pages", interrupted.quota && interrupted.bucket === "catalog" &&
    originals.filter(SP.verified).length === 100 && pages === 2 && /Try again at/.test(interrupted.message));
  const previousCalls = requests.length;
  const second = makeList();
  const blocked = await run(SP.savePlaylist({ id:"private", tracks:second }));
  ok("another save restores 100 verified matches without another blocked request", blocked.quota && second.filter(SP.verified).length === 100 && requests.length === previousCalls);
  delete require.cache[require.resolve("../../app/spotify.js")];
  const tab = require("../../app/spotify.js");
  signIn("one", tab);
  const again = await run(tab.searchTracks("another song"));
  ok("the cooldown survives a reload", again.quota && requests.length === previousCalls);
  let updates = 0;
  serve = (u,o) => {
    if (u.pathname !== "/v1/playlists/private/items" || o.method !== "PUT") throw Error("Unexpected");
    updates++;
    return json({});
  };
  const existing = await run(SP.savePlaylist({ id:"private", tracks:makeList().slice(0,100) }));
  ok("a catalog quota permits a verified update with no catalog request", existing.added === 100 && updates === 1);
  const unresolved = track(777);
  const rb = (n, title, seconds) => ({ isrc:unresolved.isrc, href:link(n), artists:[{name:"Example"}], trackTitle:title, durationMs:seconds*1000 });
  let sent;
  serve = (u, o) => {
    if (u.hostname === "api.reccobeats.com") return json({ content:[rb(777,unresolved.t,210),rb(778,"Unrelated",210),rb(779,unresolved.t,48)] });
    if (o.method === "PUT") { sent = JSON.parse(o.body).uris; return json({}); }
    throw Error("Unexpected");
  };
  const fallback = { id:"private", tracks:[ready(1),unresolved], catalogLinks:C.ReccoBeats.transferLinks };
  const cancelled = await run(SP.savePlaylist({...fallback, review:async()=>null}));
  ok("catalog links require a decision before any replacement", cancelled.code === "CANCELLED" && !sent && !SP.verified(unresolved));
  const chosen = await run(SP.savePlaylist({...fallback,review:async (tracks,n,failed,options,info)=>info.catalog}));
  ok("a reviewed catalog link keeps its position and stays out of the automatic cache", chosen.added === 2 && !SP.verified(unresolved) &&
    sent.join() === [1,777].map(i=>"spotify:track:"+row(i).id).join());
  const disputed = await run(C.ReccoBeats.transferLinks([unresolved],new Set([row(777).id])));
  ok("conflicting duration, title and disputed links are excluded", disputed.size === 0);
  let denied = 0;
  serve = () => { denied++; return rate(600, true); };
  const write = await run(SP.savePlaylist({ id:"private",tracks:[ready(1)] }));
  const stopped = await run(SP.savePlaylist({ tracks:[track(888)] }));
  ok("a write quota pauses new transfers before any lookups", write.quota && stopped.bucket === "playlists" && denied === 1);
  await tick(3600001);
  serve = u => json(u.pathname === "/api/token" ? { access_token:"renewed", refresh_token:"fake" } : {});
  const resumed = await run(SP.savePlaylist({ id:"private",tracks:[ready(2)] }));
  ok("a user can retry after the indicated time", resumed.added === 1);
  let attempts = 0;
  serve = () => { attempts++; return rate(1); };
  const repeated = await run(SP.savePlaylist({ id:"private", tracks:[ready(3)] }));
  ok("persistent throttling has a finite retry budget", repeated.status === 429 && !repeated.quota && attempts === 4);
  console.log(passed+" passed, 0 failed");
})().catch(e=>{console.error("FAIL",e);process.exitCode=1;}).finally(()=>mock.timers.reset());
