/* MIXER — core playlist rules.
   Pure logic (no DOM), shared by the app and the tests. Implements the Master Ruleset:
   playlist isolation, three song states, capacity as a ceiling, additive recalibration,
   delegated random fill, rejection = removal, explicit completion, preserve/reset edits. */
(function (G) {
"use strict";

/* ---------- configuration (CAP-002 / DATA-001) ---------- */
const CONFIG = { maxConfirmed: 250, minCapacity: 10, capacityStep: 10 };
function capacityOptions(cfg = CONFIG) { const o = []; for (let c = cfg.minCapacity; c <= cfg.maxConfirmed; c += cfg.capacityStep) o.push(c); return o; }

const S = { P: "PENDING", A: "APPROVED", R: "REJECTED" };
const ORIGIN = {
  MANDATORY: "MANDATORY_INCLUSION", MANUAL: "MANUAL_INDIVIDUAL", BATCH: "MANUAL_BATCH",
  RESTORE: "MANUAL_RESTORATION", FILL: "DELEGATED_RANDOM_FILL", MIGRATED: "MIGRATED_CONFIRMED",
  CONFIRMED: "MANUAL_CONFIRMED"
};
const MANUAL_ORIGINS = new Set([ORIGIN.MANDATORY, ORIGIN.MANUAL, ORIGIN.BATCH, ORIGIN.RESTORE, ORIGIN.MIGRATED, ORIGIN.CONFIRMED]);
const REASONS = [
  ["Energy and rhythm", ["Too mellow", "Too energetic", "Too slow", "Too fast", "Incorrect rhythm", "Insufficient momentum"]],
  ["Musical compatibility", ["Incorrect mood", "Incorrect genre", "Incorrect atmosphere", "Unsuitable vocals", "Unsuitable production", "Doesn't match the playlist's identity"]],
  ["Curation balance", ["Excessive artist repetition", "Too similar to existing songs", "Overplayed", "Excessively niche", "Redundant selection", "Incorrect version", "Prefer another song"]],
  ["Other", ["Other reason"]]
];

class OpError extends Error { constructor(code, message, info) { super(message); this.code = code; this.info = info || {}; } }
const now = () => Date.now();
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const uniq = a => [...new Set(a)];
const sleep = ms => new Promise(r => setTimeout(r, ms));
/* Deezer's explicit_lyrics codes: 1 and 4 explicit, 3 clean */
const expOf = ex => (ex === 1 || ex === 4 ? "explicit" : ex === 3 ? "clean" : "");

/* ---------- track identity (QUAL-019, user policy) ----------
   Same recording = same song (single / album / remaster / deluxe merge).
   Clean and explicit are separate songs and labelled.
   Remix, live, acoustic, sped-up and similar versions are separate songs. */
/* lower case with Latin accents folded ("Despechá" = "despecha", "Bjørk" = "bjork"); every other script keeps its letters, so
   "夜に駆ける", "사랑해" and "Москва" stay themselves instead of becoming empty (which made all of them one song and one artist) */
const FOLD = { "ø": "o", "ß": "ss", "æ": "ae", "œ": "oe", "ł": "l", "đ": "d", "ð": "d", "þ": "th", "ı": "i" };
function fold(s) { return String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[øßæœłđðþı]/g, c => FOLD[c]); }
function norm(s) {
  return fold(s).replace(/&/g, " and ").replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim();
}
function firstArtist(a) { return String(a || "").split(/;|,|&| x | feat\.? | ft\.? /i)[0].trim(); }
const VTAGS = [
  ["remix", /\bre-?mix(ed)?\b|\brmx\b/], ["live", /\blive\b|\ben vivo\b|\bao vivo\b/], ["acoustic", /\bacoustic\b|\bac[uú]stic[oa]\b|\bunplugged\b/],
  ["sped up", /\bsped[ -]?up\b|\bspeed[ -]?up\b/], ["slowed", /\bslowed\b/], ["instrumental", /\binstrumental\b/], ["karaoke", /\bkaraoke\b/],
  ["a cappella", /\ba ?cap+el+a\b/], ["language version", /\b(japanese|korean|english|chinese|spanish|portuguese|french|german|thai|mandarin|cantonese) ?ver(\.|sion)?(?=[\s\)\]-]|$)/], ["demo", /\bdemo\b/], ["extended", /\bextended\b/], ["cover", /\bcover\b/], ["nightcore", /\bnightcore\b/],
  ["8d", /\b8d\b/], ["edit", /\b(tiktok|clean) edit\b/]
];
/* words that are also ordinary title words ("Live Forever", "Cover Me Up", "Instrumental") mark a version only where versions are
   written: in brackets or after " - " ("Song (Live)", "Song - Acoustic"). The others mark a version anywhere in the title */
const VDECOR = new Set(["live", "acoustic", "cover", "demo", "extended", "instrumental"]);
/* where a title writes its version: in brackets (full-width too), between ～ or 〜 or -dashes- at the end ("Song -Live-", "Song ～Acoustic Ver.～"),
   in a bracket left open at the end ("Song (Live"), or after a dash */
function decoration(s) { const parts = []; let bare = s.replace(/[\(\[（［【]([^\)\]）］】]*)[\)\]）］】]/g, (m, x) => { parts.push(x); return " "; });
  bare = bare.replace(/\s*[～〜~]([^～〜~]+)[～〜~]\s*$|\s+-(\S[^-]*\S)-\s*$|\s*[\(\[（［【]([^\)\]）］】]*)$/, (m, a, b, c) => { parts.push(a || b || c); return " "; });
  const d = /\s+[-–—]\s+(.*)$/.exec(bare); if (d) parts.push(d[1]); return parts.join(" | "); }
