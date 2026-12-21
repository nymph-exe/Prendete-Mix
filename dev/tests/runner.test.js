// The runner itself (audit of 12 Dec 2026, EVAL-01): a test file that prints a failure but exits 0, or whose summary claims more
// checks than it printed, must make the run fail. Uses a throwaway copy of run.js beside made-up test files.
const fs = require("fs"), os = require("os"), path = require("path"), { spawnSync } = require("child_process");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
function run(files, runner = "run.js", ...args) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "runner-"));
  const d = path.join(tmp, "dev", "tests");
  try {
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(tmp, "index.html"), "<!doctype html>");
    fs.copyFileSync(path.join(__dirname, runner), path.join(d, "run.js"));
    for (const [n, body] of Object.entries(files)) fs.writeFileSync(path.join(d, n), body);
    return spawnSync(process.execPath, [path.join(d, "run.js"), ...args], { encoding: "utf8", cwd: tmp });
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
const good = 'console.log("ok  a"); console.log("ok  b"); console.log("\\n2 passed, 0 failed");';
ok("a clean file passes", run({ "a.test.js": good }).status === 0);
ok("a file that prints FAIL but reports 0 failed and exits 0 fails the run", run({ "a.test.js": good, "b.test.js": 'console.log("ok  x"); console.log("FAIL y"); console.log("\\n2 passed, 0 failed");' }).status === 1);
ok("a summary claiming more checks than were printed fails the run", run({ "a.test.js": 'console.log("ok  x"); console.log("\\n5 passed, 0 failed");' }).status === 1);
ok("a file that exits non-zero fails the run", run({ "a.test.js": good + " process.exitCode = 1;" }).status === 1);
ok("a file with no summary fails the run", run({ "a.test.js": 'console.log("ok  x");' }).status === 1);
ok("a file that prints no check lines but a summary still passes (silent tests)", run({ "a.test.js": 'console.log("\\n3 passed, 0 failed");' }).status === 0);
ok("empty offline runs fail", run({}).status === 1);
ok("a failure on stderr fails the run", run({ "a.test.js": good + ' console.error("FAIL missed");' }).status === 1);
ok("a skipped check fails the run", run({ "a.test.js": good + ' console.error("  SKIP unavailable");' }).status === 1);
const missing = run({ "a.test.js": good }, "run.js", "missing-base");
ok("an unavailable comparison ref fails with a useful error", missing.status === 1 && /missing-base/.test(missing.stderr));
const browser = (lines, ...args) => run({ "sample.js": 'console.log(' + JSON.stringify("ok  control\n" + lines) + ');' }, "browser/run.js", ...args);
ok("a clean browser run passes", browser("no page errors").status === 0);
ok("an unmatched browser test name fails", browser("no page errors", "typo").status === 1);
ok("a matched browser test cannot hide a typo in another name", browser("no page errors", "sam", "typo").status === 1);
ok("one clean page cannot hide another page's errors", browser("  no page errors\n  errors: pageerror: boom").status === 1);
ok("standalone browser error messages fail the run", ["pageerror", "console", "dialog"].every(k => browser(k + ": boom").status === 1));
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
