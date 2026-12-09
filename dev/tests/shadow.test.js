// Shadow mode for a ruled-out style (audit of 9 Dec 2026, PR 4): the song's own audio reading is computed next to today's decision and
// any disagreement is logged in the run's trace. It never changes what gets in. Offline: a stand-in for the audio model.
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); globalThis.Catalog = require(APP + "/catalog.js"); globalThis.Themes = require(APP + "/themes.js");
const E = require(APP + "/engines.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
(async () => {
  ok("the shadow check exists as its own step", typeof E.shadowAudio === "function");
  if (typeof E.shadowAudio !== "function") { console.log(`\n${pass} passed, ${fail} failed`); process.exit(1); }
  const SOUNDS = { "u:regg": [{ genre: "Latin", style: "Reggaeton", p: .82 }, { genre: "Hip Hop", style: "Trap", p: .1 }],
    "u:trap": [{ genre: "Hip Hop", style: "Trap", p: .7 }, { genre: "Latin", style: "Reggaeton", p: .12 }] };
  let calls = 0; const snd = { ready: async () => true, fromUrl: async u => { calls++; if (u === "u:bad") throw new Error("decode"); return SOUNDS[u] || null; } };
  const song = (id, prev) => ({ id, t: "Song " + id, a: "Artist " + id, aid: [id], prev });
  const S = { want: [], broad: [], notS: ["reggaeton"], taste: [], ref: .3, strict: false, info: false };
  const TR = E.runTrace(null, "test");
  const kept = [song(1, "u:regg"), song(2, "u:trap"), song(3, null), song(4, "u:bad")], out = [song(5, "u:trap"), song(6, "u:regg")];
  const before = JSON.stringify([kept, out]);
  const r = await E.shadowAudio({ kept, out }, S, TR, snd, { n: 10 });
  const c = TR.get().counts;
  ok("kept, but its own audio sounds like the ruled-out style: logged as “would leave out”", c["shadow audio: would leave out"] === 1, c);
  ok("left out by the artist reading, but its audio doesn't: logged as “would keep”", c["shadow audio: would keep"] === 1, c);
  ok("readings that agree are counted as agreeing", c["shadow audio: agrees"] === 2, c);
  ok("a song with no preview is counted, not guessed", c["shadow audio: no preview"] === 1, c);
  ok("a preview the model couldn't read is counted as failed", c["shadow audio: failed"] === 1, c);
  ok("each disagreement is noted with the song, today's decision and what the audio heard",
    (TR.get().shadow || []).some(n => n.id === 1 && n.now === "in" && n.audio === "present" && /reggaeton/i.test(n.top.join())), TR.get().shadow);
  ok("the time it took is recorded (the cost of shadow mode)", typeof c["shadow audio ms"] === "number" && r && typeof r.ms === "number", c);
  ok("it decides nothing: the songs and lists it was given are unchanged", JSON.stringify([kept, out]) === before);

  /* a budget, and nothing to do without a ruled-out style */
  calls = 0; const TR2 = E.runTrace(null, "test");
  await E.shadowAudio({ kept: [song(7, "u:regg"), song(8, "u:trap"), song(9, "u:regg")], out: [] }, S, TR2, snd, { n: 2 });
  ok("it listens to no more songs than its budget", calls === 2 && (TR2.get().counts["shadow audio: over budget"] || 0) === 1, [calls, TR2.get().counts]);
  calls = 0; const TR3 = E.runTrace(null, "test");
  await E.shadowAudio({ kept: [song(10, "u:regg")], out: [] }, Object.assign({}, S, { notS: [] }), TR3, snd, { n: 5 });
  ok("no ruled-out style: nothing is listened to", calls === 0 && !Object.keys(TR3.get().counts).length, TR3.get().counts);
  calls = 0; const TR4 = E.runTrace(null, "test");
  await E.shadowAudio({ kept: [song(11, "u:regg")], out: [] }, S, TR4, null, { n: 5 });
  ok("no audio model in this browser: counted once, nothing else", calls === 0 && TR4.get().counts["shadow audio: no model"] === 1, TR4.get().counts);

  calls = 0; const TR5 = E.runTrace(null, "test");
  await E.shadowAudio({ kept: [song(12, "u:regg"), song(13, "u:trap"), song(14, "u:trap")], out: [song(15, "u:trap"), song(16, "u:trap")] }, S, TR5, snd, { n: 2 });
  ok("a small budget hears an added song and a left-out one, not only the added ones", (TR5.get().shadow || []).map(n => n.now).join() === "in,out", TR5.get().shadow);

  /* who turns it on: off unless asked, so a normal run pays nothing */
  ok("off by default", E.shadowOn({}) === false);
  ok("on when the run asks for it", E.shadowOn({ shadow: true }) === true);
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
})();
