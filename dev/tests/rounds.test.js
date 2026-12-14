// Round ownership (register O09, ROUND-NEW-01/02/03): every waiting suggestion belongs to the round that found it; a failed round can
// put its old queue back only while it still owns the queue, and a waiting pick is valid only for the exact suggestion it was taken from.
const C = require(__dirname + "/../../app/core.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
const T = {}; const tr = i => (T["s" + i] = T["s" + i] || { id: "s" + i, t: "Song " + i, a: "Artist " + i, aid: [i], dur: 180 + i * 10 }); const get = id => T[id];
const fresh = () => { const pl = C.createPlaylist({ name: "test", capacity: 10 }); C.appendCandidates(pl, [1, 2, 3].map(tr), { batchId: "old" }, get); return pl; };
const valid = pl => { try { C.validate(pl); return true; } catch (e) { return e.message; } };

{ const pl = fresh(); ok("a waiting suggestion records the round that found it", pl.rels.s1.round === pl.round, pl.rels.s1); }
// ROUND-NEW-01: an older round fails after a newer round suggested and skipped the same song
{ const pl = fresh(), snapA = C.clearUndecided(pl, { keep: true }); const snapB = C.clearUndecided(pl, { keep: true });
  C.appendCandidates(pl, [tr(1)], { batchId: "new" }, get); C.skip(pl, ["s1"]);
  const back = C.restoreUndecided(pl, snapA);
  ok("an older failed round can't put its queue back over a newer round (even after a Skip)", back.length === 0 && !pl.rels.s1 && !pl.rels.s2, { back, rels: Object.keys(pl.rels) }); }
// ROUND-NEW-03: a newer round finished empty, or found only songs the old round had
{ const pl = fresh(), snapA = C.clearUndecided(pl, { keep: true }); C.clearUndecided(pl, { keep: true });
  ok("…nor over a newer round that found nothing", C.restoreUndecided(pl, snapA).length === 0 && !Object.keys(pl.rels).length, Object.keys(pl.rels)); }
{ const pl = fresh(), snapA = C.clearUndecided(pl, { keep: true }); C.clearUndecided(pl, { keep: true }); C.appendCandidates(pl, [tr(2)], { batchId: "new" }, get);
  ok("…nor over a newer round that found only songs the old one had", C.restoreUndecided(pl, snapA).length === 0 && Object.keys(pl.rels).join() === "s2", Object.keys(pl.rels)); }
{ const pl = fresh(), snap = C.clearUndecided(pl, { keep: true });
  ok("its own failed round, with nothing newer, puts the queue back", C.restoreUndecided(pl, snap).length === 3 && valid(pl) === true, Object.keys(pl.rels)); }
// review, 13 Dec: two rounds started one after the other (two tabs), both fail: the queue from before both comes back
{ const pl = fresh(), snapA = C.clearUndecided(pl, { keep: true }), snapB = C.clearUndecided(pl, { keep: true });
  const a = C.restoreUndecided(pl, snapA), b = C.restoreUndecided(pl, snapB);
  ok("two overlapping rounds that both fail: the older one can't restore, the newer one puts back the queue from before both", a.length === 0 && b.length === 3 && valid(pl) === true, { a, b, rels: Object.keys(pl.rels) }); }
{ const pl = fresh(), snapA = C.clearUndecided(pl, { keep: true }); C.appendCandidates(pl, [tr(4)], { batchId: "A" }, get); const snapB = C.clearUndecided(pl, { keep: true });
  ok("…but a round that had already found songs hands on only its own", snapB.rels.map(([id]) => id).join() === "s4" && !pl.cleared.rels.some(([id]) => id === "s1"), snapB.rels.map(([id]) => id)); }
// review, 13 Dec (second): a round that ended normally, even with nothing found, hands nothing on; nor does a changed direction
{ const pl = fresh(); C.clearUndecided(pl, { keep: true }); C.roundDone(pl, pl.round); const snap2 = C.clearUndecided(pl, { keep: true });
  ok("a round that ended normally with nothing found doesn't hand on the queue from before it", C.restoreUndecided(pl, snap2).length === 0 && !Object.keys(pl.rels).length, Object.keys(pl.rels)); }
{ const pl = fresh(); C.clearUndecided(pl, { keep: true }); C.editDirection(pl, { text: "something else", form: {} }); const snap2 = C.clearUndecided(pl, { keep: true });
  ok("…nor across a change of direction", !snap2.rels.length && C.restoreUndecided(pl, snap2).length === 0, Object.keys(pl.rels)); }
{ const pl = fresh(); pl.cleared = { round: pl.round, epoch: pl.epoch, rels: "damaged" }; let threw = null; try { C.clearUndecided(pl, { keep: true }); } catch (e) { threw = e.message; }
  const pl2 = fresh(); pl2.cleared = { rels: 5 }; C.checkShape(pl2);
  ok("a damaged carried queue (from a restored backup) doesn't break a new round, and the shape check drops it", threw === null && !("cleared" in pl2), { threw, cleared: pl2.cleared }); }
// ROUND-NEW-02: an older waiting pick, the same song suggested again in a new round
{ const pl = fresh(), pick = { id: "s1", rv: C.relToken(pl, "s1") }; C.clearUndecided(pl); C.appendCandidates(pl, [tr(1)], { batchId: "new" }, get);
  ok("a waiting pick from an older round doesn't approve the same song suggested again in a new round", C.fillCommit(pl, [pick], get).length === 0 && pl.rels.s1.state === "PENDING", pl.rels.s1); }
{ const pl = fresh(), pick = { id: "s1", rv: C.relToken(pl, "s1") };
  ok("…while a pick of the suggestion still waiting is approved", JSON.stringify(C.fillCommit(pl, [pick], get)) === '["s1"]', pl.rels.s1); }
{ const pl = fresh(), pick = { id: "s2", rv: C.relToken(pl, "s2") }; C.skip(pl, ["s2"]); C.appendCandidates(pl, [tr(2)], { batchId: "old" }, get);
  ok("…and a pick of a suggestion skipped and found again in the same round isn't approved either", C.fillCommit(pl, [pick], get).length === 0, pl.rels.s2); }
{ const pl = fresh(); delete pl.round; Object.values(pl.rels).forEach(r => delete r.round);
  ok("an older playlist with no round numbers still works", C.relToken(pl, "s1") && C.fillCommit(pl, [{ id: "s1", rv: C.relToken(pl, "s1") }], get).length === 1 && valid(pl) === true, pl); }
// compendium STATE-01: the round that cleared the queue found a song, and the user skipped it; then the round fails
{ const pl = fresh(), snap = C.clearUndecided(pl, { keep: true }); C.appendCandidates(pl, [tr(1)], { batchId: "new" }, get); C.skip(pl, ["s1"]);
  const back = C.restoreUndecided(pl, snap);
  ok("a round that added a song (since skipped) doesn't get the old queue back over that Skip", back.length === 0 && !pl.rels.s1, { back, rels: Object.keys(pl.rels) }); }
{ const pl = fresh(), snap = C.clearUndecided(pl, { keep: true }); C.appendCandidates(pl, [tr(4)], { batchId: "new" }, get); C.approve(pl, ["s4"]);
  ok("…nor over an approval of what it found", C.restoreUndecided(pl, snap).length === 0 && !pl.rels.s1 && pl.rels.s4.state === "APPROVED", Object.keys(pl.rels)); }
{ const pl = fresh(), snap = C.clearUndecided(pl, { keep: true });
  ok("a round that added nothing still gets the old queue back", C.restoreUndecided(pl, snap).join() === "s1,s2,s3", Object.keys(pl.rels)); }
{ const pl = fresh(); pl.addedRound = "x"; C.checkShape(pl); ok("a damaged record of the round that added songs is dropped", !("addedRound" in pl), pl.addedRound); }
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
