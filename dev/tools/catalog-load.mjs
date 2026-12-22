// Repeatable, append-only initial import. Use a new database for a new snapshot.
// Run schema.sql first. With no --apply this emits a summary and makes no requests.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ORDER, TABLE } from "../../worker/catalog.js";
const [dir, apply] = process.argv.slice(2);
if (!dir || (apply && apply !== "--apply")) throw Error("Usage: node dev/tools/catalog-load.mjs PACK [--apply]");
const read = file => JSON.parse(readFileSync(join(dir,file), "utf8"));
const state = read("state.json");
if (state.order !== ORDER || state.v !== TABLE) throw Error("Mismatched version");
const files = readdirSync(dir).filter(f=>/^(names|neighbors|related)-\d+\.json$/.test(f)).sort();
const {CLOUDFLARE_ACCOUNT_ID:account, CLOUDFLARE_API_TOKEN:token, D1_DATABASE_ID:id} = process.env;
async function query(sql,params=[]) {
  const res = await fetch("https://api.cloudflare.com/client/v4/accounts/"+account+"/d1/database/"+id+"/query",{
    method:"POST", headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({sql,params})
  });
  if (!res.ok) throw Error("D1 request failed " + res.status);
  const data = await res.json();
  if (!data.success || !data.result[0]?.success) throw Error("D1 query failed");
  return data.result[0].results;
}
if (apply) {
  if (!account || !id || !token) throw Error("Set account, D1 database ID and D1 write credentials in the environment");
  if ((await query("SELECT 1 FROM catalog_state WHERE key='snapshot'")).length) throw Error("Snapshot already published");
}
const counts = { names:0, neighbors:0 };
for (const file of files) {
  const table = file.startsWith("names-") ? "names" : "neighbors", rows = read(file);
  counts[table] += rows.length;
  if (!apply) continue;
  const json = JSON.stringify(rows);
  await query(`INSERT INTO ${table}(b,items) SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]')
    FROM json_each(?) WHERE 1 ON CONFLICT(b) DO NOTHING`,[json]);
  const [result] = await query(`SELECT COUNT(*) AS verified FROM json_each(?) q CROSS JOIN ${table} t
    WHERE t.b=json_extract(q.value,'$[0]') AND t.items=json_extract(q.value,'$[1]')`,[json]);
  if (result.verified !== rows.length) throw Error("Change of contents in existing bucket " + file);
}
if (counts.names !== state.nameRows || counts.neighbors !== state.neighborRows) throw Error("Incomplete pack");
if (apply) {
  const [sizes] = await query("SELECT (SELECT COUNT(*) FROM names) AS nameRows, (SELECT COUNT(*) FROM neighbors) AS neighborRows");
  if (sizes.nameRows !== state.nameRows || sizes.neighborRows !== state.neighborRows) throw Error("Unexpected existing data");
  await query("INSERT INTO catalog_state(key,value) VALUES ('snapshot',?)",[JSON.stringify(state)]);
}
console.log(apply ? "Published" : "Dry run", state);
