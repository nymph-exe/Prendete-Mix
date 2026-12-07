// A reason given after the rejection (the note's "Tell Us Why."): Core.setRejectReason. Ruleset §12 (FB-005, FB-010, FB-011),
// §21 and AT-028..031. Hypothetical fixtures only.
const C = require(__dirname + "/../../app/core.js");
let pass = 0, fail = 0;
const T = (id, name, fn) => { try { fn(); pass++; console.log("ok  ", id, name); } catch (e) { fail++; console.log("FAIL", id, name, "->", e.message); } };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || "") + " expected " + JSON.stringify(b) + " got " + JSON.stringify(a)); };
const throwsCode = (fn, code) => { try { fn(); } catch (e) { if (e.code === code) return; throw new Error("wrong error " + e.code + " " + e.message); } throw new Error("expected error " + code); };
const tracks = {};
const mk = n => { const id = "dz:" + n; tracks[id] = { id, t: "Song " + n, a: "Artist " + (n % 37), dur: 180 + (n % 50) }; return tracks[id]; };
const get = id => tracks[id];
/* listed reasons, taken from the list itself (its wording may change) */
const R = C.REASONS.flatMap(([, list]) => list);
const P = (name = "Example_1") => C.createPlaylist({ name, method: "ARTISTS_AND_SONGS", direction: {}, capacity: 50 });
const pend = (pl, from, n) => C.appendCandidates(pl, Array.from({ length: n }, (_, i) => mk(from + i)), { batchId: "b" + from }, get).added;
/* each song's changedAt right after a rejection, as the note keeps them */
const stamp = (pl, ids) => Object.fromEntries(ids.map(x => [x, pl.rels[x].changedAt]));
/* the next millisecond, so a later change can't share a timestamp with an earlier one */
const tick = () => { const t = Date.now(); while (Date.now() === t); };
/* everything about the songs except their reasons */
const states = pl => JSON.stringify([pl.order, pl.capacity, pl.status, C.counts(pl), Object.entries(pl.rels).map(([k, r]) => [k, Object.assign({}, r, { reason: 0, text: 0 })])]);

