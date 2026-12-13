// The runner itself (audit of 12 Dec 2026, EVAL-01): a test file that prints a failure but exits 0, or whose summary claims more
// checks than it printed, must make the run fail. Uses a throwaway copy of run.js beside made-up test files.
const fs = require("fs"), os = require("os"), path = require("path"), { spawnSync } = require("child_process");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
const run = files => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "runner-")); fs.copyFileSync(path.join(__dirname, "run.js"), path.join(d, "run.js"));
  for (const [n, body] of Object.entries(files)) fs.writeFileSync(path.join(d, n), body);
  const r = spawnSync(process.execPath, [path.join(d, "run.js")], { encoding: "utf8" }); fs.rmSync(d, { recursive: true, force: true }); return r; };
const good = 'console.log("ok  a"); console.log("ok  b"); console.log("\\n2 passed, 0 failed");';
ok("a clean file passes", run({ "a.test.js": good }).status === 0);
ok("a file that prints FAIL but reports 0 failed and exits 0 fails the run", run({ "a.test.js": good, "b.test.js": 'console.log("ok  x"); console.log("FAIL y"); console.log("\\n2 passed, 0 failed");' }).status === 1);
ok("a summary claiming more checks than were printed fails the run", run({ "a.test.js": 'console.log("ok  x"); console.log("\\n5 passed, 0 failed");' }).status === 1);
ok("a file that exits non-zero fails the run", run({ "a.test.js": good + " process.exitCode = 1;" }).status === 1);
ok("a file with no summary fails the run", run({ "a.test.js": 'console.log("ok  x");' }).status === 1);
ok("a file that prints no check lines but a summary still passes (silent tests)", run({ "a.test.js": 'console.log("\\n3 passed, 0 failed");' }).status === 0);
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
