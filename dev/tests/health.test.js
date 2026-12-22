// One shared relay probe per run. Resolve its timeout separately from its response.
"use strict";
const Core = require("../../app/core.js");
let expire, answer, started, pass = 0, probes = 0, paths, now = Date.now();
const begin = () => new Promise(resolve => { started = resolve; });
Date.now = () => now;
Core.sleep = ms => ms === 6000 ? new Promise(resolve => { expire = resolve; }) : Promise.resolve();
const Cat = require("../../app/catalog.js");
const next = () => new Promise(resolve => setImmediate(resolve));
function ok(name, value) {
  if (!value) throw Error(name);
  console.log("ok  " + name); pass++;
}
Cat.setRelay("https://relay.test");
const reply = () => ({ ok: true, json: async () => [{ s: 200, b: { data: [] } }] });
global.fetch = async (url, opt) => {
  if (url !== "https://relay.test/dz") throw Error("unexpected route");
  const p = JSON.parse(opt.body).p;
  if (p[0].startsWith("/search?")) return reply();
  paths = p; probes++;
  return new Promise(resolve => { answer = () => resolve(reply()); started(); });
};
(async () => {
  let sent = begin();
  const one = Cat.deezerReachable(), two = Cat.deezerReachable();
  await sent;
  ok("concurrent runs share one relay-supported health request", paths.length === 1 && paths[0] === "/genre" && probes === 1);
  expire();
  ok("a slow catalog releases the current runs to their fallbacks", !await one && !await two && Cat.deezerDown());
  answer(); await next();
  ok("a late success restores the next run", !Cat.deezerDown() && await Cat.deezerReachable() && probes === 1);
  now += 61000; sent = begin();
  const three = Cat.deezerReachable(); await sent;
  await Cat.Deezer.search("test", 1); expire();
  ok("a stale timeout cannot undo a newer successful search", await three && !Cat.deezerDown());
  answer(); await next();
  now += 61000; sent = begin();
  const four = Cat.deezerReachable(); await sent;
  Cat.setRelay(null);
  global.fetch = async () => ({ ok: false, status: 503, headers: { get: () => null } });
  for (let i = 0; i < 2; i++) await Cat.Deezer.search("offline", 1).catch(() => {});
  answer();
  ok("a stale success cannot override newer hard failures", !await four && Cat.deezerDown());
  console.log("\n" + pass + " passed, 0 failed");
})().catch(error => { console.error("FAIL", error); process.exitCode = 1; });
