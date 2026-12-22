// Build a versioned, read-only D1 snapshot from the same files as the static fallback.
// node dev/tools/catalog-pack.mjs /tmp/mixer-catalog [path/to/related.jsonl]
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import Catalog from "../../app/catalog.js";
import Core from "../../app/core.js";
const root = fileURLToPath(new URL("../../data/", import.meta.url));
const out = resolve(process.argv[2] || (() => { throw Error("Specify an empty output directory"); })());
mkdirSync(out, { recursive: true });
if (readdirSync(out).length) throw Error("Use an empty output directory");
const read = f => JSON.parse(readFileSync(join(root, f), "utf8"));
const hash = s => createHash("sha256").update(s).digest("hex");
const shards = kind => readdirSync(join(root, "songs", kind)).filter(f => f.endsWith(".json")).sort();
const meta = read("emb/meta.json"), names = shards("n").flatMap(f => read("songs/n/" + f));
const sample = [0, Math.floor(names.length / 2), names.length - 1000].flatMap(i => names.slice(i, i + 1000));
const order = hash(sample.map(row => row.join("|")).join("\n")).slice(0,16);
if (meta.songs !== names.length || order !== meta.order2 || order !== "992300a09b68d271" || Catalog.SONG_V !== "4") throw Error("Catalog order/version mismatch");
const state = { v: Catalog.SONG_V, order, songs: names.length, direct: 0, links: 0, inferred: 0, suggestions: 0 };
const pack = (table, rows) => {
  let batch = [], bytes = 0, seq = 0;
  function flush() {
    const file = table + "-" + String(seq++).padStart(3, "0") + ".json";
    writeFileSync(join(out, file), JSON.stringify(batch));
    batch = []; bytes = 0;
  }
  for (const row of rows) {
    const size = Buffer.byteLength(JSON.stringify(row)) + 1;
    if (bytes + size > 765000) flush();
    batch.push(row); bytes += size;
  }
  if (batch.length) flush();
};
const nameRows = [];
for (let i = 0; i < names.length; i += 128) nameRows.push([i/128, names.slice(i, i+128)]);
pack("names", nameRows);
const seen = new Set(), ids = new Set(), buckets = new Map();
function add(key, entry, vector) {
  const digest = hash(key).slice(0,32), b = parseInt(digest.slice(0,4),16) % 8192 + (vector ? 8192 : 0);
  const id = parseInt(entry[2],36);
  if (seen.has(digest) || ids.has(id) || !names[id]) throw Error("Duplicate key or ID");
  const list = entry[1].split(" ");
  if (list.length > 40 || !list.length || list.some(x => {
    const [i,s] = x.split(":"); return !names[parseInt(i,36)] || !(+s > 0 && +s <= 100) || i === entry[2];
  })) throw Error("Invalid neighbor list");
  if (!buckets.has(b)) buckets.set(b, {});
  buckets.get(b)[digest] = entry;
  seen.add(digest); ids.add(id);
  if (vector) { state.inferred++; state.suggestions += list.length; }
  else { state.direct++; state.links += list.length; }
}
for (const file of shards("k")) {
  for (const [key, entry] of Object.entries(read("songs/k/" + file))) add(key, entry, false);
}
const eligible = names.map(([t,a],id) => {
  const key = Catalog.SongTable.key(t,a);
  if (!key || Core.versionTags(t).length) return null;
  return [id,key];
}).filter(Boolean);
const unique = new Map();
for (const [id,key] of eligible) unique.set(key, unique.has(key) ? null : id);
const missing = eligible.filter(([id,key]) => !ids.has(id) && unique.get(key) === id && !seen.has(hash(key).slice(0,32)));
writeFileSync(join(out,"missing.json"), JSON.stringify(missing.map(([id]) => id)));
writeFileSync(join(out,"artists.json"), JSON.stringify(names.map(([t,a]) => Catalog.SongTable.key("x",a))));
writeFileSync(join(out,"eligible.json"), JSON.stringify(eligible.filter(([id,key]) => ids.has(id) && unique.get(key) === id).map(([id]) => id)));
if (process.argv[3]) {
  const allowed = new Map(missing);
  for (const line of readFileSync(process.argv[3],"utf8").trim().split("\n")) {
    const [id, pairs] = JSON.parse(line), key = allowed.get(id);
    if (!key || pairs.some(([j]) => !names[j] || Core.versionTags(names[j][0]).length ||
        Catalog.SongTable.key("x",names[id][1]) === Catalog.SongTable.key("x",names[j][1]))) throw Error("Unsafe expansion");
    add(key,[0,pairs.map(([j,s]) => j.toString(36)+":"+s).join(" "),id.toString(36)],true);
  }
}
pack("neighbors", [...buckets.entries()].filter(([b]) => b < 8192).sort((a,b) => a[0]-b[0]));
pack("related", [...buckets.entries()].filter(([b]) => b >= 8192).sort((a,b) => a[0]-b[0]));
state.nameRows = nameRows.length;
state.neighborRows = buckets.size;
writeFileSync(join(out, "state.json"),JSON.stringify(state));
console.log(state, "eligible missing:",missing.length);