/* a typed search ("bohemian rhapsody instrumental") names versions anywhere: query = true */
function versionTags(t, query) { const s = String(t || "").toLowerCase(), deco = query ? s : decoration(s); return VTAGS.filter(([n, re]) => re.test(VDECOR.has(n) ? deco : s)).map(([n]) => n).sort(); }
/* the title without bracketed parts, a " - …" tail or a bare "feat." credit. A bare "with" stays: it's part of titles like "Stay With Me"
   (a credit "with" comes in brackets, which are removed anyway). The song table's builder (dev/tools/lbsongs.py base) and its
   lookups (catalog.songBase) use the same rule */
/* an en or em dash tail is dropped from a title only when it names a version or an edition ("– Live at Knebworth", "— 2011 Remaster"):
   otherwise it is part of the title, and songs that differ only there are different songs ("Of Matter – Proxy" and "– Retrospect",
   a sonata's movements). A " - " tail is dropped as before */
/* what a bracket or a tail after a dash names. Most name a credit, a version or an edition ("feat. X", "Remastered 2011", "Stripped",
   "From 'Frozen'") and come off, as they always did. A part stays part of the title, because it names a song of its own ("Pt. 2",
   "(II)", "Movement - I", "Interlude"). (A re-recording such as "Taylor's Version" still counts as the same song, so a playlist
   doesn't get both.)
   After an en or em dash only a credit, version or edition comes off: there the tail is usually a subtitle ("Of Matter – Proxy") */
