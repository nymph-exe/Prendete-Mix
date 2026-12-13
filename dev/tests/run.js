// Runs every offline test (dev/tests/*.test.js) with no network and no installs: Node alone.
// A file fails if it exits non-zero, crashes, skips, or doesn't end with "N passed, 0 failed"; if it prints any line starting
// with FAIL; or if the checks it prints (lines starting "ok"/"FAIL") don't add up to its own summary. A test that prints failures
// and still exits 0, or claims more checks than it ran, can't pass.
// With a git ref (node dev/tests/run.js main), it also checks that every app script changed since that ref has a new ?v= in
// index.html, so browsers can't keep a cached copy of the old file.
const fs = require("fs"), path = require("path"), { spawnSync } = require("child_process");
const DIR = __dirname, ROOT = path.join(DIR, "..", "..");
const files = fs.readdirSync(DIR).filter(f => f.endsWith(".test.js")).sort();
let bad = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, [path.join(DIR, f)], { cwd: ROOT, encoding: "utf8", timeout: 300000 });
  const out = (r.stdout || "") + (r.stderr || ""), m = (r.stdout || "").match(/(\d+) passed, (\d+) failed\s*$/); /* the summary ends what the file prints; warnings go to stderr */
  const okLines = ((r.stdout || "").match(/^ok\b/gm) || []).length, failLines = ((r.stdout || "").match(/^FAIL\b/gm) || []).length;
  const tally = !m || (okLines + failLines === 0) || (okLines === +m[1] && failLines === +m[2]); /* files that print their checks must count them right */
  const ok = r.status === 0 && m && +m[1] > 0 && +m[2] === 0 && !failLines && tally && !/^skip/m.test(out);
  if (!ok) bad++;
  console.log((ok ? "ok    " : "FAIL  ") + f + "  " + (m ? `${m[1]} passed, ${m[2]} failed` + (tally ? "" : ` (but printed ${okLines} ok and ${failLines} FAIL lines)`) : r.error ? String(r.error) : "no summary (crashed or skipped)"));
  if (!ok) console.log(out.split("\n").filter(l => /FAIL|Error|skip/.test(l)).slice(0, 8).map(l => "      " + l.slice(0, 200)).join("\n"));
}
const base = process.argv[2];
if (base) {
  const git = (...a) => spawnSync("git", a, { cwd: ROOT, encoding: "utf8" });
  const changed = git("diff", "--name-only", base, "--", "app").stdout.split("\n").filter(f => /^app\/[^/]+\.js$/.test(f));
  const ver = html => { const v = {}; for (const [, f, n] of String(html).matchAll(/(app\/[^"?]+\.js)\?v=([\w.]+)/g)) v[f] = n; return v; };
  const was = ver(git("show", base + ":index.html").stdout), now = ver(fs.readFileSync(path.join(ROOT, "index.html"), "utf8"));
  for (const f of changed) {
    const ok = now[f] && now[f] !== was[f]; if (!ok) bad++;
    console.log((ok ? "ok    " : "FAIL  ") + `${f} changed since ${base}: version ${was[f] || "none"} → ${now[f] || "none"}`);
  }
}
console.log(bad ? `\n${bad} problem(s)` : `\nall ${files.length} test files passed`);
process.exitCode = bad ? 1 : 0;