T("FB-005", "a reason lands on the song it was given for, and only there", () => {
  const pl = P(); const ids = pend(pl, 100, 4); C.reject(pl, [ids[0]]); C.reject(pl, [ids[1]]); C.reject(pl, [ids[2]]);
  const got = C.setRejectReason(pl, [ids[1]], { reason: R[0] }, { at: stamp(pl, [ids[1]]) });
  eq(got, [ids[1]]); eq(ids.map(x => pl.rels[x].reason || null), [null, R[0], null, null]);
});
T("FB-010/011", "a shared reason and text go to the whole batch and nothing else", () => {
  const pl = P(); const ids = pend(pl, 200, 6); const batch = ids.slice(0, 3); C.reject(pl, batch); C.reject(pl, [ids[3]]);
  const got = C.setRejectReason(pl, batch, { reason: R[1], text: "heard it a lot" }, { at: stamp(pl, batch) });
  eq(got, batch); eq(batch.map(x => [pl.rels[x].reason, pl.rels[x].text]), batch.map(() => [R[1], "heard it a lot"]));
  eq([pl.rels[ids[3]].reason, pl.rels[ids[4]].reason, pl.rels[ids[5]].state], [undefined, undefined, "PENDING"], "unselected songs unaffected");
});
T("FB-002", "text alone is fine; nothing at all changes nothing", () => {
  const pl = P(); const [a, b] = pend(pl, 300, 2); C.reject(pl, [a, b]); const n = pl.history.length;
  eq(C.setRejectReason(pl, [a], { reason: null, text: "  not for this one  " }), [a]); eq([pl.rels[a].reason, pl.rels[a].text], [undefined, "not for this one"]);
  eq(C.setRejectReason(pl, [b], { reason: null, text: "   " }), []); eq(C.setRejectReason(pl, [b], {}), []); eq(pl.history.length, n + 1, "only the real change is logged");
  eq(C.setRejectReason(pl, [b], { text: "x".repeat(1500) }).length, 1); eq(pl.rels[b].text.length, 1000, "text capped like reject's");
});
T("REJ-013", "a song restored since gets no reason; restored and rejected again, the old note's reason doesn't land either", () => {
  const pl = P(); const [a, b] = pend(pl, 400, 2); C.reject(pl, [a, b]); const at = stamp(pl, [a, b]);
  C.restore(pl, a, "PENDING"); eq(C.setRejectReason(pl, [a], { reason: R[2] }, { at }), []); eq([pl.rels[a].state, pl.rels[a].reason], ["PENDING", undefined]);
  tick(); C.reject(pl, [a]); eq(C.setRejectReason(pl, [a, b], { reason: R[2] }, { at }), [b], "the new rejection isn't the one the note was for");
  eq([pl.rels[a].reason, pl.rels[b].reason], [undefined, R[2]]);
  C.restore(pl, b, "APPROVED"); eq(C.setRejectReason(pl, [b], { reason: R[2] }, { at }), []); eq([pl.rels[b].state, pl.rels[b].reason], ["APPROVED", undefined]);
});
T("REJ-007", "only rejected songs take a reason: pending, approved and unknown IDs are left alone", () => {
  const pl = P(); const [a, b, c] = pend(pl, 500, 3); C.approve(pl, [b]); C.reject(pl, [c]); const before = states(pl);
  eq(C.setRejectReason(pl, [a, b, "dz:nope", c], { reason: R[3] }), [c]); eq(states(pl), before);
  eq([pl.rels[a].reason, pl.rels[b].reason, pl.rels[c].reason], [undefined, undefined, R[3]]);
});
T("AT-001", "another playlist with the same song rejected is untouched", () => {
  const p1 = P("Example_1"), p2 = P("Example_2"); const t = mk(600); C.appendCandidates(p1, [t], { batchId: "x" }, get); C.appendCandidates(p2, [t], { batchId: "y" }, get);
  C.reject(p1, [t.id]); C.reject(p2, [t.id]); const p2before = JSON.stringify(p2);
  eq(C.setRejectReason(p1, [t.id], { reason: R[4] }), [t.id]); eq(JSON.stringify(p2), p2before); eq(p2.rels[t.id].reason, undefined);
});
T("FB-003", "a reason not on the list is refused and nothing changes", () => {
  const pl = P(); const [a] = pend(pl, 700, 1); C.reject(pl, [a]); const before = JSON.stringify(pl);
  throwsCode(() => C.setRejectReason(pl, [a], { reason: "Made up reason" }), "REASON"); throwsCode(() => C.setRejectReason(pl, [a], { reason: 5 }), "REASON"); eq(JSON.stringify(pl), before);
  const any = C.REASONS[C.REASONS.length - 1][1][0]; eq(C.setRejectReason(pl, [a], { reason: any }), [a], "every listed reason is accepted");
});
T("REJ-001", "giving a reason never changes a song's state, order, counts or when it was rejected", () => {
  const pl = P(); const ids = pend(pl, 800, 8); C.approve(pl, ids.slice(0, 4)); C.reject(pl, [ids[1], ids[5]]); const fromBefore = pl.rels[ids[1]].from;
  const before = states(pl), at = stamp(pl, [ids[1], ids[5]]);
  C.setRejectReason(pl, [ids[1], ids[5]], { reason: R[5], text: "space" }, { at }); C.validate(pl);
  eq(states(pl), before); eq([pl.rels[ids[1]].state, pl.rels[ids[1]].from, pl.rels[ids[1]].changedAt], ["REJECTED", fromBefore, at[ids[1]]]);
  const last = pl.history[pl.history.length - 1]; eq([last.type, last.ids, last.reason, last.text], ["reason", [ids[1], ids[5]], R[5], "space"], "logged");
});
T("OPS-001", "a reason survives saving and loading, and reaches the evidence the engines read", () => {
  const pl = P(); const ids = pend(pl, 900, 5); C.reject(pl, [ids[0]]); C.reject(pl, ids.slice(1, 3)); C.setRejectReason(pl, ids.slice(1, 3), { reason: R[6], text: "calmer" });
  const back = C.checkShape(JSON.parse(JSON.stringify(pl))); C.validate(back);
  eq(ids.map(x => [back.rels[x].state, back.rels[x].reason || null, back.rels[x].text || null]), [["REJECTED", null, null], ["REJECTED", R[6], "calmer"], ["REJECTED", R[6], "calmer"], ["PENDING", null, null], ["PENDING", null, null]]);
  const ev = C.evidence(back, get).rejected.map(r => [r.t.id, r.reason, r.text]);
  eq(ev.sort(), [[ids[0], null, null], [ids[1], R[6], "calmer"], [ids[2], R[6], "calmer"]].sort());
});
/* the undo arrow (FB-029): an exact reversal of one rejection */
const snap = (pl, ids) => ids.map(x => { const r = pl.rels[x]; return { id: x, state: r.state, origin: r.origin || null, mandatory: !!r.mandatory, restoredAt: r.restoredAt || null, pos: pl.order.indexOf(x) }; });
const withAt = (pl, sn) => sn.map(x => Object.assign({ at: pl.rels[x.id].changedAt }, x));
T("FB-029", "undo puts removed songs back in their places with their origin and must-include", () => {
  const pl = P(); const ids = pend(pl, 300, 6); C.approve(pl, ids, C.ORIGIN.FILL); pl.rels[ids[0]].mandatory = true; const before = pl.order.slice();
  const sn = snap(pl, [ids[0], ids[3], ids[5]]); tick(); C.reject(pl, [ids[0], ids[3], ids[5]]); const got = C.undoReject(pl, withAt(pl, sn));
  eq(got.sort(), [ids[0], ids[3], ids[5]].sort()); eq(pl.order, before); eq(pl.rels[ids[0]].mandatory, true); eq(pl.rels[ids[3]].origin, C.ORIGIN.FILL);
  eq(pl.history.slice(-2).map(e => e.type), ["reject", "undo"]);
});
T("FB-029", "undo of a waiting song leaves it waiting, not marked restored", () => {
  const pl = P(); const ids = pend(pl, 320, 2); const sn = snap(pl, [ids[0]]); tick(); C.reject(pl, [ids[0]]); C.undoReject(pl, withAt(pl, sn));
  eq([pl.rels[ids[0]].state, pl.rels[ids[0]].restoredAt || null], ["PENDING", null]);
});
T("FB-029", "a song changed since the rejection is left alone; nothing logged when nothing changed", () => {
  const pl = P(); const ids = pend(pl, 340, 2); const sn = snap(pl, [ids[0]]); tick(); C.reject(pl, [ids[0]]); const w = withAt(pl, sn);
  tick(); C.restore(pl, ids[0], "PENDING"); tick(); C.reject(pl, [ids[0]]); const n = pl.history.length;
  eq(C.undoReject(pl, w), []); eq(pl.rels[ids[0]].state, "REJECTED"); eq(pl.history.length, n);
});
T("FB-029", "a removed song that no longer fits stays rejected (the playlist filled up meanwhile)", () => {
  const pl = C.createPlaylist({ name: "Example_2", method: "ARTISTS_AND_SONGS", direction: {}, capacity: 10 }); const ids = pend(pl, 360, 11); C.approve(pl, ids.slice(0, 10));
  const sn = snap(pl, [ids[0]]); tick(); C.reject(pl, [ids[0]]); const w = withAt(pl, sn); C.approve(pl, [ids[10]]);
  const why = {}; eq(C.undoReject(pl, w, why), []); eq(why.full, [ids[0]], "reported as left out for lack of room"); eq(pl.rels[ids[0]].state, "REJECTED"); C.validate(pl);
});
T("FB-029", "a song changed since the rejection isn't reported as left out for lack of room", () => {
  const pl = P(); const ids = pend(pl, 380, 2); const sn = snap(pl, [ids[0]]); tick(); C.reject(pl, [ids[0]]); const w = withAt(pl, sn);
  tick(); C.restore(pl, ids[0], "PENDING"); const why = {}; eq(C.undoReject(pl, w, why), []); eq(why.full, []);
});
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
