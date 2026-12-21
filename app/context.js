/* Optional second pass on Classic's ListenBrainz shortlist. The two codebooks
   reconstruct only the rows we need. Never send playlist data to a model. */
(function (G) {
  "use strict";
  const D = 64, N = 250999, HEADER = 24, WORDS = 2 * 256 * D, OFFSET = HEADER + 4 * WORDS;
  const ORDER = "992300a09b68d271", TABLE = "4";
  const DIGEST = "42ec62e9f640f3b01bcda8c6e560471f76217c683d6685e0b13303c887689a19";
  let pending;
  async function decode(buf) {
    if (buf.byteLength !== OFFSET + 2 * N || new DataView(buf).getUint32(4, true) !== N ||
        new TextDecoder().decode(new Uint8Array(buf, 0, 4)) !== "MXC1" ||
        new TextDecoder().decode(new Uint8Array(buf, 8, 16)) !== ORDER) return null;
    const hash = await G.crypto.subtle.digest("SHA-256", buf);
    if (Array.from(new Uint8Array(hash), v => v.toString(16).padStart(2, "0")).join("") !== DIGEST) return null;
    const codes = new Uint8Array(buf, OFFSET), book = new Float32Array(buf, HEADER, WORDS);
    return function vector(id) {
      if (!Number.isInteger(id) || id < 0 || id >= N) return null;
      const a = codes[2 * id] * D, b = (256 + codes[2 * id + 1]) * D;
      const v = new Float32Array(D);
      let norm = 0;
      for (let j = 0; j < D; j++) { v[j] = book[a+j] + book[b+j]; norm += v[j] * v[j]; }
      if (!norm) return null;
      const scale = 1 / Math.sqrt(norm);
      for (let j = 0; j < D; j++) v[j] *= scale;
      return v;
    };
  }
  async function load(version) {
    if (version !== TABLE || !G.crypto?.subtle || G.navigator?.connection?.saveData) return null;
    if (!pending) pending = (async () => {
      if (typeof document === "undefined") {
        const b = require("node:fs").readFileSync(require("node:path").join(__dirname, "../data/emb/compact.bin"));
        return decode(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
      }
      const response = await fetch("data/emb/compact.bin?v=" + DIGEST.slice(0, 12));
      if (!response.ok) throw Error("No compact vectors");
      return decode(await response.arrayBuffer());
    })().catch(() => { pending = null; return null; });
    return pending;
  }
  // Compare only candidates already supported by the table. No fabricated
  // neighbors, no change to the blind assessment or other source weights.
  function refine(rows, seeds, vector) {
    if (!vector) return false;
    const profiles = [...new Set(seeds)].map(vector).filter(Boolean);
    if (profiles.length < 2) return false;
    const center = new Float32Array(D);
    for (const v of profiles) for (let j = 0; j < D; j++) center[j] += v[j];
    const norm = Math.hypot(...center);
    if (norm < 1e-6) return false;
    let best = 0;
    for (const g of rows) if (g.per.table > best) best = g.per.table;
    if (!best) return false;
    for (const g of rows) {
      if (!g.per.table) continue;
      const v = vector(g.tableId);
      if (!v) continue;
      let dot = 0;
      for (let j = 0; j < D; j++) dot += center[j] * v[j];
      g.per.table = Math.max(.1 * g.per.table, g.per.table + best * dot / norm);
    }
    return true;
  }
  // A fourth track by the same lead is unlikely to survive the final artist
  // cap. Save those lookups for when the other candidates run out.
  function shortlist(sorted, lead, budget = 28) {
    const front = [], later = [], counts = new Map();
    for (const g of sorted) {
      const a = lead(g), n = counts.get(a) || 0;
      counts.set(a, n + 1);
      (n < 3 || !a ? front : later).push(g);
      if (front.length === budget) break;
    }
    return front.concat(later).slice(0, budget);
  }
  const api = { load, decode, refine, shortlist };
  if (typeof module !== "undefined") module.exports = api;
  else G.SongContext = api;
})(globalThis);
