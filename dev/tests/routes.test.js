// The same instruction holds on every route to the playlist (audit of 12 Dec 2026, §14.1): a song waiting from an earlier direction,
// picked by Random fill after the direction changed, used to be committed even when it broke the new direction (9 of 12 changed
// instructions got through; only the direct song and artist bans held). The last check before a write now asks the same question
// as the engines do. Offline: AI's model answer is a stand-in that picks the first waiting song.
const APP = __dirname + "/../../app";
const C = globalThis.Core = require(APP + "/core.js"); globalThis.Catalog = require(APP + "/catalog.js"); globalThis.Themes = require(APP + "/themes.js");
const E = require(APP + "/engines.js"), fs = require("fs");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
(async () => {
  ok("a final check exists", typeof E.finalOk === "function");
  if (typeof E.finalOk !== "function") { console.log(`\n${pass} passed, ${fail} failed`); process.exitCode = 1; return; }
  const base = { id: "dz:111", dz: 111, aid: [992222], t: "Moon", a: "Fiction" }, es = { lang: { src: "lyrics", main: "es", langs: ["es"] } };
  const cases = [["clean only", { exp: "explicit" }, { explicit: "clean" }], ["explicit only", { exp: "clean" }, { explicit: "explicit" }], ["1990–99", { y: 2021 }, { era: [1990, 1999] }],
    ["instrumental", es, { instrumental: true }], ["English only", es, { langs: ["en"] }], ["exclude Spanish", es, { notLangs: ["es"] }], ["175–185 BPM", { f: { bpm: 125 } }, { bpm: [175, 185] }],
    ["avoid hits", { rank: 800000 }, { avoidHits: true }], ["no longer allow live versions", { t: "Moon (Live)" }, {}, {}, { versions: true }],
    ["directly exclude the recording", {}, {}, { songs: [base.id] }], ["directly exclude the artist", {}, {}, { artists: ["Fiction"] }], ["control, no conflict", {}, {}]];
  const ask = E.AI.ask; E.AI.ask = async () => ({ pick: [1] });
  try {
    for (const [name, data, form, exclude = {}, prev = {}] of cases) {
      const t = { ...base, ...data }, getTrack = id => (id === t.id ? t : null);
      const pl = C.createPlaylist({ name: "test", capacity: 10, direction: { form: prev } });
      C.appendCandidates(pl, [t], { batchId: "old" }, getTrack); C.editDirection(pl, { form, exclude });
      const ctx = { latest: () => pl, getTrack, never: [], ai: { provider: "gemini" }, saveTracks: async () => {} };
      const r = await E.AI.fill(ctx, 1), committed = C.fillCommit(pl, r.picks.filter(x => E.finalOk(getTrack(x.id), pl, [], getTrack)), getTrack);
      const want = name.startsWith("control") ? 1 : 0;
      ok(`${name}: ${want ? "committed" : "not committed"} after the direction changed`, committed.length === want && C.validate(pl), [committed.length, E.finalCheck(t, pl, [], getTrack)]);
    }
  } finally { E.AI.ask = ask; }
  ok("the page commits Random fill picks through the same final check", /Engines\.finalOk\(/.test(fs.readFileSync(APP + "/main.js", "utf8")));
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
})().catch(e => { console.log("FAIL crashed", e && e.stack); process.exitCode = 1; });
