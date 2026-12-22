// Optional compatibility check for the actual Wrangler bundle and workerd.
// See dev/eval/cloud-catalog.md. All D1 writes stay in an isolated local database.
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
import {dirname, resolve} from "node:path";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const { Miniflare, convertV4MiniflareOptions, Response } = require(process.env.MINIFLARE || "miniflare");
const bundle = resolve(process.argv[2]);
const toml = readFileSync(new URL("../../worker/wrangler.toml",import.meta.url),"utf8");
const compatibilityDate = toml.match(/^compatibility_date\s*=\s*"([^"]+)"/m)[1];
const cron = toml.match(/^crons\s*=\s*\["([^"]+)"/m)[1];
const name = "prendete-mix", scheduledTime = Date.UTC(2026,11,22,8,39);
let calls = 0;
async function outboundService(request) {
  calls++;
  assert.equal(request.url,"https://api.listenbrainz.org/1/stats/sitewide/recordings?range=this_week&count=100&offset=400");
  const recordings = Array.from({length:100},(_,i)=>({
    track_name:"Recording "+i,artist_name:"Test Artist",recording_mbid:"00000000-1234-4321-aaaa-"+String(i).padStart(12,"0")
  }));
  return Response.json({payload:{range:"this_week",offset:400,last_updated:scheduledTime/1000-3600,recordings}});
}
const options = { workers:[{name,modules:true,modulesRoot:dirname(bundle),scriptPath:bundle,
  compatibilityDate,d1Databases:["CATALOG"],outboundService}] };
const mf = new Miniflare(convertV4MiniflareOptions ? convertV4MiniflareOptions(options) : options);
try {
  const db = await mf.getD1Database("CATALOG");
  const schema = readFileSync(new URL("../../worker/schema.sql",import.meta.url),"utf8");
  for (const statement of schema.split(";").filter(s=>s.trim())) await db.prepare(statement).run();
  const w = await mf.getWorker(name);
  for (let i=0;i<2;i++) {
    const result = await w.scheduled({scheduledTime,cron});
    assert.equal(result.outcome,"ok","scheduled handler threw before completing the batch");
  }
  assert.equal(calls,2);
  const saved = await db.prepare("SELECT COUNT(*) AS n FROM chart_recordings").first();
  assert.equal(saved.n,100);
  const state = await db.prepare("SELECT value FROM catalog_state WHERE key='refresh'").first();
  assert.deepEqual(JSON.parse(state.value),{at:scheduledTime,range:"this_week",offset:400,records:100});
  console.log("Worker refresh and idempotent retry passed under "+compatibilityDate);
} finally { await mf.dispose(); }
