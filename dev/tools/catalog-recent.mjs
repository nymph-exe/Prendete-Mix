// Seed the optional chart cache from public sitewide recordings responses.
import {readFileSync} from "node:fs";
import {chartRows, UPSERT} from "../../worker/recordings.js";
const rows = new Map();
for (const file of process.argv.slice(2)) {
  const {payload} = JSON.parse(readFileSync(file));
  for (const row of await chartRows(payload)) {
    const key = row[0]+row[1];
    if (!rows.has(key) || rows.get(key)[4] < row[4]) rows.set(key,row);
  }
}
if (!rows.size) throw Error("No valid recordings");
console.log(JSON.stringify({sql:UPSERT, params:[JSON.stringify([...rows.values()])]}));