const apos = s => String(s).replace(/[’‘`´]/g, "'");
const partOf = x => { const s = apos(x).trim(); return /^(pt\.?|part|parte|movement|mvt\.?|act|chapter|cap[ií]tulo|vol\.?|volume)\s*[\divxlc]+\b/i.test(s) || /^([ivxlc]+|\d{1,2})\.?$/i.test(s) || /^(interlude|intro|outro|reprise|skit)$/i.test(s); };
const keepPart = partOf;
const CREDIT = /^\s*(?:(?:feat\.?|ft\.?|featuring|with|con|prod\.?|produced by|from|de la pel[ií]cula|music from|theme from|tema de)\b|w\/)/i;
const editionTail = x => { const s = apos(x); if (keepPart(s)) return false;
  return CREDIT.test(s) || VTAGS.some(([, re]) => re.test(s.toLowerCase())) || /\b(remaster(ed)?|remasterizad[oa]|re-?recorded|edit|version|versi[oó]n|ver\.?|mix(ed)?|mono|stereo|deluxe|bonus( track)?|singles?|live|directo|acoustic|stripped|demo|instrumental|clean|explicit|censored|soundtrack|banda sonora|o\.?s\.?t|recorded|sessions?|(19|20)\d{2})\b/i.test(s); };
function baseTitle(t) {
  return norm(String(t || "").replace(/\s*[\(\[（［【]([^\)\]）］】]*)[\)\]）］】]/g, (m, x) => (keepPart(x) ? m : " ")).replace(/\s*[～〜~]([^～〜~]+)[～〜~]\s*$|\s+-(\S[^-]*\S)-\s*$|\s*[\(\[（［【]([^\)\]）］】]*)$/, (m, a, b2, c) => (keepPart(a || b2 || c || "") ? m : " "))
    .replace(/\s+[–—]\s+(.*)$/, (m, x) => (editionTail(x) ? "" : m)).replace(/\s+-\s+(.*)$/, (m, x) => (keepPart(x) ? m : "")).replace(/\s(feat|ft)\.?\s.*$/i, ""));
}
function explicitClass(m) { return m && (m.exp === "explicit" || m.exp === "clean") ? m.exp : ""; }
/* Catalog rows and playlist decisions must agree about distinct cuts. A guest
   credit can be in the title in one catalog and in the artist list in another. */
function recordingClash(a, b) {
  const label = t => explicitClass(t) || (t.spx === 1 ? "explicit" : "");
  if (label(a) && label(b) && label(a) !== label(b)) return true;
  if (a.isrc && a.isrc === b.isrc) {
    // A catalog code can be reused by an unrelated artist. A renamed listing
    // by the same artist still counts as one song.
    const leadA = norm(firstArtist(a.a)), leadB = norm(firstArtist(b.a));
    return !!(leadA && leadB && leadA !== leadB && (recordingTitle(a) !== recordingTitle(b) ||
      (a.dur && b.dur && Math.abs(a.dur - b.dur) > 6)));
  }
  if (a.dur && b.dur && Math.abs(a.dur - b.dur) > (a.isrc && b.isrc ? 2 : 6)) return true;
  const guest = t => norm((/\b(?:feat(?:uring)?|ft)\.?\s+([^\]\)）]+)/i.exec(t.t || "") || [])[1] || "");
  const x = guest(a), y = guest(b);
  if (x === y) return false;
  const credits = (t, g) => (" " + norm(t.a) + " ").includes(" " + g + " ") ||
    // "feat. B & C" can instead be credited as "A; B; C".
    norm(String(t.a || "").split(";").slice(1).join(" & ")) === g;
  return !!((x && !credits(b, x)) || (y && !credits(a, y)));
}
// Most comparisons on a large playlist have different titles. Avoid running every
// version/guest expression for each pair. Track details can be filled in later.
const titles = new WeakMap();
function recordingTitle(t) {
  const old = titles.get(t);
  if (old && old.raw === t.t) return old.base;
  const base = baseTitle(t.t);
  if (typeof t === "object") titles.set(t, { raw: t.t, base });
  return base;
}
function sameRecording(a, b) {
  if (!a || !b) return false;
  if (a.id && a.id === b.id) return true;
  if (a.isrc && b.isrc && a.isrc === b.isrc) return !recordingClash(a, b);
  const title = recordingTitle(a);
  if (!title || title !== recordingTitle(b) || recordingClash(a, b)) return false;
  if (versionTags(a.t).join() !== versionTags(b.t).join()) return false;
  const aa = String(a.a || "").split(/;\s*/).map(norm).filter(Boolean), bb = String(b.a || "").split(/;\s*/).map(norm).filter(Boolean);
  if (!aa.some(x => bb.includes(x)) && norm(firstArtist(a.a)) !== norm(firstArtist(b.a))) return false;
  return true;
}
function isrcYear(c) {
  const m = /^[A-Z]{2}[A-Z0-9]{3}(\d{2})[A-Z0-9]{5}$/.exec(String(c || "").toUpperCase().replace(/-/g, ""));
  if (!m) return null; const yy = +m[1], cur = new Date().getFullYear() % 100; return yy <= cur + 1 ? 2000 + yy : 1900 + yy;
}

/* ---------- playlist model (DATA-003..009) ---------- */
function createPlaylist({ name, method, direction, capacity, engine, artwork }) {
  if (!capacityOptions().includes(capacity)) throw new OpError("CAPACITY_VALUE", `Capacity must be one of ${CONFIG.minCapacity}–${CONFIG.maxConfirmed} in steps of ${CONFIG.capacityStep}.`);
  const nm = String(name || "").trim().slice(0, 100);
  if (!nm) throw new OpError("NAME", "Give the playlist a name.");
  const t = now();
  return { id: uid("p"), name: nm, artwork: artwork || null, method: method || "ARTISTS_AND_SONGS", direction: direction || {},
    capacity, engine: engine || { mode: "classic" }, status: "IN_PROGRESS", completedAt: null, createdAt: t, updatedAt: t,
    epoch: 1, round: 0, rels: {}, order: [], history: [], batches: [] };
}
function counts(pl) {
  let approved = 0, pending = 0, rejected = 0;
  for (const k in pl.rels) { const s = pl.rels[k].state; if (s === S.A) approved++; else if (s === S.P) pending++; else if (s === S.R) rejected++; }
  return { approved, pending, rejected, available: pl.capacity - approved };
}
const stateOf = (pl, id) => (pl.rels[id] ? pl.rels[id].state : null);
const idsIn = (pl, st) => Object.keys(pl.rels).filter(k => pl.rels[k].state === st);
function log(pl, type, detail) { pl.history.push(Object.assign({ at: now(), type }, detail || {})); pl.updatedAt = now(); }

function findDuplicate(pl, track, getTrack) {
  if (pl.rels[track.id]) return track.id;
  for (const k in pl.rels) { const t = getTrack(k); if (t && sameRecording(t, track)) return k; }
  return null;
}

/* ---------- operations (Section 22 contract) ---------- */
/* Approval sequence is separate from custom playback order. Existing playlists
   fall back to their saved decision times, with stable relation order for ties. */
function markApproved(pl, r) {
  pl.approvalSeq = (Number.isSafeInteger(pl.approvalSeq) ? pl.approvalSeq : 0) + 1;
  r.approvalSeq = pl.approvalSeq;
}
function addMandatory(pl, ids, getTrack) {
  ids = uniq(ids);
  if (getTrack) {
    const seen = [];
    ids = uniq(ids.map(id => {
      const t = getTrack(id); if (!t) return id;
      const key = findDuplicate(pl, t, getTrack) || (seen.find(x => sameRecording(x, t)) || t).id;
      seen.push(t); return key;
    }));
  }
  const fresh = ids.filter(id => stateOf(pl, id) !== S.A);
  const c = counts(pl);
  if (fresh.length > c.available) throw new OpError("CAPACITY", `Only ${c.available} open spot${c.available === 1 ? "" : "s"}, but ${fresh.length} must-include song${fresh.length === 1 ? "" : "s"} selected.`, { needed: fresh.length, available: c.available });
  for (const id of ids) {
    const r = pl.rels[id] || {};
    unpause(pl, getTrack?.(id));
    if (r.state === S.A) { r.mandatory = true; continue; }
    pl.rels[id] = { state: S.A, mandatory: true, origin: ORIGIN.MANDATORY, recAt: r.recAt || now(), changedAt: now() };
    markApproved(pl, pl.rels[id]); pl.order.push(id);
  }
  log(pl, "mandatory", { ids });
}
function approve(pl, ids, origin = ORIGIN.MANUAL) {
  ids = uniq(ids);
  const pend = ids.filter(id => stateOf(pl, id) === S.P);
  const blocked = ids.filter(id => stateOf(pl, id) === S.R);
  if (blocked.length) throw new OpError("REJECTED", "Rejected songs have to be restored before they can be approved.", { ids: blocked });
  const c = counts(pl);
  if (pend.length > c.available) throw new OpError("CAPACITY", `Only ${c.available} open spot${c.available === 1 ? "" : "s"} for ${pend.length} selected song${pend.length === 1 ? "" : "s"}.`, { needed: pend.length, available: c.available });
  for (const id of pend) { const r = pl.rels[id]; r.state = S.A; r.origin = origin; r.changedAt = now(); delete r.reason; delete r.text; markApproved(pl, r); pl.order.push(id); }
  if (pend.length) log(pl, "approve", { ids: pend, origin });
  return pend;
}
/* A direct pick is an ordinary approval. Reuse an existing recording even when the
   search result came from another catalog. Only a Restore button may undo a rejection. */
function addManual(pl, track, getTrack, restoreRejected = false) {
  const id = findDuplicate(pl, track, getTrack) || track.id, state = stateOf(pl, id);
  if (state === S.A) throw new OpError("DUPLICATE", "Already on this playlist.");
  if (pl.legacyOver || counts(pl).available < 1) throw new OpError("CAPACITY", "The playlist is full. Raise its capacity or remove a song first.");
  if (state === S.R) {
    if (!restoreRejected) throw new OpError("REJECTED", "This song was rejected. Choose Restore to add it.");
    restore(pl, id, S.A);
  } else if (state === S.P) approve(pl, [id]);
  else {
    const at = now();
    pl.rels[id] = { state: S.A, origin: ORIGIN.MANUAL, source: "manual", recAt: at, changedAt: at };
    if (track.isrc) pl.rels[id].isrc = track.isrc;
    markApproved(pl, pl.rels[id]); pl.order.push(id);
    log(pl, "approve", { ids: [id], origin: ORIGIN.MANUAL });
  }
  unpause(pl, track);
  return id;
}
/* fb.cut: removed to lower the capacity (setCapacity), which is never a judgment of the song */
function reject(pl, ids, fb = {}) {
  ids = uniq(ids).filter(id => stateOf(pl, id) === S.P || stateOf(pl, id) === S.A);
  for (const id of ids) {
    const r = pl.rels[id]; const was = r.state;
    if (was === S.A) pl.order = pl.order.filter(x => x !== id);
    r.state = S.R; r.from = was; r.mandatory = false; delete r.origin; r.changedAt = now();
    if (fb.reason) r.reason = fb.reason; else delete r.reason;
    if (fb.text) r.text = String(fb.text).slice(0, 1000); else delete r.text;
    if (fb.cut) r.cut = true; else delete r.cut;
  }
  if (ids.length) log(pl, "reject", Object.assign({ ids, reason: fb.reason || null, text: fb.text || null }, fb.cut ? { cut: true } : {}));
  return ids;
}
/* a reason given after the rejection (the note's "Tell Us Why."), for these songs in this playlist only (FB-005, FB-010, FB-011).
   Only songs still rejected get it: one restored since, or restored and rejected again (its changedAt no longer the one in o.at),
   is left out. It never changes a song's state. With neither a reason nor text, nothing changes. */
function setRejectReason(pl, ids, fb = {}, o = {}) {
  const reason = fb.reason == null || fb.reason === "" ? null : fb.reason;
  if (reason !== null && !REASONS.some(([, list]) => list.includes(reason))) throw new OpError("REASON", "Pick one of the listed reasons.");
  const text = fb.text == null ? "" : String(fb.text).trim().slice(0, 1000);
  if (!reason && !text) return [];
  const at = o.at || null;
  ids = uniq(ids).filter(id => stateOf(pl, id) === S.R && (!at || pl.rels[id].changedAt === at[id]));
  for (const id of ids) { const r = pl.rels[id]; if (reason) r.reason = reason; else delete r.reason; if (text) r.text = text; else delete r.text; }
  if (ids.length) log(pl, "reason", { ids, reason, text: text || null });
  return ids;
}
/* the notification's undo arrow (FB-029): puts back exactly what one rejection changed. snap holds each song as it was just
   before it (state, origin, must-include, restoredAt, place) and the stamp the rejection left; a song changed since is left alone,
   and a removed song that no longer fits (the playlist filled up meanwhile) stays rejected. One "undo" entry in the history */
/* why (optional): its "full" gets the songs left in Rejected because the playlist has no room for them */
function undoReject(pl, snap, why) {
  const done = []; if (why) why.full = [];
  for (const x of snap.slice().sort((a, b) => a.pos - b.pos)) {
    const r = pl.rels[x.id]; if (!r || r.state !== S.R || r.changedAt !== x.at) continue;
    if (x.state === S.A) { if (counts(pl).available < 1) { if (why) why.full.push(x.id); continue; } r.state = S.A; pl.order.splice(x.pos >= 0 ? Math.min(x.pos, pl.order.length) : pl.order.length, 0, x.id); }
    else if (x.state === S.P) r.state = S.P; else continue;
    if (x.origin) r.origin = x.origin; else delete r.origin; r.mandatory = !!x.mandatory;
    if (x.restoredAt) r.restoredAt = x.restoredAt; else delete r.restoredAt;
    delete r.reason; delete r.text; delete r.from; r.changedAt = now(); done.push(x.id);
  }
  if (done.length) log(pl, "undo", { ids: done });
  return done;
}
function restore(pl, id, dest) {
  const r = pl.rels[id];
  if (!r || r.state !== S.R) throw new OpError("STATE", "Only rejected songs can be restored.");
  if (dest === S.A) {
    const c = counts(pl);
    if (c.available < 1) throw new OpError("CAPACITY", "The playlist is full. Raise its capacity or remove a song first.", { needed: 1, available: 0 });
    r.state = S.A; r.origin = ORIGIN.RESTORE; markApproved(pl, r); pl.order.push(id);
  } else { r.state = S.P; r.restoredAt = now(); }
  delete r.reason; delete r.text; delete r.from; delete r.cut; r.changedAt = now();
  log(pl, "restore", { ids: [id], dest });
}
function confirmKeep(pl, id) { const r = pl.rels[id]; if (r && r.state === S.A && r.origin === ORIGIN.FILL) { r.origin = ORIGIN.CONFIRMED; markApproved(pl, r); r.changedAt = now(); log(pl, "confirm", { ids: [id] }); } }

/* Temporary, playlist-scoped rotation. Only compact keys and expiry rounds survive a reload.
   No relation, rejection, user history event, preference or artist penalty is created by a skip. */
const SKIP_ROUNDS = 4;
// Once a pause ends, ease a recording back into contention over twenty rounds.
// A sparse catalog can still return it. This is never taste evidence.
const FADE = 20;
function rotationKeys(t) {
  const keys = [];
  if (t.id) keys.push("id|" + t.id);
  const name = baseTitle(t.t), artist = norm(firstArtist(t.a));
  if (t.isrc) keys.push("isrc|" + String(t.isrc).toUpperCase().replace(/[\s-]/g, "") + "|" + artist);
  if (name && artist) keys.push([artist, name, versionTags(t.t).join(",")].join("|"));
  return keys.map(k => {
    let h = 2166136261;
    for (let i = 0; i < k.length; i++) h = Math.imul(h ^ k.charCodeAt(i), 16777619);
    return (h >>> 0).toString(36);
  });
}
function cooling(pl, t, includeWaiting = false) {
  if (!t || (!pl.pauses && !(includeWaiting && pl.offers))) return false;
  const round = pl.round || 0;
  return rotationKeys(t).some(k => (pl.pauses?.[k] >= round) || (includeWaiting && pl.offers?.[k] >= round));
}
function recentExposure(pl, t) {
  if (!t || !(pl.pauses || pl.offers)) return 0;
  const round = pl.round || 0;
  const fade = n => Number.isInteger(n) && n < round ? Math.max(0, 1 - (round - n - 1) / FADE) : 0;
  let level = 0;
  for (const key of rotationKeys(t))
    level = Math.max(level, fade(pl.pauses?.[key]), .65 * fade(pl.offers?.[key]));
  return level;
}
function rotate(pl, name, tracks, rounds) {
  const round = pl.round || 0, entries = new Map(Object.entries(pl[name] || {}).filter(([, n]) => Number.isInteger(n) && n >= round - FADE && n <= round + SKIP_ROUNDS));
  for (const t of tracks) for (const k of rotationKeys(t)) {
    entries.delete(k); entries.set(k, round + rounds);
  }
  if (entries.size) pl[name] = Object.fromEntries([...entries].slice(-4096));
  else delete pl[name];
}
function unpause(pl, t) {
  if (t && (pl.pauses || pl.offers)) for (const k of rotationKeys(t)) { delete pl.pauses?.[k]; delete pl.offers?.[k]; }
}
function skip(pl, ids, getTrack) {
  const out = uniq(ids).filter(id => stateOf(pl, id) === S.P);
  if (out.length) {
    rotate(pl, "pauses", out.map(id => getTrack?.(id) || { id, isrc: pl.rels[id].isrc }), SKIP_ROUNDS);
    for (const id of out) delete pl.rels[id];
    pl.updatedAt = now();
  }
  return out;
}
/* rounds (register O09): pl.round counts them; every waiting suggestion carries the round that found it, and relToken names one exact
   suggestion (its round and when it was suggested), so a pick taken from it can't approve a later suggestion of the same song */
const relToken = (pl, id) => { const r = pl.rels[id]; return r ? `${r.round || 0}:${r.v != null ? "v" + r.v : r.recAt || 0}` : null; };
function clearUndecided(pl, o = {}) { const ids = idsIn(pl, S.P), rels = o.keep ? ids.map(id => [id, JSON.parse(JSON.stringify(pl.rels[id]))]) : null;
  /* a round that starts while the previous one has added nothing yet (still running in another tab, or failed) takes over what that
     one cleared, so if this round fails too, the queue from before both comes back (review, 13 Dec) */
  const prev = pl.cleared; if (o.keep && prev && Array.isArray(prev.rels) && prev.epoch === pl.epoch && prev.round === (pl.round || 0) && !ids.some(id => (pl.rels[id].round || 0) === prev.round))
    for (const [id, rel] of prev.rels) if (!rels.some(([x]) => x === id) && !pl.rels[id]) rels.push([id, rel]);
  for (const id of ids) delete pl.rels[id]; pl.round = (pl.round || 0) + 1; if (ids.length) log(pl, "round", { cleared: ids.length });
  rotate(pl, "pauses", [], 0);
  // Give unreviewed suggestions two rounds off in Classic, including alternate catalog IDs.
  rotate(pl, "offers", ids.map(id => o.getTrack?.(id) || { id }), 1);
  if (o.keep) pl.cleared = { round: pl.round, epoch: pl.epoch, rels };
  return o.keep ? { ids, rels, epoch: pl.epoch, round: pl.round } : ids; }
/* a round that failed (offline, out of AI requests…) or was stopped before adding anything puts the cleared suggestions back, but only
   while it still owns the queue: no newer round since (even an empty one), nothing added in it, no reset; a song that came back
   meanwhile isn't duplicated */
function restoreUndecided(pl, snap, getTrack) {
  if (!snap || !snap.rels || snap.epoch !== pl.epoch || (snap.round != null && (pl.round || 0) !== snap.round)) return [];
  if (Object.values(pl.rels).some(r => r.state === S.P && (r.round || 0) === snap.round)) return [];
  /* a round that added songs owns the queue even when every one of them has since been skipped, approved or rejected: the old queue
     doesn't come back over those decisions (compendium STATE-01) */
  if (snap.round != null && pl.addedRound === snap.round) return []; const back = [];
  for (const [id, rel] of snap.rels) if (!pl.rels[id] && !(getTrack && getTrack(id) && findDuplicate(pl, getTrack(id), getTrack))) { pl.rels[id] = JSON.parse(JSON.stringify(rel)); back.push(id); }
  if (back.length) log(pl, "round-back", { restored: back.length }); if (pl.cleared && pl.cleared.round === snap.round) delete pl.cleared; return back; }
/* a round that ended (whether or not it found anything) no longer hands its cleared queue on (review, 13 Dec) */
function roundDone(pl, round) { if (pl.cleared && (round == null || pl.cleared.round === round)) { delete pl.cleared; return true; } return false; }
/* Removing an approved song is neutral: out of the playlist and its approval withdrawn, never a rejection, so it can be suggested
   again. Returns what undo needs */
function remove(pl, ids) {
  ids = uniq(ids).filter(id => stateOf(pl, id) === S.A); const snap = ids.map(id => ({ id, rel: JSON.parse(JSON.stringify(pl.rels[id])), pos: pl.order.indexOf(id), epoch: pl.epoch }));
  for (const id of ids) delete pl.rels[id]; pl.order = pl.order.filter(x => !ids.includes(x));
  if (ids.length) log(pl, "remove", { ids }); return snap;
}
/* undo of a removal: back where it was, as it was, if it hasn't come back meanwhile and there's room */
function unremove(pl, snap, why, getTrack) {
  const done = []; if (why) { why.full = []; why.reset = []; }
  for (const x of snap.slice().sort((a, b) => a.pos - b.pos)) { if (x.epoch != null && x.epoch !== pl.epoch) { if (why) why.reset.push(x.id); continue; } const t = getTrack && getTrack(x.id);
    if (pl.rels[x.id] || (t && findDuplicate(pl, t, getTrack)) ||
        (x.rel.isrc && Object.entries(pl.rels).some(([id, r]) => r.isrc === x.rel.isrc && (!t || !getTrack(id))))) continue;
    if (counts(pl).available < 1) { if (why) why.full.push(x.id); continue; }
    pl.rels[x.id] = Object.assign(JSON.parse(JSON.stringify(x.rel)), { changedAt: now() }); pl.order.splice(x.pos >= 0 ? Math.min(x.pos, pl.order.length) : pl.order.length, 0, x.id); done.push(x.id); }
  if (done.length) log(pl, "unremove", { ids: done }); return done;
}
/* Recalibration / initial generation: append unique, eligible candidates only (REC-005..011) */
function appendCandidates(pl, tracks, { batchId, source }, getTrack) {
  const added = []; let dupes = 0, rejectedSkip = 0;
  for (const t of tracks) {
    const dup = findDuplicate(pl, t, getTrack);
    if (dup) { if (stateOf(pl, dup) === S.R) rejectedSkip++; else dupes++; continue; }
    if (added.some(x => sameRecording(getTrack(x) || { id: x }, t))) { dupes++; continue; }
    pl.relSeq = (pl.relSeq || 0) + 1; pl.rels[t.id] = { state: S.P, batch: batchId, source: source || "recalibrate", round: pl.round || 0, v: pl.relSeq, recAt: now(), changedAt: now() };
    if (t.isrc) pl.rels[t.id].isrc = t.isrc;
    added.push(t.id);
  }
  if (added.length && pl.cleared && pl.cleared.round === (pl.round || 0)) delete pl.cleared; /* this round has its own queue now */
  if (added.length) pl.addedRound = pl.round || 0; /* …even once its songs are skipped or decided: see restoreUndecided */
  if (batchId) { const b = pl.batches.find(x => x.id === batchId); if (b) b.count += added.length; else pl.batches.push({ id: batchId, at: now(), source: source || "recalibrate", count: added.length }); }
  log(pl, "candidates", { batchId, added: added.length, dupes, rejectedSkip });
  return { added, dupes, rejectedSkip };
}
/* Random fill commit: delegated approval, capped at open spots at commit time (FILL-011..023, OPS-009..011) */
/* max: how many the user chose to add (Random fill's "how many"); never more than the playlist has room for */
function fillCommit(pl, picks, getTrack, max) {
  let room = Math.min(counts(pl).available, max > 0 ? max : Infinity); const approved = [];
  for (const p of picks) {
    if (room <= 0) break;
    const st = stateOf(pl, p.id);
    if (st === S.P && p.rv != null && relToken(pl, p.id) !== p.rv) continue; /* picked from an earlier suggestion of this song */
    if (st === S.P) { const r = pl.rels[p.id]; r.state = S.A; r.origin = ORIGIN.FILL; r.changedAt = now(); pl.order.push(p.id); approved.push(p.id); room--; continue; }
    /* a waiting pick that was skipped or cleared while Fill ran isn't waiting any more: it never comes back as a new approval */
    if (st || !p.isNew) continue;
    const t = getTrack(p.id); if (t && findDuplicate(pl, t, getTrack)) continue;
    pl.rels[p.id] = { state: S.A, origin: ORIGIN.FILL, source: "fill", recAt: now(), changedAt: now() };
    pl.order.push(p.id); approved.push(p.id); room--;
  }
  log(pl, "fill", { ids: approved, remaining: counts(pl).available });
  return approved;
}
function setCapacity(pl, cap, removeIds = [], fb = {}) {
  if (!capacityOptions().includes(cap)) throw new OpError("CAPACITY_VALUE", "Pick a capacity from the list.");
  const c = counts(pl); let removed = 0;
  if (cap < c.approved) {
    const excess = c.approved - cap;
    const valid = uniq(removeIds).filter(id => stateOf(pl, id) === S.A);
    if (valid.length < excess) throw new OpError("EXCESS", `Remove at least ${excess} song${excess === 1 ? "" : "s"} to lower the capacity to ${cap}.`, { excess });
    reject(pl, valid, Object.assign({}, fb, { cut: true })); /* marked, so the reason picked here is kept but never read as a judgment */
    removed = valid.length;
  }
  const old = pl.capacity; pl.capacity = cap; delete pl.legacyOver;
  log(pl, "capacity", { from: old, to: cap, removed }); /* "removed": this record marks its cuts itself (see cutIds) */
}
function setStatus(pl, status) {
  if (status !== "COMPLETED" && status !== "IN_PROGRESS") throw new OpError("STATUS", "Unknown status.");
  pl.status = status; pl.completedAt = status === "COMPLETED" ? now() : null; log(pl, "status", { status });
}
function reorder(pl, id, toIndex) {
  const i = pl.order.indexOf(id); if (i < 0) throw new OpError("STATE", "Only songs on the playlist can be moved.");
  pl.order.splice(i, 1); pl.order.splice(Math.max(0, Math.min(toIndex, pl.order.length)), 0, id); pl.updatedAt = now();
}
/* a whole new order (arranging while the list is sorted saves what's on screen): the same songs, rearranged */
function setOrder(pl, ids) {
  const a = [...pl.order].sort(), b = [...ids].sort();
  if (a.length !== b.length || a.some((x, i) => x !== b[i])) throw new OpError("STATE", "The playlist changed. Try again.");
  pl.order = ids.slice(); pl.updatedAt = now();
}
function editDirection(pl, direction, { reset = false } = {}) {
  pl.direction = direction; pl.dirRev = (pl.dirRev || 0) + 1; /* a run started on the old direction can't save into the new one */
  delete pl.cleared; /* suggestions cleared under the old direction are never put back under the new one */
  if (reset) {
    delete pl.pauses; delete pl.offers;
    const keep = {}; const keepOrder = [];
    for (const id of pl.order) { const r = pl.rels[id]; if (r && r.mandatory) { keep[id] = { state: S.A, mandatory: true, origin: ORIGIN.MANDATORY, recAt: r.recAt, changedAt: now() }; if (r.approvalSeq) keep[id].approvalSeq = r.approvalSeq; keepOrder.push(id); } }
    const before = counts(pl);
    pl.rels = keep; pl.order = keepOrder; pl.status = "IN_PROGRESS"; pl.completedAt = null; pl.epoch++; pl.resetAt = now(); pl.batches = [];
    log(pl, "reset", { before });
  } else log(pl, "direction", {});
}

/* ---------- invariants (Section 23) ---------- */
function validate(pl) {
  const approved = idsIn(pl, S.A);
  const ord = pl.order;
  if (new Set(ord).size !== ord.length) throw new OpError("INVARIANT", "Duplicate position in the playlist order.");
  if (ord.length !== approved.length || ord.some(id => stateOf(pl, id) !== S.A)) throw new OpError("INVARIANT", "Playlist order doesn't match approved songs.");
  if (!pl.legacyOver && approved.length > pl.capacity) throw new OpError("INVARIANT", "More approved songs than the capacity allows.");
  for (const k in pl.rels) { const r = pl.rels[k]; if (![S.A, S.P, S.R].includes(r.state)) throw new OpError("INVARIANT", "Unknown song state."); if (r.mandatory && r.state !== S.A) throw new OpError("INVARIANT", "A must-include song isn't approved."); }
  if (pl.status !== "COMPLETED" && pl.status !== "IN_PROGRESS") throw new OpError("INVARIANT", "Unknown playlist status.");
  return true;
}

/* ---------- shape check for data from outside this session (a backup file, a damaged saved record) ----------
   Repairs what can be repaired without guessing (empty history, missing direction) and refuses the rest
   with a plain reason. Then the usual invariants. */
const isObj = x => !!x && typeof x === "object" && !Array.isArray(x);
const strs = x => (Array.isArray(x) ? x.filter(v => typeof v === "string" && v) : []);
function checkShape(pl) {
  const bad = m => { throw new OpError("SHAPE", m); };
  if (!isObj(pl)) bad("a playlist entry is empty");
  if (typeof pl.id !== "string" || !pl.id) bad("a playlist has no ID");
  if (typeof pl.name !== "string" || !pl.name.trim()) bad(`playlist ${pl.id} has no name`);
  const nm = `“${pl.name.slice(0, 40)}”`;
  if (!isObj(pl.rels)) bad(`${nm} is missing its songs`);
  for (const k in pl.rels) if (!isObj(pl.rels[k])) bad(`${nm} has a damaged song entry`);
  if (!Array.isArray(pl.order) || pl.order.some(x => typeof x !== "string")) bad(`${nm} has a damaged song order`);
  if ("addedRound" in pl && !Number.isFinite(pl.addedRound)) delete pl.addedRound;
  if ("cleared" in pl && !(isObj(pl.cleared) && Array.isArray(pl.cleared.rels) && pl.cleared.rels.every(x => Array.isArray(x) && typeof x[0] === "string" && isObj(x[1])))) delete pl.cleared; /* optional; a damaged one is dropped */
  if (!Number.isFinite(pl.capacity) || pl.capacity < 1) bad(`${nm} has no capacity`);
  if (!Array.isArray(pl.history)) pl.history = []; else pl.history = pl.history.filter(isObj);
  if (!Array.isArray(pl.batches)) pl.batches = []; else pl.batches = pl.batches.filter(isObj);
  if (!isObj(pl.engine) || (pl.engine.mode !== "ai" && pl.engine.mode !== "classic")) pl.engine = { mode: "classic" };
  if (!Number.isFinite(pl.epoch)) pl.epoch = 1;
  if (pl.artwork != null && !(typeof pl.artwork === "string" && /^(data:image\/(png|jpe?g|webp|gif);|https:\/\/)/.test(pl.artwork))) pl.artwork = null;
  const d = isObj(pl.direction) ? pl.direction : (pl.direction = {});
  if (typeof d.text !== "string") d.text = ""; d.refs = strs(d.refs);
  d.artists = Array.isArray(d.artists) ? d.artists.filter(a => isObj(a) && typeof a.name === "string") : [];
  d.exclude = isObj(d.exclude) ? d.exclude : {}; d.exclude.songs = strs(d.exclude.songs);
  d.exclude.artists = Array.isArray(d.exclude.artists) ? d.exclude.artists.filter(e => (typeof e === "string" && e.trim()) || (isObj(e) && typeof e.name === "string")) : [];
  if (!isObj(d.form)) d.form = {};
  for (const k of ["genres", "moods", "keywords", "notStyles", "langs", "notLangs"]) if (d.form[k] != null && !Array.isArray(d.form[k])) delete d.form[k];
  if (!Number.isFinite(pl.createdAt)) pl.createdAt = Date.now(); if (!Number.isFinite(pl.updatedAt)) pl.updatedAt = pl.createdAt;
  validate(pl); return pl;
}
/* a saved song must at least have an ID and a title */
// Older copies joined unrelated audio, popularity and links by ISRC alone.
// Preserve local preview measurements. Other legacy rows refresh on next use.
function clearLegacyAudio(t) {
  if (t?.f?.sp && !t.f.rbV) {
    if (t.f.est) { delete t.f.sp; delete t.f.pop; }
    else delete t.f;
  }
}
function checkTrack(t) { if (!isObj(t) || typeof t.id !== "string" || !t.id || typeof t.t !== "string") return null; if (typeof t.a !== "string") t.a = String(t.a == null ? "" : t.a); if (!Array.isArray(t.aid)) t.aid = []; clearLegacyAudio(t); return t; }

/* ---------- evidence for engines (Section 16.3) ---------- */
/* songs removed to lower the capacity. Saves from before they were marked (a "capacity" entry with no "removed" count): setCapacity
   logged its "reject" just before a lowering "capacity", within the same moment, and the song hasn't been restored or rejected again since */
function cutIds(pl) {
  const out = new Set(), H = pl.history || [], last = new Map();
  H.forEach((h, i) => { if (h.type === "reject" || h.type === "restore") for (const id of h.ids || []) last.set(id, i); });
  for (let i = 0; i + 1 < H.length; i++) { const a = H[i], b = H[i + 1];
    if (a.type !== "reject" || b.type !== "capacity" || b.removed != null || !(b.to < b.from) || Math.abs((b.at || 0) - (a.at || 0)) > 1000) continue;
    for (const id of a.ids || []) { const r = pl.rels[id]; if (r && r.state === S.R && r.from === S.A && last.get(id) === i) out.add(id); } }
  for (const k in pl.rels) if (pl.rels[k].cut && pl.rels[k].state === S.R) out.add(k);
  return out;
}
function evidence(pl, getTrack) {
  const e = { manual: [], delegated: [], rejected: [], pending: [], mandatory: [] }; const cut = cutIds(pl);
  for (const id of pl.order) { const r = pl.rels[id], t = getTrack(id); if (!t) continue; (MANUAL_ORIGINS.has(r.origin) ? e.manual : e.delegated).push(t); if (r.mandatory) e.mandatory.push(t); }
  const tie = new Map(Object.keys(pl.rels).map((id, i) => [id, i]));
  e.manual.sort((a, b) => {
    const x = pl.rels[a.id], y = pl.rels[b.id];
    return (x.approvalSeq || 0) - (y.approvalSeq || 0) || (x.changedAt || 0) - (y.changedAt || 0) || tie.get(a.id) - tie.get(b.id);
  });
  for (const k in pl.rels) { const r = pl.rels[k], t = getTrack(k); if (!t) continue; if (r.state === S.R) e.rejected.push({ t, reason: r.reason || null, text: r.text || null, from: r.from || null, cut: cut.has(k) }); else if (r.state === S.P) e.pending.push(t); }
  return e;
}

const API = { sleep, expOf, nameKey: s => norm(s).replace(/\s+/g, ""), checkShape, checkTrack, clearLegacyAudio, CONFIG, capacityOptions, S, ORIGIN, MANUAL_ORIGINS, REASONS, OpError, uid, fold, norm, firstArtist, versionTags, baseTitle, explicitClass, recordingClash, sameRecording, isrcYear,
  createPlaylist, counts, stateOf, idsIn, findDuplicate, addMandatory, addManual, approve, reject, setRejectReason, undoReject, restore, confirmKeep, SKIP_ROUNDS, cooling, recentExposure, skip, clearUndecided, restoreUndecided, roundDone, relToken, remove, unremove, appendCandidates, fillCommit, setCapacity, setStatus, reorder, setOrder, editDirection, validate, cutIds, evidence, log };
G.Core = API;
if (typeof module !== "undefined") module.exports = API;
})(typeof window !== "undefined" ? window : globalThis);
