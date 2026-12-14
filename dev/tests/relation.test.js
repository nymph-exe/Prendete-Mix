// Membership vs relation for a named style (audit of 9 Dec 2026, R1; compendium GEN-01): a related style (same family, a neighbour, a
// parent, a scene) used to pass the gate like the style itself. Since Dec 2026 the gate asks for membership: the style or a kind of it.
// Offline: artist readings set by hand.
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); globalThis.Catalog = require(APP + "/catalog.js"); globalThis.Themes = require(APP + "/themes.js");
const E = require(APP + "/engines.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };

ok("membership is its own measure", typeof E.styleRelation === "function");
if (typeof E.styleRelation === "function") {
  const art = (id, v) => E.ART.set(id, { v, at: Date.now() });
  art(992001, [["reggaeton", 1]]); art(992002, [["latin trap", 1]]); art(992003, [["uk drill", 1]]); art(992004, [["latin trap", 1], ["reggaeton", .3]]); art(992005, [["jazz", 1]]);
  const S = want => ({ want, broad: [], notS: [], taste: [], ref: .3, strict: true, info: true });
  const rel = (id, w) => E.styleRelation(id, S(w));
  ok("the style itself: member", rel(992001, ["reggaeton"]).kind === "member", rel(992001, ["reggaeton"]));
  ok("a narrower kind of it (uk drill for drill): member", rel(992003, ["drill"]).kind === "member", rel(992003, ["drill"]));
  ok("a related style (latin trap for reggaeton): relation, and it no longer passes", (() => { const r = rel(992002, ["reggaeton"]); return r.kind === "relation" && !r.passes; })(), rel(992002, ["reggaeton"]));
  ok("the style itself, but only weakly next to a related one: relation, the member strength stays weak, it doesn't pass",
    (() => { const r = rel(992004, ["reggaeton"]); return r.kind === "relation" && r.member < .45 && r.fit >= .45 && !r.passes; })(), rel(992004, ["reggaeton"]));
  ok("an unrelated style: neither, and it doesn't pass", (() => { const r = rel(992005, ["reggaeton"]); return r.kind === "none" && !r.passes; })(), rel(992005, ["reggaeton"]));
  ok("unknown artist: unknown", rel(992999, ["reggaeton"]).kind === "unknown", rel(992999, ["reggaeton"]));
  ok("no named style: nothing to say", E.styleRelation(992001, Object.assign(S([]), { strict: false })) === null);
  /* the decision: the gate asks for membership; the related style still ranks (wf), it just doesn't get in */
  const sf = E.styleFit(992002, S(["reggaeton"]));
  ok("the gate keeps the related style out, though it still scores as related", sf.known && sf.wf >= .45 && sf.wm < .45 && E.styleOkAt({ aid: [992002] }, S(["reggaeton"])) === false && E.styleOkAt({ aid: [992001] }, S(["reggaeton"])) === true, sf);
}
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
