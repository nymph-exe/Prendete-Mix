// Run the actual Worker SQL, router and browser transport with a temporary SQLite database.
const {DatabaseSync} = require("node:sqlite");
const {createHash} = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname,"../..");
let pass = 0;
function check(name, value) {
  if (!value) throw Error(name);
  console.log("ok",name);
  pass++;
}
const hash = s => createHash("sha256").update(s).digest("hex").slice(0,32);
const origin = "https://nymph-exe.github.io";
const relay = "https://relay.test";
const db = new DatabaseSync(":memory:");
db.exec(fs.readFileSync(path.join(root,"worker/schema.sql"),"utf8"));
const env = {ALLOW_ORIGINS:origin,CATALOG:{
  prepare(sql) {
    return {params:[],bind(...args){ this.params=args;return this; },
      async all(){ return {results:db.prepare(sql).all(...this.params)}; }};
  },
  async batch(list){ return Promise.all(list.map(s=>s.all())); }
}};
(async () => {
  const worker = (await import("../../worker/service.js")).default;
  const {chartRows,recordingKey,UPSERT,refresh} = await import("../../worker/recordings.js");
  const {ORDER} = await import("../../worker/catalog.js");
  const post = (data, from=origin, route="/catalog") => worker.fetch(new Request(relay+route,{
    method:"POST",headers:{origin:from},body:typeof data === "string" ? data : JSON.stringify(data)
  }),env,{});
  const key = hash("humble|kendricklamar"), alt = hash("underneathitall|nodoubt");
  const q = {v:"4",keys:[key,alt,hash("nosong|nobody"),key]};
  const put = (k,row,off=0) => db.prepare("INSERT INTO neighbors VALUES (?,?)")
    .run(parseInt(k.slice(0,4),16)%8192+off, JSON.stringify({[k]:row}));
  check("incomplete snapshot asks the client to fall back", (await post(q)).status === 503);
  db.prepare("INSERT INTO catalog_state VALUES ('snapshot',?)").run(JSON.stringify({order:ORDER,songs:250999,v:"4"}));
  put(key,[2034,"0:20 3k:19","2x"]);
  put(alt,[0,"3k:89","ewj"],8192);
  put(key,[0,"3k:89","2x"],8192);
  check("missing name never produces a partial recommendation", (await post(q)).status === 503);
  for (const [b,t,a] of [[0,"Song Zero","Another artist"],[1,"Next song","Artist B"]])
    db.prepare("INSERT INTO names VALUES (?,?)").run(b,JSON.stringify([[t,a]]));
  const answer = await (await post(q)).json();
  check("direct evidence wins and scores retain exact order", answer.rows[0].source === "table" &&
    JSON.stringify(answer.rows[0].pairs) === JSON.stringify([[0,20,"Song Zero","Another artist"],[128,19,"Next song","Artist B"]]));
  check("inference is distinct from co-listening", answer.rows[1].source === "vector" && answer.rows[1].listeners === 0);
  check("misses and duplicates preserve input positions", answer.rows[2] === null && answer.rows[3].id === answer.rows[0].id);
  check("unknown origins refused", (await post(q,origin+".example")).status === 403);
  for (const [name,bad] of Object.entries({malformed:"{",oversized:" ".repeat(1025),empty:{v:"4",keys:[]},
    excess:{v:"4",keys:Array(13).fill(key)},version:{...q,v:"3"},raw:{v:"4",keys:["HUMBLE."]}}))
    check("refuse " + name,(await post(bad)).status === 400);

  const rec = "12345678-4321-4567-9abc-123456789abc";
  const seed = {id:"it:7",t:"Nuevo Día",a:"Artist A"};
  const chart = {range:"this_week",offset:0,last_updated:1700000000,
    recordings:[{track_name:seed.t,artist_name:seed.a,recording_mbid:rec},{recording_mbid:"bad"}]};
  const rows = await chartRows(chart);
  check("only valid public metadata is ingested",rows.length === 1 && rows[0][0] === await recordingKey(seed.t,seed.a));
  global.fetch = async (url,options) => {
    check("the configured Worker date supports manual redirect handling", options.redirect === "manual");
    check("scheduled fetch uses fixed aggregate endpoint", url === "https://api.listenbrainz.org/1/stats/sitewide/recordings?range=this_week&count=100&offset=0");
    return Response.json({payload:chart});
  };
  await refresh(env,Date.UTC(2026,11,22,0,17));
  db.prepare(UPSERT).run(JSON.stringify(rows));
  check("chart retries do not duplicate records", db.prepare("SELECT COUNT(*) AS n FROM chart_recordings").get().n === 1);
  global.fetch = async () => new Response(null,{status:302,headers:{location:"https://example.org/"}});
  let redirected = false;
  try { await refresh(env,Date.UTC(2026,11,22,0,17)); } catch (e) { redirected = /302/.test(e.message); }
  check("redirects are rejected without following the location",redirected);
  global.fetch = async () => new Response(null,{status:429});
  let refused = false;
  try { await refresh(env,Date.UTC(2026,11,22,0,17)); } catch {refused=true;}
  check("a throttled upstream leaves the chart intact",refused && db.prepare("SELECT COUNT(*) AS n FROM chart_recordings").get().n === 1);

  global.document = {querySelector:() => ({content:relay})};
  global.Core = require("../../app/core.js");
  const C = require("../../app/catalog.js");
  const E = require("../../app/engines.js");
  let sent = [], broken = false, staticFiles = 0;
  global.fetch = async (url,opts) => {
    if (url.startsWith("data/songs/")) {
      staticFiles++;
      return Response.json(JSON.parse(fs.readFileSync(path.join(root,url.split("?")[0]),"utf8")));
    }
    sent.push([url,opts]);
    if (broken) return Response.json({...answer,order:"different"});
    return post(opts.body,origin,new URL(url).pathname);
  };
  const seeds = [{t:"HUMBLE.",a:"Kendrick Lamar"},{t:"Underneath It All",a:"No Doubt"},{t:"HUMBLE. (Live)",a:"Kendrick Lamar"}];
  const result = await C.SongTable.discover([...seeds,seeds[0]]);
  check("deduplicated batch omits marked versions", sent.length === 1 && JSON.parse(sent[0][1].body).keys.length === 2 && result[2] === null);
  check("only digests and version leave the browser", sent[0][1].credentials === "omit" &&
    sent[0][1].body === JSON.stringify({v:"4",keys:[key,alt]}));
  check("browser preserves direct scores, IDs and vector provenance", result[0].similar[1].score === .19 &&
    result[1].source === "vector" && result[3].id === result[0].id && !staticFiles);
  await C.SongTable.discover(seeds);
  check("repeat lookups reuse the session cache", sent.length === 1);
  const reason = (...types) => E.simWhy({by:new Map(types.map((s,i)=>[i,{from:{t:"Seed "+i},srcs:new Set([s])}]))});
  check("vector-only evidence never claims shared listeners", /patterns/.test(reason("vector")) && !reason("vector","table").includes("Seed 0"));
  const hits = await C.recordingHints([seed,{...seed,id:"it:8",t:"Nuevo Día (Live)"}]);
  check("exact chart hit is a transient hint",hits.size===1 && hits.get(seed.id)===rec && !seed.mbid);
  db.prepare(UPSERT).run(JSON.stringify([[rows[0][0],rec.slice(0,-1)+"d",seed.t,seed.a,1700000001]]));
  check("ambiguous MusicBrainz recordings are refused", (await C.recordingHints([seed])).size===0);
  broken = true;
  const recovered = await C.SongTable.discover([{t:"Someone Like You",a:"Adele"}]);
  check("a mismatched catalog falls back to static files",staticFiles > 0 && recovered[0].similar.length > 0);
  const old = sent.length;
  await C.SongTable.discover([{t:"7 rings",a:"Ariana Grande"}]);
  check("a broken catalog rests independently of Deezer",sent.length === old && !C.relay().resting);
  db.close();
  console.log(pass+" passed, 0 failed");
})().catch(e=>{console.error("FAIL",e);process.exitCode=1;});
