// Skip, Recalibrate and Remove (owner's decision, 12 Dec 2026, from the audit's §13): Skip takes a suggestion out of this round with no
// record of any kind; Recalibrate replaces every undecided suggestion; removing an approved song is neutral, not a rejection.
const C = require(__dirname + "/../../app/core.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
const T = {}; const tr = i => (T["s" + i] = T["s" + i] || { id: "s" + i, t: "Song " + i, a: "Artist " + i, aid: [i], dur: 180 + i * 10 }); const get = id => T[id];
const fresh = () => { const pl = C.createPlaylist({ name: "test", capacity: 10 }); C.appendCandidates(pl, [1, 2, 3, 4].map(tr), { batchId: "b1" }, get); C.approve(pl, ["s1"]); C.reject(pl, ["s2"]); return pl; };
const valid = pl => { try { C.validate(pl); return true; } catch (e) { return e.message; } };

// Skip
{ const pl = fresh(), h0 = pl.history.length, out = C.skip(pl, ["s3", "s1", "s2"]);
  ok("Skip removes a waiting suggestion, and only a waiting one", JSON.stringify(out) === '["s3"]' && !pl.rels.s3 && pl.rels.s1.state === "APPROVED" && pl.rels.s2.state === "REJECTED", { out, rels: pl.rels });
  ok("…with no record of any kind (no history entry, nothing on the song)", pl.history.length === h0 && !JSON.stringify(pl).includes('"s3"'), pl.history.slice(h0));
  ok("…and it can be suggested again later", C.appendCandidates(pl, [tr(3)], { batchId: "b2" }, get).added[0] === "s3" && pl.rels.s3.state === "PENDING", null);
  ok("…and the playlist stays valid", valid(pl) === true, valid(pl)); }

// Recalibrate: a new round replaces every undecided suggestion
{ const pl = fresh(); C.addMandatory(pl, ["s9"], get); tr(9); const out = C.clearUndecided(pl);
  ok("a new round clears every waiting suggestion", JSON.stringify(out.sort()) === '["s3","s4"]' && !pl.rels.s3 && !pl.rels.s4, out);
  ok("…keeps approved, must-include and rejected songs", pl.rels.s1.state === "APPROVED" && pl.rels.s9.mandatory && pl.rels.s2.state === "REJECTED", null);
  ok("…records only how many were cleared, not which", JSON.stringify(pl.history[pl.history.length - 1]).indexOf("s3") < 0 && pl.history[pl.history.length - 1].cleared === 2, pl.history[pl.history.length - 1]);
  const a = C.appendCandidates(pl, [3, 5].map(tr), { batchId: "b2" }, get);
  ok("…and a cleared suggestion can come back in the new round", JSON.stringify(a.added) === '["s3","s5"]' && C.counts(pl).pending === 2, a);
  ok("two rounds leave only the second one waiting (it used to add up)", (() => { const p = fresh(); C.clearUndecided(p); C.appendCandidates(p, [5, 6].map(tr), { batchId: "b2" }, get); return C.idsIn(p, "PENDING").sort().join() === "s5,s6"; })(), null);
  ok("…and the playlist stays valid", valid(pl) === true, valid(pl)); }

// a round that fails puts the cleared suggestions back (review of 12 Dec: an offline or quota error used to lose them all)
{ const pl = fresh(), snap = C.clearUndecided(pl, { keep: true }); C.appendCandidates(pl, [tr(4)], { batchId: "b2" }, get);
  const back = C.restoreUndecided(pl, snap);
  /* round ownership (rounds.test.js): once the new round has added a suggestion it owns the queue, so the old one isn't put back */
  ok("a round that already added something keeps the queue (the old suggestions aren't put back over it)", back.length === 0 && !pl.rels.s3 && pl.rels.s4.batch === "b2", { back, rels: pl.rels });
  ok("…and the playlist stays valid", valid(pl) === true, valid(pl)); }
{ const pl = fresh(), snap = C.clearUndecided(pl, { keep: true }); C.appendCandidates(pl, [tr(8)], { batchId: "other-tab" }, get);
  ok("…but not on top of a round another tab saved meanwhile", C.restoreUndecided(pl, snap).length === 0 && !pl.rels.s3 && pl.rels.s8, null); }
{ const pl = fresh(); C.approve(pl, ["s3"]); const snap = C.remove(pl, ["s3"]); pl.epoch++; const why = {};
  ok("undo after a reset says why it couldn't", C.unremove(pl, snap, why).length === 0 && JSON.stringify(why.reset) === '["s3"]', why); }
{ const pl = fresh(), snap = C.clearUndecided(pl, { keep: true }); pl.epoch++; ok("…but not into a playlist that was reset meanwhile", C.restoreUndecided(pl, snap).length === 0 && !pl.rels.s3, null); }
{ const pl = fresh(); C.approve(pl, ["s3"]); const snap = C.remove(pl, ["s3"]); pl.epoch++;
  ok("undo of a removal doesn't reach into a playlist reset since", C.unremove(pl, snap).length === 0 && !pl.rels.s3, null); }

// Remove: neutral
{ const pl = fresh(); C.approve(pl, ["s3"]); const order0 = pl.order.slice(), snap = C.remove(pl, ["s1"]);
  ok("Remove takes an approved song out of the playlist", !pl.rels.s1 && !pl.order.includes("s1") && C.counts(pl).approved === 1, { order: pl.order });
  ok("…and doesn't make it a rejection", C.idsIn(pl, "REJECTED").join() === "s2" && !C.evidence(pl, get).rejected.some(x => x.t.id === "s1"), C.idsIn(pl, "REJECTED"));
  ok("…its approval no longer counts", !C.evidence(pl, get).manual.some(t => t.id === "s1"), null);
  const back = C.appendCandidates(pl, [tr(1)], { batchId: "b2" }, get);
  ok("…and it can be suggested again (not skipped as rejected)", back.added[0] === "s1" && back.rejectedSkip === 0, back);
  C.skip(pl, ["s1"]); const undone = C.unremove(pl, snap);
  ok("undo puts it back where it was, as it was", JSON.stringify(undone) === '["s1"]' && JSON.stringify(pl.order) === JSON.stringify(order0) && pl.rels.s1.origin === C.ORIGIN.MANUAL, { order: pl.order, rel: pl.rels.s1 });
  ok("Remove leaves waiting and rejected songs alone", JSON.stringify(C.remove(pl, ["s2", "s4"])) === "[]" && pl.rels.s2.state === "REJECTED" && pl.rels.s4.state === "PENDING", null);
  ok("…and the playlist stays valid", valid(pl) === true, valid(pl)); }
{ const pl = C.createPlaylist({ name: "test", capacity: 10 }); C.appendCandidates(pl, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(tr), { batchId: "b1" }, get);
  C.approve(pl, ["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8", "s9", "s10"]); const snap = C.remove(pl, ["s1"]); C.approve(pl, ["s11"]);
  ok("undo doesn't overfill a playlist that filled up meanwhile", C.unremove(pl, snap).length === 0 && C.counts(pl).approved === 10 && !pl.rels.s1, C.counts(pl)); }

// Fill: a waiting pick that was skipped or cleared meanwhile must not come back as a fresh approval
{ const pl = fresh(); C.skip(pl, ["s3"]); const got = C.fillCommit(pl, [{ id: "s3" }, { id: "s4" }, { id: "s7", isNew: true }], id => tr(+id.slice(1)));
  ok("Fill: a skipped waiting pick isn't approved; a waiting one and a new one are", JSON.stringify(got) === '["s4","s7"]' && !pl.rels.s3, got); }
// Fill: as many as chosen (compendium O09, UX-NEW-01), never more than are open
{ const pl = fresh(); const got = C.fillCommit(pl, [{ id: "s3" }, { id: "s4" }, { id: "s7", isNew: true }, { id: "s8", isNew: true }], id => tr(+id.slice(1)), 2);
  ok("Fill with a chosen number approves at most that many, in the picks' order", JSON.stringify(got) === '["s3","s4"]' && C.counts(pl).approved === 3, got);
  const pl2 = fresh(); C.approve(pl2, ["s3", "s4"]); C.appendCandidates(pl2, [5, 6, 7, 8, 9, 10, 11].map(tr), { batchId: "b2" }, get); C.approve(pl2, ["s5", "s6", "s7", "s8", "s9", "s10"]);
  const got2 = C.fillCommit(pl2, [{ id: "s11" }, { id: "s12", isNew: true }], id => tr(+id.slice(1)), 25);
  ok("…and never more than the playlist has room for", JSON.stringify(got2) === '["s11"]' && C.counts(pl2).approved === 10, { got2, c: C.counts(pl2) }); }

console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
