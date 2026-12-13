// The reader's written-request sets (dev/eval/reader): every request must be read exactly as expected (facet, value and operator),
// with no false artist and no exclusion the text didn't ask for. Guards the polarity rebuild against regressions.
const path = require("path"), { score } = require(path.join(__dirname, "../eval/reader/score.js"));
let pass = 0, fail = 0;
for (const f of ["cases-dev.js", "cases-dev2.js", "cases-holdout.js"]) {
  const s = score(require(path.join(__dirname, "../eval/reader", f)));
  const ok = s.exact === s.cases; ok ? pass++ : fail++;
  console.log((ok ? "ok   " : "FAIL ") + `${f}: ${s.exact}/${s.cases} exact, ${s.flip} flips, ${s.falseArtistCases} with a false artist`);
  for (const j of s.J) { if (j.exact) continue;
    console.log("      ·", j.q, "→", j.out.filter(([, v]) => v !== "ok").map(([c, v]) => `${c[0]} ${c[1]} ${c[2] || ""}: ${v}`).join("; "), j.falseArt.length ? "| false artist: " + j.falseArt.join(", ") : "", j.spurious.length ? "| spurious: " + j.spurious.join(", ") : ""); }
}
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
