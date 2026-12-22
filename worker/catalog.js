// Only the snapshot loader and the scheduled chart reader may change D1.
// Hashes locate a bucket, then the entire digest must match inside that bucket.
import { HINTS } from "./recordings.js";
export const ORDER = "992300a09b68d271", TABLE = "4";
const SONGS = 250999, BUCKETS = 8192;
export const MAX_KEYS = 12;
const VALID = /^[a-f0-9]{32}$/;
export function validQuery(data) {
  return data?.v === TABLE && Array.isArray(data.keys) && data.keys.length > 0 &&
    data.keys.length <= MAX_KEYS && data.keys.every(k => typeof k === "string" && VALID.test(k));
}
// CROSS JOIN keeps the small input list on the outside of the primary-key
// lookups. D1 returns only selected rows, never the entire bucket.
export const ENTRIES = `SELECT q.key AS pos, json_extract(d.items, '$."' || json_extract(q.value,'$[0]') || '"') AS entry,
  json_extract(v.items, '$."' || json_extract(q.value,'$[0]') || '"') AS fallback
  FROM json_each(?) q
  LEFT JOIN neighbors d ON d.b = json_extract(q.value,'$[1]')
  LEFT JOIN neighbors v ON v.b = json_extract(q.value,'$[1]') + 8192`;
export const NAMES = `SELECT q.value AS id, json_extract(n.items, '$[' || (q.value % 128) || ']') AS pair
  FROM json_each(?) q CROSS JOIN names n WHERE n.b = (q.value / 128)`;
const STATE = "SELECT value FROM catalog_state WHERE key='snapshot'";
const parse = s => typeof s === "string" ? JSON.parse(s) : s;
function ready(raw) {
  const state = parse(raw);
  if (state?.v !== TABLE || state.order !== ORDER || state.songs !== SONGS) throw Error("Snapshot not ready");
  return state;
}
export async function status(db) {
  const [snapshot, chart, refresh] = await db.batch([
    db.prepare(STATE), db.prepare("SELECT COUNT(*) AS mappings FROM chart_recordings"),
    db.prepare("SELECT value FROM catalog_state WHERE key='refresh'")
  ]);
  return { ...ready(snapshot.results[0]?.value), chartMappings: chart.results[0].mappings,
    refresh: parse(refresh.results[0]?.value || null) };
}
export async function hints(db, keys) {
  const {results} = await db.prepare(HINTS).bind(JSON.stringify(keys)).all();
  const hits = new Map(results.map(({k,rec}) => [k,rec]));
  return keys.map(k => hits.get(k) || null);
}
export async function lookup(db, keys) {
  const buckets = keys.map(k => [k, parseInt(k.slice(0,4),16) % BUCKETS]);
  const [snapshot, rows] = await db.batch([db.prepare(STATE), db.prepare(ENTRIES).bind(JSON.stringify(buckets))]);
  ready(snapshot.results[0]?.value);
  if (rows.results.length !== keys.length) throw Error("Incomplete response");
  const ids = new Set(), out = keys.map(() => null);
  for (const {pos,entry,fallback} of rows.results) {
    if (!entry && !fallback) continue;
    const [listeners, encoded, own] = parse(entry || fallback);
    const pairs = encoded.split(" ").map(x => {
      const [key, score] = x.split(":"), id = parseInt(key,36);
      ids.add(id);
      return [id, +score];
    });
    out[pos] = { source: entry ? "table" : "vector", listeners, id:parseInt(own,36), pairs };
  }
  if (ids.size) {
    const {results} = await db.prepare(NAMES).bind(JSON.stringify([...ids])).all();
    const names = new Map(results.map(({id,pair}) => [id,parse(pair)]));
    for (const hit of out) if (hit) {
      for (const pair of hit.pairs) {
        const name = names.get(pair[0]);
        if (!name) throw Error("Missing name");
        pair.push(name[0],name[1]);
      }
    }
  }
  return out;
}
