// Runs every browser test here, one at a time, and fails the run if any of them prints a line starting with FAIL, reports page
// errors, exits non-zero, crashes or prints no "ok" check at all. The tests print their own lines; this only judges them.
// Same environment as the tests (PLAYWRIGHT, CHROME, URL or CHECKOUT=1). Run: node dev/tests/browser/run.js [name ...]
const fs = require("fs"), path = require("path"), { spawnSync } = require("child_process");
const only = process.argv.slice(2);
const available = fs.readdirSync(__dirname).filter(f => f.endsWith(".js") && !["lib.js", "run.js"].includes(f)).sort();
const unmatched = only.filter(name => !available.some(f => f.startsWith(name)));
if (!available.length || unmatched.length) { console.error("No browser tests matched", unmatched.join(" ")); process.exit(1); }
const files = available.filter(f => !only.length || only.some(name => f.startsWith(name)));
let bad = 0, unavailable = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, [path.join(__dirname, f)], { encoding: "utf8", timeout: 900000, env: process.env });
  const out = (r.stdout || "") + "\n" + (r.stderr || ""), oks = (out.match(/^\s*ok\b/gm) || []).length, fails = out.split("\n").filter(l => /^\s*FAIL\b/.test(l));
  // lib.js emits individual diagnostics. Some suites group them per page.
  const errors = out.split("\n").filter(l => /^\s*(?:errors?|page ?errors?|console|dialog):/i.test(l));
  if (f === "exclusion.js" && r.status === 2 && !fails.length && !errors.length && /^UNAVAILABLE /m.test(out)) {
    console.log("UNAVAILABLE", f, out.match(/^UNAVAILABLE (.*)/m)[1]); unavailable++; continue;
  }
  const errs = errors.length > 0;
  const good = r.status === 0 && !r.error && oks > 0 && !fails.length && !errs;
  if (!good) bad++;
  console.log((good ? "ok    " : "FAIL  ") + f + `  ${oks} ok, ${fails.length} failed` + (r.status ? `, exit ${r.status}` : "") + (r.error ? `, ${r.error.code || r.error}` : "") + (errs ? ", page errors" : ""));
  for (const l of [...fails, ...errors].slice(0, 6)) console.log("      " + l.trim().slice(0, 200));
}
console.log(`\n${files.length - bad - unavailable} browser files passed, ${bad} failed, ${unavailable} unavailable`);
process.exitCode = bad ? 1 : unavailable ? 2 : 0;
