// Scores the Classic reader on a set of written requests with their expected reading (audit of 12 Dec 2026, §8.2): each expected
// clause is a facet, a value and an operator, and the reading is judged on all three together. A clause turned the other way (a flip)
// is the worst error; one said back as not used is an honest abstention; an artist the text never named is a false artist.
// Run: node dev/eval/reader/score.js <cases file> [--fails]
const path = require("path"), R = require(path.join(__dirname, "../../../app/reader.js"));
const CUR = new Date().getFullYear();
const SAME = { regueton: "reggaeton", reguetton: "reggaeton", trap_latino: "latintrap", traplatino: "latintrap", hiphop: "hiphop", lofi: "lofi", lofihiphop: "lofi" };
const canon = s => { const k = R.gk(String(s)); return SAME[k] || SAME[k.replace(/ /g, "_")] || k; };
const alts = v => (Array.isArray(v) ? v : [v]).map(canon);
const nameKey = s => R.deacc(String(s)).replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function judge(c) {
  const r = R.read(c.q), t = r.traits, pos = [...(t.keywords || []), ...(t.genres || [])].map(canon), neg = (t.notStyles || []).map(canon);
  const un = (r.unread || []).map(u => R.deacc(u)), said = v => un.some(u => (Array.isArray(v) ? v : [v]).some(x => u.includes(R.deacc(String(x)).split(/\s+/)[0])));
  const out = [], add = (cl, verdict) => out.push([cl, verdict]);
  for (const cl of c.e || []) {
    const [f, v, op] = cl; let got;
    if (f === "style") { const a = alts(v), p = a.some(x => pos.includes(x)), n = a.some(x => neg.includes(x));
      got = op === "0" ? (!p && !n ? "ok" : "flip") : op === "+" ? (p && !n ? "ok" : n ? "flip" : null) : (n && !p ? "ok" : p ? "flip" : null); } /* "0": softened, neither wanted nor ruled out */
    else if (f === "mood") { const has = (t.moods || []).includes(v); got = op === "+" ? (has ? "ok" : null) : (has ? "flip" : "ok"); }
    else if (f === "energy" || f === "tempo") { const x = t[f] || ""; got = op === "+" ? (x === v ? "ok" : null) : (x === v ? "flip" : "ok"); }
    else if (f === "lang") { const p = (t.languages || []).includes(v), n = (t.notLanguages || []).includes(v); got = op === "+" ? (p ? "ok" : n ? "flip" : null) : (n ? "ok" : p ? "flip" : null); }
    else if (f === "era" || f === "bpm") { const x = t[f]; const want = v.map(y => (y === "CUR" ? CUR : y)); got = JSON.stringify(x) === JSON.stringify(want) ? "ok" : x ? "wrong" : null; }
    else if (f === "explicit") { got = t.explicit === v ? "ok" : t.explicit && t.explicit !== "any" ? "flip" : null; }
    else if (f === "instr") { got = !!t.instrumental === v ? "ok" : "flip"; }
    else if (f === "hits") { got = v === "avoid" ? (t.avoidHits ? "ok" : t.preferHits ? "flip" : null) : (t.preferHits ? "ok" : t.avoidHits ? "flip" : null); }
    else got = "bad case";
    add(cl, got || (said(v) ? "abstain" : "missed"));
  }
  const cands = [...(r.excludeArtists || []).map(n => [n, "-"]), ...(r.referenceArtists || []).map(n => [n, "+"]),
    ...(r.maybeArtists || []).map(m => [m.name, m.role === "ex" ? "-" : "+"]), ...[...(r.include || []), ...(r.references || []), ...(r.excludeSongs || [])].map(s => [s.title + (s.artist ? " by " + s.artist : ""), "song"])];
  const exp = (c.art || []).map(([n, op]) => [nameKey(n), op]);
  for (const [n, op] of c.art || []) { const m = cands.filter(([x]) => nameKey(x) === nameKey(n));
    const v = op === "~" ? (m.some(([, o]) => o === "-") ? "flip" : "ok") : m.some(([, o]) => o === op) ? "ok" : m.length ? "flip" : said(n) ? "abstain" : "missed"; add(["artist", n, op], v); }
  const falseArt = cands.filter(([x]) => !exp.some(([k]) => k === nameKey(x))).map(([x, o]) => x + (o === "-" ? " (ban)" : ""));
  const expNegStyles = (c.e || []).filter(([f]) => f === "style").flatMap(([, v]) => alts(v));
  const spurious = [...neg.filter(x => !expNegStyles.includes(x)).map(x => "no " + x), ...(t.notLanguages || []).filter(l => !(c.e || []).some(([f, v]) => f === "lang" && v === l)).map(l => "not in " + l)];
  const exact = out.every(([, v]) => v === "ok") && !falseArt.length && !spurious.length;
  return { q: c.q, out, falseArt, spurious, exact, summary: r.summary };
}
function score(cases) {
  const J = cases.map(judge), cl = J.flatMap(j => j.out), n = k => cl.filter(([, v]) => v === k).length;
  const polar = cl.filter(([c]) => c[2] === "+" || c[2] === "-");
  return { J, cases: J.length, exact: J.filter(j => j.exact).length, clauses: cl.length, ok: n("ok"), flip: n("flip"), wrong: n("wrong"), abstain: n("abstain"), missed: n("missed"),
    R_flip: +(polar.filter(([, v]) => v === "flip").length / (polar.length || 1)).toFixed(3), falseArtistCases: J.filter(j => j.falseArt.length).length, spuriousCases: J.filter(j => j.spurious.length).length };
}
if (require.main === module) {
  const file = process.argv[2], cases = require(path.resolve(file)), s = score(cases);
  if (process.argv.includes("--fails")) for (const j of s.J.filter(j => !j.exact))
    console.log("·", j.q, "→", j.out.filter(([, v]) => v !== "ok").map(([c, v]) => `${c[0]} ${c[1]} ${c[2] || ""}: ${v}`).join("; "), j.falseArt.length ? "| false artist: " + j.falseArt.join(", ") : "", j.spurious.length ? "| spurious: " + j.spurious.join(", ") : "");
  const { J, ...agg } = s; console.log(JSON.stringify(agg));
}
module.exports = { judge, score, canon };
