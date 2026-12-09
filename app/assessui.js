/* MIXER — the blind assessment's screens (#/assess). The protocol and the analysis live in assess.js; this file only shows them.
   Rounds are kept apart from playlists: "assess:<id>" records, listed in "assess:index", never read by any recommender. A round is shown
   by the rules of the protocol it was built under: v1 rounds (the pilot's) keep v1's screens; rounds built now are v2. */
"use strict";
const AS = { draft: null, rounds: new Map(), loaded: false, cur: null, audio: null, building: false, stop: false, cp: null, view: null, pl: null, played: {} };
const FIT_CHOICES = [["yes", "Fits well"], ["prob", "Probably fits"], ["unsure", "Unsure"], ["probnot", "Probably doesn't"], ["no", "Doesn't fit"]];
/* v1's answers, as the pilot asked them */
const FAM_CHOICES = [["song", "I knew the song"], ["artist", "I knew the artist, not the song"], ["new", "New to me"]];
const LIKE_CHOICES = [[1, "I like it"], [0, "Neutral"], [-1, "I don't like it"]];
/* v2's: whether you knew it before today; whether you recognised it while listening (titles hidden only); enjoyment, optional, with
   "Skip" (no answer) apart from "Neither" (an answer) */
const FAM2 = [["song", "I knew this song"], ["artist", "I knew the artist, not this song"], ["new", "Both new to me"]];
const REC2 = [["yes", "Yes, I recognised it"], ["no", "No"]];
const LIKE2 = [[null, "Skip"], [1, "I enjoy it"], [0, "Neither"], [-1, "I don't enjoy it"]];
/* titles hidden: an answer of its own in place of a fit answer; the title then shows and the fit answer is asked with it showing */
const CANT = ["cant", "Can't judge without knowing what it is"];
const COND = { "identity-visible": ["Titles shown from the start", "You see each song's title, artist and cover from the start, as when you curate. Which method found it stays hidden."],
  "identity-hidden": ["Titles hidden until your first answer", "You hear the sample only. Once you've said whether it fits (or that you can't judge it without knowing what it is) and whether you recognised it, the title shows; an answer after that is kept apart. There's no way to see the title earlier."] };
const asKey = id => "assess:" + id;
const isV2 = round => Assess.versionOf(round) >= 2;

async function asLoad() {
  if (AS.loaded) return; const ix = await DB.get("kv", "assess:index").catch(() => ({ found: true, failed: true }));
  if (ix.failed) throw new Core.OpError("READ", "Couldn't read the saved rounds. Reload the page.");
  const ids = ix.found && Array.isArray(ix.value) ? ix.value : []; AS.bad = [];
  for (const id of ids) { const r = await DB.get("kv", asKey(id)).catch(() => ({ found: true, failed: true })); if (r.failed) throw new Core.OpError("READ", "Couldn't read a saved round. Reload the page.");
    if (r.found && Assess.isRound(r.value)) AS.rounds.set(id, r.value); else if (r.found) AS.bad.push(id); }
  const d = await DB.get("kv", "assess:draft").catch(() => ({ found: false })); AS.draft = d.found && d.value ? d.value : null;
  const c = await DB.get("kv", "assess:build").catch(() => ({ found: false })); AS.cp = c.found && c.value && c.value.state ? c.value : null; AS.loaded = true;
}
const asSaveDraft = () => DB.tx([{ store: "kv", key: "assess:draft", value: AS.draft }]).catch(() => {});
/* a round and the index of rounds, saved together. v2 rounds being rated are saved (and kept here) with their sources sealed */
/* another tab may have saved rounds this one doesn't know: the index is read again and merged, never rewritten from memory alone */
const asSave = async round => { const ix = await DB.get("kv", "assess:index").catch(() => ({ found: true, failed: true }));
  if (ix.failed) throw new Core.OpError("READ", "Couldn't read the list of rounds, so nothing was saved. Try again.");
  const v = Assess.stored(round), ids = [...new Set([...(ix.found && Array.isArray(ix.value) ? ix.value : []), ...AS.rounds.keys(), round.id])];
  await DB.tx([{ store: "kv", key: asKey(round.id), value: v }, { store: "kv", key: "assess:index", value: ids }]); AS.rounds.set(round.id, v);
  announce({ t: "assess", id: round.id }); return v; };
const asDelete = async id => { const ix = await DB.get("kv", "assess:index").catch(() => ({ found: true, failed: true })); if (ix.failed) throw new Core.OpError("READ", "Couldn't read the list of rounds. Try again.");
  const ids = (ix.found && Array.isArray(ix.value) ? ix.value : []).filter(x => x !== id);
  await DB.tx([{ store: "kv", key: asKey(id), del: true }, { store: "kv", key: "assess:index", value: ids }]); AS.rounds.delete(id); announce({ t: "assess", id }); };
const newSet = () => ({ name: "", intent: "", seeds: [] });
const P0 = () => Assess.PROTOCOL;

function vAssess(v, r) {
  setTop("Blind assessment", h("span", { text: "Research · stays in this browser" }), r.id ? "#/assess" : "#/settings");
  const m = h("main", { class: "wrap" }); v.append(m);
  if (!AS.loaded) { m.append(h("p", { class: "lede", text: "Loading…" })); asLoad().then(() => { if (S.route.v === "assess") render(); }, e => { m.replaceChildren(h("p", { class: "lede", text: e.message || "Couldn't read the saved rounds." })); }); return; }
  if (r.id) { const round = AS.rounds.get(r.id); if (!round) { m.append(h("p", { class: "lede", text: "That round isn't in this browser." })); return; }
    if (round.status === "done") return isV2(round) ? asResults2(m, round) : asResults(m, round);
    return isV2(round) ? asRate2(m, round) : asRate(m, round); }
  m.append(h("div", { class: "card" }, h("h2", { class: "sec", text: "What this is" }),
    h("p", { class: "lede", text: "Ways of finding songs that belong with a set of starting songs are compared without you knowing which found which: the song table Classic uses today, the same table with a song embedding learned from the same listening data, and the embedding alone. You rate each song against the set's intent, which you write down first." }),
    h("p", { class: "small", text: `Each set gets ${P0().perMethod} songs from each method (a song several find is shown once), ${P0().controls} random songs and up to ${P0().probes} songs chosen for their sound. When you build a round you choose, for the whole round, whether titles show from the start or stay hidden until your first answer. Which method found a song shows only when the whole round is complete. Ratings change nothing in your playlists or in what Classic recommends. A round is built once and then frozen.` })));
  const list = [...AS.rounds.values()].sort((a, b) => b.createdAt - a.createdAt);
  if (list.length) { const c = h("div", { class: "card" }, h("h2", { class: "sec", text: "Rounds" }));
    for (const round of list) { const p = Assess.progress(round), st = isV2(round) && round.status !== "done" ? Assess.sitting(round) : null;
      const what = `${round.kind === "confirmatory" ? "Confirmatory" : "Pilot"} round, ${new Date(round.createdAt).toLocaleDateString()}${isV2(round) ? " · " + COND[round.cond][0].toLowerCase() : ""}`;
      c.append(h("div", { class: "asrow" }, h("div", {}, h("div", { class: "t", text: what }),
        h("div", { class: "m", text: round.status === "done" ? `Complete: ${plural(p.n, "song")} rated in ${plural(round.sets.length, "set")}` : `${p.done} of ${p.n} rated · ${plural(round.sets.length, "set")}${st && st.n > 1 ? ` · sitting ${st.k + 1} of ${st.n}` : ""}` })),
        h("div", { class: "inl" }, btn(round.status === "done" ? "Results" : "Continue", "sm", () => go("#/assess/" + round.id)), round.status === "done" ? ibtn("dl", "Export this round", () => asExport(round)) : null,
          ibtn("trash", "Delete this round", async () => { if (await confirmSheet({ title: "Delete this round?", text: round.status === "done" ? "Its ratings and results are removed from this browser. Export it first to keep a copy." : "Its ratings so far are removed from this browser.", ok: "Delete" })) { try { await asDelete(round.id); toast("Round deleted."); } catch (e) { toast(e.message); } render(); } })))); }
    m.append(c); }
  if (AS.bad && AS.bad.length) m.append(h("p", { class: "small", text: `${plural(AS.bad.length, "saved round")} couldn't be read and ${AS.bad.length === 1 ? "is" : "are"} not shown.` }));
  m.append(asDraftCard());
}

/* ---------- a new round (v2): its blinding condition, its sets, each with an intent written first and 3–5 starting songs ---------- */
const asSheet = d => d.sets.map(s => ({ name: s.name.trim() || "Untitled", intent: s.intent.trim(), seeds: s.seeds }));
function asDraftCard() {
  const c = h("div", { class: "card" }), d = AS.draft;
  if (!d) { c.append(h("h2", { class: "sec", text: "New round" }), h("p", { class: "small", text: `A round needs ${P0().minSets} to ${P0().maxSets} sets, rated over one or more sittings. For each, write in one line what the playlist is for, then pick ${P0().seedsMin} to ${P0().seedsMax} starting songs. Sets that mix scenes or languages for one purpose are as useful as sets from one scene. For a confirmatory round, use new sets rather than ones from playlists this research has already studied.` }),
    btn("Start a new round", "", () => { AS.draft = { curator: (S.meta && S.meta.assessCurator) || "", kind: "pilot", cond: null, sound: false, sittingSets: P0().sittingSets, sets: [newSet()] }; asSaveDraft(); render(); }, { ic: "plus" }));
    if (AS.cp) c.append(asResumeCard(null)); return c; }
  const sync = () => asSaveDraft(), busy = AS.building;
  c.append(h("h2", { class: "sec", text: "New round" }));
  const cur = h("input", { type: "text", value: d.curator || "", placeholder: "Your name or initials", "aria-label": "Who is rating", disabled: busy, oninput: e => { d.curator = e.target.value; sync(); } });
  c.append(h("div", { class: "field" }, h("label", { text: "Who is rating (kept with the results, so they stay yours rather than everyone's)" }), cur));
  /* confirmatory rounds are switched off until protocol v2 is registered (its analysis frozen and recorded first); the code path stays */
  const reg = asRegistered(); if (!reg && d.kind === "confirmatory") { d.kind = "pilot"; sync(); }
  c.append(h("div", { class: "chips wrapc", role: "group", "aria-label": "Kind of round" }, ...[["pilot", "Pilot (first look, sizes the next round)"], ["confirmatory", "Confirmatory (new sets, decides)"]].map(([k, l]) =>
    h("button", { class: "chip", type: "button", "aria-pressed": String(d.kind === k), text: l, disabled: busy || (k === "confirmatory" && !reg), onclick: () => { d.kind = k; sync(); render(); } }))));
  if (!reg) c.append(h("p", { class: "small", text: "Confirmatory rounds are off until protocol v2 is registered: its analysis has to be fixed and recorded before a round can decide anything. Rounds built now are pilots." }));
  /* a stopped build for these sets fixes the settings it was started with until it's resumed or dropped */
  const cpHere = !!(AS.cp && Assess.canResume(AS.cp.state, asSheet(d))), fixed = busy || cpHere;
  /* the blinding condition: chosen for the whole round, never per song */
  c.append(h("div", { class: "field" }, h("label", { text: "What you see while rating (fixed for the whole round)" }), h("div", { class: "chips wrapc", role: "group", "aria-label": "What you see while rating" },
    ...Object.entries(COND).map(([k, [l]]) => h("button", { class: "chip", type: "button", "aria-pressed": String(d.cond === k), text: l, disabled: fixed, onclick: () => { d.cond = k; sync(); render(); } })))));
  if (d.cond) c.append(h("p", { class: "small", text: COND[d.cond][1] }));
  if (cpHere && !busy) c.append(h("p", { class: "small", text: "These settings and the sets already built are fixed by the stopped build below until you resume it, rate its sets or drop it." }));
  const sit = h("input", { type: "number", min: 1, max: P0().maxSets, value: d.sittingSets || P0().sittingSets, "aria-label": "Sets per sitting", style: "width:5em", disabled: busy, onchange: e => { d.sittingSets = Math.max(1, Math.min(P0().maxSets, Math.round(+e.target.value || P0().sittingSets))); sync(); } });
  c.append(h("label", { class: "small inl" }, h("span", { text: "Sets per sitting" }), sit, h("span", { style: "flex:1 1 0;min-width:0", text: "Your answers are saved as you go; which method found each song shows only when every sitting is done." })));
  c.append(h("label", { class: "small inl" }, h("input", { type: "checkbox", checked: !!d.sound, disabled: fixed, onchange: e => { d.sound = e.target.checked; sync(); } }), h("span", { style: "flex:1 1 0;min-width:0", text: "Also work out sound data from the samples in this browser (slower; used only to choose the sound songs, which otherwise come from stored sound data, or are left out)" })));
  d.sets.forEach((s, i) => c.append(asSetEditor(d, s, i, busy || (cpHere && i < AS.cp.done))));
  if (d.sets.length < P0().maxSets && !busy) c.append(btn("Add a set", "ghost", () => { d.sets.push(newSet()); sync(); render(); }, { ic: "plus" }));
  const ready = d.sets.filter(s => s.intent.trim() && s.seeds.filter(x => x.inTable !== false).length >= P0().seedsMin);
  const why = d.sets.length < P0().minSets ? `Add ${plural(P0().minSets - d.sets.length, "more set")} (at least ${P0().minSets}).` : ready.length < d.sets.length ? `${plural(d.sets.length - ready.length, "set")} still need${d.sets.length - ready.length === 1 ? "s" : ""} an intent and ${P0().seedsMin} starting songs from the song table.` : !d.cond ? "Choose what you see while rating." : "";
  c.append(h("p", { class: "small", id: "asprog", "aria-live": "polite", text: busy ? AS.say || "Building…" : why || `Ready: ${plural(d.sets.length, "set")}. Building loads about 16 MB of song data and asks Deezer about ${d.sets.length * 120} times: about 15–25 seconds a set with this page open (a test build of 6 sets took 1½–2 minutes). Keep it open and in front: with the screen off or another app in front, a phone can pause it. The screen is kept on where the browser allows it. If the build stops, the sets already finished are kept and it can be resumed.` }));
  if (AS.cp && !busy) c.append(asResumeCard(d));
  c.append(h("div", { class: "inl" }, busy ? btn(AS.stop ? "Stopping after this set…" : "Stop after this set", "ghost", () => { AS.stop = true; render(); }, { disabled: AS.stop }) : btn("Build the round", "", () => asBuild(false), { disabled: !!why }),
    busy ? null : btn("Discard this draft", "ghost", async () => { if (await confirmSheet({ title: "Discard the draft?", text: "Its sets and starting songs are removed. Rounds already built stay.", ok: "Discard" })) { AS.draft = null; await DB.tx([{ store: "kv", key: "assess:draft", del: true }]).catch(() => {}); render(); } })));
  return c;
}
const asRegistered = () => Assess.PROTOCOL_V2.registered === true;
/* a build that stopped: resumed (the sets already finished stay as they were; the sets not built yet may have been edited since), made
   into a round of the sets finished so far, or dropped. It shows the settings it was started with */
function asResumeCard(d) {
  const cp = AS.cp, st = (cp.state && cp.state.round) || {}, same = !!(d && Assess.canResume(cp.state, asSheet(d)));
  const how = `${st.cond && COND[st.cond] ? COND[st.cond][0].toLowerCase() : "condition not recorded"}, sound data ${st.sound ? "worked out in this browser" : "from stored data only"}`;
  return h("div", { class: "card cardmore" }, h("p", { class: "small", text: `A build stopped after ${cp.done} of ${plural(cp.of, "set")} (${new Date(cp.at).toLocaleString()}; ${how}). The finished sets are kept.${d && !same ? " A set it had already built has changed in this draft since, so it can't be resumed with it." : ""}` }),
    h("div", { class: "inl" }, same ? btn("Resume the build", "", () => asBuild(true)) : null, cp.done ? btn(`Rate the ${plural(cp.done, "set")} built`, "ghost", () => asRateBuilt()) : null,
      btn("Drop it", "ghost", async () => { if (await confirmSheet({ title: "Drop the stopped build?", text: "Its finished sets are removed; the draft stays.", ok: "Drop" })) { AS.cp = null; await DB.tx([{ store: "kv", key: "assess:build", del: true }]).catch(() => {}); render(); } })));
}
/* the stopped build's finished sets become a round to rate now; the sets not built stay in the draft, to build later as another round */
async function asRateBuilt() {
  const cp = AS.cp; if (!cp) return;
  if (!(await confirmSheet({ title: `Rate the ${plural(cp.done, "set")} built?`, text: `They become a round of their own, rated like any other (the build stopped after ${cp.done} of ${cp.of}). The sets not built stay in the draft, to build later as another round.`, ok: "Make the round", cls: "" }))) return;
  let round; try { round = Assess.closeBuild(cp.state); } catch (e) { return toast(e.message); }
  round.reusedSeeds = asReused(round.sets.map(s => ({ seeds: s.seeds.concat(s.missing || []) })), round.id); round.buildMs = round.build.ms; round.app = asApp();
  try { await asSave(round); } catch (e) { return toast(e.message || "Couldn't save the round."); }
  const d = AS.draft; if (d && Assess.canResume(cp.state, asSheet(d))) { d.sets.splice(0, cp.done); if (!d.sets.length) AS.draft = null; }
  AS.cp = null; await DB.tx([{ store: "kv", key: "assess:build", del: true }, AS.draft ? { store: "kv", key: "assess:draft", value: AS.draft } : { store: "kv", key: "assess:draft", del: true }]).catch(() => {});
  toast(`Round made: ${plural(round.order.length, "song")} to rate.`); go("#/assess/" + round.id);
}
/* locked: a set already built in a stopped build (editing it would make the build impossible to resume) */
function asSetEditor(d, s, i, locked) {
  const sync = () => asSaveDraft(); const box = h("div", { class: "card cardmore" });
  box.append(h("div", { class: "inl" }, h("h3", { class: "sec", text: `Set ${i + 1}` }), d.sets.length > 1 && !AS.building && !locked ? ibtn("trash", "Remove this set", () => { d.sets.splice(i, 1); sync(); render(); }) : null));
  if (locked && !AS.building) box.append(h("p", { class: "small", text: "Built in the stopped build; it can be edited once that build is resumed, rated or dropped." }));
  box.append(h("div", { class: "field" }, h("label", { text: "Name" }), h("input", { type: "text", value: s.name, placeholder: "A short name", disabled: !!locked, oninput: e => { s.name = e.target.value; sync(); } })));
  box.append(h("div", { class: "field" }, h("label", { text: "Intent: what the playlist is for, in one line, before you see any results" }), h("textarea", { rows: 2, value: s.intent, disabled: !!locked, oninput: e => { s.intent = e.target.value; sync(); } }, s.intent)));
  const seeds = h("div", {}); const drawSeeds = () => { seeds.replaceChildren(...s.seeds.map((t, k) => h("div", { class: "asrow" }, h("div", {}, h("div", { class: "t", text: t.t }), h("div", { class: "m", text: artistsOf(t.a) + " · " + (t.inTable === undefined ? "checking the song table…" : t.inTable === null ? "couldn't check the song table; it's checked again when the round is built" : t.inTable ? "in the song table" : "not in the song table: pick another") })),
    locked ? null : ibtn("x", "Remove " + t.t, () => { s.seeds.splice(k, 1); sync(); drawSeeds(); render(); })))); };
  drawSeeds(); box.append(h("p", { class: "small", text: `Starting songs (${s.seeds.length} of ${P0().seedsMin}–${P0().seedsMax})` }), seeds);
  if (s.seeds.length < P0().seedsMax && !locked) { const res = h("div", {}); const inp = h("input", { type: "search", placeholder: "Search a song", "aria-label": `Search a starting song for set ${i + 1}` });
    const go2 = async () => { const q = inp.value.trim(); if (!q) return; res.replaceChildren(h("p", { class: "small", text: "Searching…" })); let tr = [];
      try { tr = (await Catalog.searchAll(q, 8)).tracks; } catch { res.replaceChildren(h("p", { class: "small", text: "Couldn't reach the catalogs. Try again." })); return; }
      res.replaceChildren(...tr.slice(0, 8).map(t => h("div", { class: "asrow" }, h("div", {}, h("div", { class: "t", text: t.t }), h("div", { class: "m", text: artistsOf(t.a) })), btn("Add", "ghost sm", async () => {
        if (s.seeds.some(x => x.dz && x.dz === t.dz)) return; const x = { t: t.t, a: t.a, dz: t.dz || null, isrc: t.isrc || null, inTable: undefined }; s.seeds.push(x); sync(); res.replaceChildren(); inp.value = ""; render();
        const e = await Catalog.SongTable.of(t.t, t.a).catch(() => undefined); x.inTable = e === undefined ? null : !!(e && e.id != null); x.id = e && e.id != null ? e.id : null; sync(); if (S.route.v === "assess") render(); }, { ic: "plus" })))); };
    box.append(h("form", { class: "field", role: "search", onsubmit: e => { e.preventDefault(); go2(); } }, h("div", { class: "inl" }, inp, btn("Search", "", null, { type: "submit", ic: "search" }))), res); }
  return box;
}
/* sound data for the sound songs, worked out on copies: nothing from a round goes into the app's own song store. analyse: also estimate
   it from the samples in this browser; without it the copies carry no sample, so only stored sound data (the sound-data catalog) is used */
const asFeatures = async (ts, o = {}) => {
  const cp = new Map(ts.map((t, i) => [t, { t: t.t, a: t.a, dz: t.dz || null, isrc: t.isrc || null, dur: t.dur || null, prev: o.analyse ? t.prev || null : null, prevAt: o.analyse && t.prev ? t.prevAt || Date.now() : null, id: t.dz ? "dz:" + t.dz : "as:" + i }]));
  await Engines.featuresFor([...cp.values()], async () => {}).catch(() => null); return t => { const c = cp.get(t); return c && c.f && !c.f.none ? c.f : null; }; };
const asApp = () => [...document.querySelectorAll("script[src^='app/']")].map(s => s.getAttribute("src").replace(/^app\//, "")).join(" ");
/* while a round builds: the screen is kept on where the browser allows it (asked again when the page comes back into view), and the page's
   visibility changes are recorded with the round, with the time it spent hidden */
function asWatch(ev) {
  let lock = null, on = true, hid = 0, hidAt = document.hidden ? performance.now() : null, told = false; const at = () => Date.now();
  const wake = async () => { if (!on || lock) return; if (!("wakeLock" in navigator)) { if (!told) ev.push({ ev: "wake-unsupported", at: at() }); told = true; return; }
    try { const l = await navigator.wakeLock.request("screen"); if (!on) { l.release().catch(() => {}); return; } lock = l; ev.push({ ev: "wake", at: at() }); l.addEventListener("release", () => { lock = null; if (on) ev.push({ ev: "wake-released", at: at() }); }); }
    catch (e) { ev.push({ ev: "wake-failed", at: at(), why: String((e && e.name) || e).slice(0, 40) }); } };
  const vis = () => { const t = performance.now(); if (document.hidden) { if (hidAt == null) hidAt = t; ev.push({ ev: "hidden", at: at() }); } else { if (hidAt != null) { hid += t - hidAt; hidAt = null; } ev.push({ ev: "visible", at: at() }); wake(); } };
  /* a phone may also freeze the page outright (no code runs until it's resumed): recorded where the browser says so */
  const frz = e => ev.push({ ev: e.type, at: at() });
  document.addEventListener("visibilitychange", vis); document.addEventListener("freeze", frz); document.addEventListener("resume", frz); if (document.hidden) ev.push({ ev: "hidden", at: at() }); wake();
  return { hiddenMs: () => hid + (hidAt != null ? performance.now() - hidAt : 0), end: () => { on = false; document.removeEventListener("visibilitychange", vis); document.removeEventListener("freeze", frz); document.removeEventListener("resume", frz); if (lock) lock.release().catch(() => {}); lock = null; } };
}
/* a starting song that was a song to rate in an earlier round carries that round's methods into this one: said, and recorded (a song
   whose title is still sealed in a round being rated is read in memory only) */
function asReused(sets, except) {
  const earlier = new Set(); for (const rd of AS.rounds.values()) { if (rd.id === except) continue; for (const k of Object.keys(rd.items)) { const it = Assess.identity(rd, k); if (it && it.dz) earlier.add(it.dz); } }
  return sets.flatMap(s => s.seeds.filter(x => x.dz && earlier.has(x.dz)).map(x => x.t)); }
async function asBuild(resume) {
  const d = AS.draft; if (!d || AS.building) return; const sets = asSheet(d), cp = resume ? AS.cp : null;
  const reused = asReused(sets);
  /* a build keeps the settings it was started with: if the draft now says otherwise, ask before resuming with the stopped build's */
  if (resume) { const st = cp.state.round; if (d.cond !== st.cond || !!d.sound !== !!st.sound) {
    const ok = await confirmSheet({ title: "Resume with the stopped build's settings?", text: `It was started with ${COND[st.cond][0].toLowerCase()} and sound data ${st.sound ? "worked out in this browser" : "from stored data only"}; this draft now says ${d.cond ? COND[d.cond][0].toLowerCase() : "nothing"} and ${d.sound ? "worked out in this browser" : "stored data only"}. A build keeps one setting throughout, so resuming uses the stopped build's. To use the draft's instead, drop the stopped build and start again.`, ok: "Resume with its settings", cls: "" });
    if (!ok) return; d.cond = st.cond; d.sound = !!st.sound; await asSaveDraft(); } }
  if (!resume) { const ok = await confirmSheet({ title: "Build the round?", text: `${plural(d.sets.length, "set")}, ${COND[d.cond][0].toLowerCase()}. Once built, its songs, their order and what you see while rating are fixed.${reused.length ? ` ${plural(reused.length, "starting song")} (${reused.slice(0, 3).join(", ")}) ${reused.length === 1 ? "was a song" : "were songs"} to rate in an earlier round; that's recorded with this one.` : ""}`, ok: "Build" }); if (!ok) return; }
  AS.building = true; AS.stop = false; AS.say = resume ? `Resuming after ${cp.done} of ${plural(cp.of, "set")}…` : "Starting…"; render();
  const say = msg => { AS.say = msg; const el = $("#asprog"); if (el) el.textContent = msg; };
  const ev = [], watch = asWatch(ev);
  try {
    const round = await Assess.buildRound(sets, { onProgress: say, kind: asRegistered() ? d.kind : "pilot", curator: d.curator || "", cond: d.cond, sound: !!d.sound, sittingSets: d.sittingSets || P0().sittingSets, tableVersion: Catalog.SONG_V || null,
      app: asApp(), events: ev, hiddenMs: watch.hiddenMs, stop: () => AS.stop, resume: cp ? cp.state : null, features: asFeatures, featSim: Engines.featSim,
      checkpoint: async st => { const v = { sheet: Assess.sheetKey(sets), state: st, done: st.done, of: st.of, at: Date.now() }; AS.cp = v; await DB.tx([{ store: "kv", key: "assess:build", value: v }]).catch(() => {}); } });
    round.reusedSeeds = reused; round.buildMs = round.build.ms; round.app = asApp();
    await asSave(round); S.meta.assessCurator = d.curator || ""; saveMeta().catch(() => {});
    AS.draft = null; AS.cp = null; await DB.tx([{ store: "kv", key: "assess:draft", del: true }, { store: "kv", key: "assess:build", del: true }]).catch(() => {});
    watch.end(); AS.building = false; toast(`Round built: ${plural(round.order.length, "song")} to rate.`); go("#/assess/" + round.id);
  } catch (e) { watch.end(); AS.building = false; AS.stop = false; render();
    const kept = AS.cp && Assess.canResume(AS.cp.state, sets) ? ` The ${plural(AS.cp.done, "set")} finished so far ${AS.cp.done === 1 ? "is" : "are"} kept; you can resume, or rate them now.` : " Nothing was saved.";
    toast(e instanceof Core.OpError ? e.message + (e.code === "STOPPED" ? "" : kept) : "Couldn't build the round: " + ((e && e.message) || "something went wrong") + "." + kept, 9000); }
}

/* ---------- rating: one song at a time, its source hidden ---------- */
function asAudio() { if (!AS.audio) { const a = AS.audio = new Audio(); a.preload = "none"; a.loop = true;
    /* seconds of sample played, per song of the round (the starting songs' samples aren't counted) */
    a.addEventListener("playing", () => { AS.pl = { k: a.dataset.item || null, s: performance.now() }; });
    const stop = () => { if (AS.pl && AS.pl.s != null) { if (AS.pl.k) AS.played[AS.pl.k] = (AS.played[AS.pl.k] || 0) + (performance.now() - AS.pl.s) / 1000; AS.pl.s = null; } };
    for (const e of ["pause", "waiting", "emptied", "ended"]) a.addEventListener(e, stop); } return AS.audio; }
function asStopAudio() { if (AS.audio) { try { AS.audio.pause(); } catch {} } }
/* v1: as the pilot was rated (titles hidden until the fit answer unless shown on purpose, which is recorded) */
function asRate(m, round) {
  if (typeof stopPlayer === "function" && P.k) stopPlayer(); /* the app's player would show the title */
  try { if ("mediaSession" in navigator) { navigator.mediaSession.metadata = null; for (const a of ["play", "pause", "previoustrack", "nexttrack"]) navigator.mediaSession.setActionHandler(a, null); } } catch {}
  const p = Assess.progress(round); let i = AS.cur && AS.cur.round === round.id ? AS.cur.i : round.order.findIndex(k => !Assess.rated(round, k)); if (i < 0) i = round.order.length - 1; AS.cur = { round: round.id, i };
  const key = round.order[i], it = round.items[key], set = round.sets[it.set], R = round.ratings[key] || {}, hide = round.hideNames !== false && R.fit == null && !R.shown;
  const save = async patch => { try { Assess.rate(round, key, patch); await asSave(round); } catch (e) { toast(e.message || "Couldn't save that rating."); } render(); };
  m.append(h("p", { class: "small", text: `Song ${i + 1} of ${p.n} · ${p.done} rated` }));
  const sd = h("details", { class: "more" }, h("summary", { text: `Starting songs of “${set.name}”` }), ...set.seeds.map(x => h("div", { class: "asrow" }, h("div", {}, h("div", { class: "t", text: x.t }), h("div", { class: "m", text: artistsOf(x.a) })), x.dz ? asPlayBtn({ dz: x.dz, t: x.t, a: x.a }, "Play " + x.t) : null)));
  m.append(h("div", { class: "card" }, h("h2", { class: "sec", text: set.name }), h("p", { class: "lede", text: "Intent: " + set.intent }), sd));
  const card = h("div", { class: "card" }); m.append(card);
  card.append(h("div", { class: "inl" }, asPlayBtn(it, "Play this song's sample"), hide ? h("span", { class: "small", text: "Title and artist appear after you rate it" }) : h("div", {}, h("div", { class: "t", text: it.t }), h("div", { class: "m", text: artistsOf(it.a) }))));
  const full = it.link ? h("a", { class: "lnk", href: it.link, target: "_blank", rel: "noopener", text: "Open the full song on Deezer", onclick: () => save({ opened: true, shown: true, shownBefore: R.fit == null ? true : R.shownBefore || false }) }) : null;
  card.append(h("p", { class: "small" }, full, hide ? " (shows its title)" : null, hide ? h("span", {}, " · ", h("button", { class: "lnk", type: "button", text: "Show the title now", onclick: () => save({ shown: true, shownBefore: true }) })) : null));
  const group = (label, choices, curv, onpick) => h("div", { class: "field" }, h("label", { text: label }), h("div", { class: "chips wrapc", role: "group", "aria-label": label },
    ...choices.map(([k, l]) => h("button", { class: "chip", type: "button", "aria-pressed": String(curv === k), text: l, onclick: () => onpick(k) }))));
  const fitK = R.fit == null ? null : Object.keys(Assess.FIT).find(k => Assess.FIT[k] === R.fit);
  card.append(group(`Does it belong in “${set.name}”, given its intent? (Whether you like it comes next.)`, FIT_CHOICES, fitK, k => save({ fit: Assess.FIT[k] })));
  if (R.fit0 != null) card.append(h("p", { class: "small", text: R.changes && R.changes.length ? "Changed after the title showed: your first answer is the one counted, and the change is kept beside it." : "Your first answer is the one counted; changing it now is kept as a second opinion." }));
  if (R.fit != null) {
    card.append(group("Did you know it before?", FAM_CHOICES, R.fam || null, k => save({ fam: k })));
    card.append(group("Do you like it, apart from this playlist?", LIKE_CHOICES, R.like == null ? null : R.like, k => save({ like: k })));
    const note = h("input", { type: "text", value: R.note || "", placeholder: "Why, if you want to say (optional)", "aria-label": "Note", onchange: e => save({ note: e.target.value.slice(0, 500) }) });
    card.append(h("div", { class: "field" }, note));
    card.append(h("label", { class: "small inl" }, h("input", { type: "checkbox", checked: !!R.later, onchange: e => save({ later: e.target.checked }) }), h("span", { style: "flex:1 1 0;min-width:0", text: "Keep it for later: after the round you can add it to a playlist (adding it now could change this round)" })));
  }
  const nav = h("div", { class: "inl" }, btn("Back", "ghost", () => { asStopAudio(); AS.cur.i = Math.max(0, i - 1); render(); }, { disabled: i === 0 }),
    Assess.rated(round, key) ? (p.left ? btn("Next", "", () => { asStopAudio(); const nx = round.order.findIndex((k, j) => j > i && !Assess.rated(round, k)); AS.cur.i = nx >= 0 ? nx : round.order.findIndex(k => !Assess.rated(round, k)); render(); scrollTo(0, 0); }) :
      btn("Finish and see the results", "", async () => { asStopAudio(); Assess.finish(round); await asSave(round); render(); })) : h("span", { class: "small", text: "Answer the three questions to go on." }));
  m.append(nav);
}
function asPlayBtn(t, label) {
  const a = asAudio(); const b = ibtn(a.dataset.k === String(t.dz) && !a.paused ? "pause" : "play", label, async () => {
    if (a.dataset.k === String(t.dz) && !a.paused) { a.pause(); b.innerHTML = I("play"); return; }
    a.pause(); b.innerHTML = I("pause"); let u = null; try { u = t.dz ? (await Catalog.Deezer.track(t.dz) || {}).prev : null; } catch {}
    if (!u) { b.innerHTML = I("play"); toast("No sample for this one. Open the full song instead."); return; }
    a.dataset.k = String(t.dz); a.dataset.item = ""; a.src = u; a.play().catch(() => { b.innerHTML = I("play"); }); });
  return b;
}
/* v2: a song's sample address, read without putting its Deezer number into the page while its title is hidden (Deezer answers only by
   script, and a script tag would carry the number): the request is made from a worker instead */
let asWk = null;
function asPreview(dz, hidden) {
  if (!hidden) return Catalog.Deezer.track(dz).then(x => (x && x.prev) || null, () => null);
  return new Promise(res => {
    try { if (!asWk) asWk = new Worker(URL.createObjectURL(new Blob(["onmessage=function(e){var id=String(e.data).replace(/[^0-9]/g,'');self.cb=function(d){postMessage({id:id,prev:d&&d.preview||null});};" +
      "try{importScripts('https://api.deezer.com/track/'+id+'?output=jsonp&callback=cb');}catch(x){postMessage({id:id,prev:null});}};"], { type: "text/javascript" }))); }
    catch { return res(null); }
    const t = setTimeout(() => { asWk.removeEventListener("message", on); res(null); }, 15000);
    const on = e => { if (e.data && e.data.id === String(dz)) { clearTimeout(t); asWk.removeEventListener("message", on); res(typeof e.data.prev === "string" && /^https:\/\//.test(e.data.prev) ? e.data.prev : null); } };
    asWk.addEventListener("message", on); asWk.postMessage(String(dz)); });
}
/* a sample that couldn't be played (no address came back, or the audio wouldn't play) is recorded with the song, once per try */
function asPlayItem(round, key, label) {
  const a = asAudio(), mine = () => a.dataset.item === key && !a.paused; let told = false;
  const fail = why => { if (told) return; told = true; b.innerHTML = I("play"); try { Assess.measure(round, key, { noSample: why }); asSave(round).catch(() => {}); } catch {}
    toast(Assess.revealed(round, key) ? "No sample for this one. Open the full song instead." : "No sample for this one right now. Try again; if it still won't play, answer from what you've heard, or say you can't judge it."); };
  const b = ibtn(mine() ? "pause" : "play", label, async () => {
    if (mine()) { a.pause(); b.innerHTML = I("play"); return; }
    told = false; a.pause(); b.innerHTML = I("pause"); const dz = (Assess.identity(round, key) || {}).dz; const u = dz ? await asPreview(dz, !Assess.revealed(round, key)) : null;
    if (!u) return fail("address");
    a.dataset.k = "item:" + key; a.dataset.item = key; a.onerror = () => { if (a.dataset.item === key) fail("playback"); }; a.src = u; AS.plays = AS.plays || {}; AS.plays[key] = (AS.plays[key] || 0) + 1;
    a.play().catch(e => { if (e && e.name === "AbortError") b.innerHTML = I("play"); else fail("playback"); }); });
  return b;
}
/* what the page measured about the song on screen (time on screen while visible, seconds of sample played), added to its record when
   you move to another song or leave */
function asFlush(save) {
  const v = AS.view; if (!v) return; const round = AS.rounds.get(v.round); AS.view = null; if (!round || round.status === "done") return;
  if (AS.pl && AS.pl.s != null && AS.pl.k === v.key) { AS.played[v.key] = (AS.played[v.key] || 0) + (performance.now() - AS.pl.s) / 1000; AS.pl.s = performance.now(); }
  const dwell = v.vis ? performance.now() - v.t - v.hid - (v.hidAt != null ? performance.now() - v.hidAt : 0) : 0;
  const played = AS.played[v.key] || 0, plays = (AS.plays && AS.plays[v.key]) || 0; AS.played[v.key] = 0; if (AS.plays) AS.plays[v.key] = 0;
  try { Assess.measure(round, v.key, { dwell: Math.max(0, dwell), played, plays }); } catch {}
  if (save) asSave(round).catch(() => {});
}
document.addEventListener("visibilitychange", () => { const v = AS.view; if (!v) return; if (document.hidden) { if (v.hidAt == null) v.hidAt = performance.now(); } else if (v.hidAt != null) { v.hid += performance.now() - v.hidAt; v.hidAt = null; } });
/* v2: the round's condition decides what shows. Titles shown: title, artist and cover from the start, no reveal step. Titles hidden: no
   title, artist, cover or Deezer link until the first question (fits, or "can't judge without knowing what it is") and the recognition
   answer are in; then they show. The blind answer is the last one given before that; an answer after it is kept apart (and needed when
   the song couldn't be judged before). Songs come sitting by sitting; which method found a song shows only when every sitting is done
   (or the round is ended early) */
function asRate2(m, round) {
  if (typeof stopPlayer === "function" && P.k) stopPlayer(); /* the app's player would show a title */
  for (const id of ["pt", "pm", "npt", "npm"]) { const e = document.getElementById(id); if (e) e.textContent = ""; } for (const id of ["pcov", "npcov"]) { const e = document.getElementById(id); if (e) e.replaceChildren(); }
  try { if ("mediaSession" in navigator) { navigator.mediaSession.metadata = typeof MediaMetadata === "function" ? new MediaMetadata({ title: "Blind assessment", artist: "", album: "MIXER", artwork: [] }) : null; for (const a of ["play", "pause", "previoustrack", "nexttrack", "seekto"]) { try { navigator.mediaSession.setActionHandler(a, null); } catch {} } } } catch {}
  const p = Assess.progress(round), mineNow = AS.cur && AS.cur.round === round.id;
  let st = Assess.sitting(round);
  if (mineNow && AS.cur.brk != null && AS.cur.brk < st.k) return asBreak(m, round, st);
  /* the song on screen stays on screen when its answer completes its sitting: the sitting ends when you say so, not with the last click */
  const sk = mineNow && AS.cur.key && round.items[AS.cur.key] ? Assess.sittingOf(round, AS.cur.key) : -1;
  if (sk >= 0 && sk < st.k) { const keys = round.order.filter(k => Assess.sittingOf(round, k) === sk); st = Object.assign({}, st, { k: sk, keys, done: keys.length }); }
  let key = mineNow && st.keys.includes(AS.cur.key) ? AS.cur.key : st.keys.find(k => !Assess.rated(round, k)) || st.keys[st.keys.length - 1];
  AS.cur = { round: round.id, key }; const i = st.keys.indexOf(key), it = round.items[key], set = round.sets[it.set], hidden = Assess.condOf(round, it.set) === "identity-hidden";
  if (!AS.view || AS.view.key !== key || AS.view.round !== round.id) { asFlush(true); AS.view = { round: round.id, key, t: performance.now(), hid: 0, hidAt: document.hidden ? performance.now() : null, vis: true };
    if (!(round.ratings[key] && round.ratings[key].seenAt)) Assess.measure(round, key, { seen: Date.now() }); }
  const R = round.ratings[key] || {}, shown = Assess.revealed(round, key);
  const save = async patch => { try { Assess.rate(round, key, patch); await asSave(round); } catch (e) { toast(e.message || "Couldn't save that answer."); } render(); };
  m.append(h("p", { class: "small", text: `${st.n > 1 ? `Sitting ${st.k + 1} of ${st.n} · ` : ""}song ${i + 1} of ${st.keys.length}${st.n > 1 ? " in this sitting" : ""} · ${p.done} of ${p.n} rated` }));
  const sd = h("details", { class: "more" }, h("summary", { text: `Starting songs of “${set.name}”` }), ...set.seeds.map(x => h("div", { class: "asrow" }, h("div", {}, h("div", { class: "t", text: x.t }), h("div", { class: "m", text: artistsOf(x.a) })), x.dz ? asPlayBtn({ dz: x.dz, t: x.t, a: x.a }, "Play " + x.t) : null)));
  m.append(h("div", { class: "card" }, h("h2", { class: "sec", text: set.name }), h("p", { class: "lede", text: "Intent: " + set.intent }), sd));
  const card = h("div", { class: "card" }); m.append(card);
  if (shown) { card.append(h("div", { class: "inl" }, h("div", { class: "cov" }, coverEl({ cov: it.cov, t: it.t, id: it.key })), h("div", { style: "flex:1 1 0;min-width:0" }, h("div", { class: "t", text: it.t }), h("div", { class: "m", text: artistsOf(it.a) })), asPlayItem(round, key, "Play the sample")));
    if (it.link) card.append(h("p", { class: "small" }, h("a", { class: "lnk", href: it.link, target: "_blank", rel: "noopener", text: "Open the full song on Deezer", onclick: () => { try { Assess.measure(round, key, { opened: Date.now() }); asSave(round).catch(() => {}); } catch {} } }))); }
  else card.append(h("div", { class: "inl" }, asPlayItem(round, key, "Play the sample"), h("span", { class: "small", style: "flex:1 1 0;min-width:0", text: "Title, artist and cover show once you've answered the first two questions." })));
  const group = (label, choices, curv, onpick, o = {}) => h("div", { class: "field" }, h("label", { text: label }), h("div", { class: "chips wrapc", role: "group", "aria-label": label },
    ...choices.map(([k, l]) => h("button", { class: "chip", type: "button", "aria-pressed": String(curv === k), text: l, disabled: !!o.locked, onclick: () => onpick(k) }))));
  const fitKey = v => (v == null ? null : Object.keys(Assess.FIT).find(k => Assess.FIT[k] === v));
  const fitQ = `Does it belong in “${set.name}”, given its intent?`;
  if (hidden && shown) {
    /* the answer given before the title showed is the one counted; with the title showing, another answer is kept apart (and is needed
       when it couldn't be judged before) */
    card.append(group(fitQ + " Your answer before the title showed:", FIT_CHOICES.concat([CANT]), R.cant ? "cant" : fitKey(R.fit0), () => {}, { locked: true }));
    card.append(group("While listening, did you recognise it?", REC2, R.rec || null, () => {}, { locked: true }));
    card.append(group(R.cant ? "Now that you can see what it is: does it belong? (needed, since you couldn't judge it before)" : "Now that you can see what it is: does it belong? (optional, kept apart from your first answer)", FIT_CHOICES, fitKey(R.fitAfter), k => save({ fit: Assess.FIT[k] })));
  } else {
    card.append(group(fitQ, hidden ? FIT_CHOICES.concat([CANT]) : FIT_CHOICES, hidden && R.cant ? "cant" : fitKey(hidden ? R.fit0 : R.fit), k => save(k === "cant" ? { cant: true } : { fit: Assess.FIT[k] })));
    if (hidden) card.append(group("While listening, did you recognise it?", REC2, R.rec || null, k => save({ rec: k })));
    if (R.fit0 != null && !hidden) card.append(h("p", { class: "small", text: "Your first answer is the one counted; changing it now is kept as a second opinion." }));
  }
  if ((R.fit0 != null || R.cant) && shown) {
    card.append(group("Before today, did you know it?", FAM2, R.fam || null, k => save({ fam: k })));
    /* enjoyment: nothing is chosen until you choose; "Skip" is an answer of its own, apart from not answering */
    card.append(group("Apart from whether it fits: do you enjoy listening to it? (optional)", LIKE2, "like" in R ? R.like : undefined, k => save({ like: k })));
    const note = h("input", { type: "text", value: R.note || "", placeholder: "Why, if you want to say (optional)", "aria-label": "Note", onchange: e => save({ note: e.target.value.slice(0, 500) }) });
    card.append(h("div", { class: "field" }, note));
    card.append(h("label", { class: "small inl" }, h("input", { type: "checkbox", checked: !!R.later, onchange: e => save({ later: e.target.checked }) }), h("span", { style: "flex:1 1 0;min-width:0", text: "Keep it for later: after the round you can add it to a playlist (adding it now could change this round)" })));
  }
  const leave = k2 => { asStopAudio(); AS.cur = { round: round.id, key: k2 }; render(); scrollTo(0, 0); };
  const nextKey = () => { const nx = st.keys.find((k, j) => j > i && !Assess.rated(round, k)); return nx || st.keys.find(k => !Assess.rated(round, k)) || null; };
  const done = Assess.rated(round, key), left = st.keys.filter(k => !Assess.rated(round, k)).length;
  const go2 = !done ? h("span", { class: "small", text: hidden && !shown ? "Answer both questions to see what it is." : hidden && R.cant && R.fitAfter == null ? "Say whether it belongs, now that you can see it, and whether you knew it, to go on." : "Answer whether you knew it to go on." })
    : left ? btn("Next", "", () => leave(nextKey()))
    : p.left ? btn(`Finish sitting ${st.k + 1}`, "", async () => { asStopAudio(); asFlush(false); Assess.noteSitting(round, st.k); await asSave(round).catch(() => {}); AS.cur = { round: round.id, brk: st.k }; render(); scrollTo(0, 0); })
    : btn("Finish and see the results", "", async () => { asStopAudio(); asFlush(false); toast("Working out the results…"); await new Promise(r => setTimeout(r, 30)); try { Assess.finish(round); await asSave(round); } catch (e) { toast(e.message); } render(); });
  m.append(h("div", { class: "inl" }, btn("Back", "ghost", () => leave(st.keys[Math.max(0, i - 1)]), { disabled: i === 0 }), go2));
  m.append(h("p", { class: "small" }, h("button", { class: "lnk", type: "button", text: "End the round here…", onclick: () => asEndEarly(round) })));
}
/* the protocol's truncation rule: the round ends now, its reason recorded; the sets rated completely are analysed, labelled truncated */
async function asEndEarly(round) {
  const p = Assess.progress(round), cs = Assess.completeSets(round).length, why = h("textarea", { rows: 2, maxlength: "500", placeholder: "Why it ends here (for the record; optional)", "aria-label": "Why the round ends here" });
  const ok = await confirmSheet({ title: "End the round here?", text: `${p.done} of ${plural(p.n, "song")} are rated, and ${cs} of ${plural(round.sets.length, "set")} completely. The results will use only those ${plural(cs, "set")}, labelled truncated, and show which method found each song. Songs not rated stay unrated, and this can't be undone.`, extra: why, ok: "End the round" });
  if (!ok) return; asStopAudio(); asFlush(false);
  try { Assess.endEarly(round, why.value); await asSave(round); } catch (e) { toast(e.message || "Couldn't end the round."); } render();
}
/* between sittings: everything so far is saved; the operational checks on the answers so far (no sources used); the next sitting starts
   when you're ready */
function asBreak(m, round, st) {
  const p = Assess.progress(round), c = Assess.checks(round), L = Assess.protocolOf(round).pause;
  m.append(h("div", { class: "card" }, h("h2", { class: "sec", text: `Sitting ${st.k} of ${st.n} done` }),
    h("p", { class: "lede", text: `Your answers are saved: ${p.done} of ${p.n} songs rated. You can stop here and come back to this round later.` }),
    h("p", { class: "small", text: "Which method found each song shows only when every sitting is done." }),
    L ? h("p", { class: "small", text: `Checks on your answers so far (no sources used): unsure or can't judge ${pct(c.unsureCant)} (the protocol pauses above ${pct(L.unsureCant)}); time per song ${c.medianSec != null ? Math.round(c.medianSec) + " s" : "–"} (median; pauses above ${L.medianSec} s).${c.flags.length ? " One is above its limit: the protocol asks for a pause, to look at why, before the next sitting." : ""}` }) : null,
    h("div", { class: "inl" }, btn(`Start sitting ${st.k + 1}`, "", () => { AS.cur = { round: round.id }; render(); scrollTo(0, 0); }), btn("Back to the rounds", "ghost", () => go("#/assess")))));
}

/* ---------- results: shown once every song is rated ---------- */
const pct = x => (x == null ? "–" : Math.round(x * 100) + "%");
/* v1: as registered (exact sign-flip, 95% percentile bootstrap over sets) */
function asResults(m, round) {
  const a = Assess.analyze(round), all = Assess.analyze(round, { fam: "all" }), known = Assess.analyze(round, { fam: "known" });
  const one = (lab, c) => c.sets ? `${lab} = ${c.diff >= 0 ? "+" : ""}${pct(c.diff)} across ${plural(c.sets, "set")}${c.ci ? ` (95% bootstrap interval ${pct(c.ci[0])} to ${pct(c.ci[1])})` : ""}${c.p != null ? `, p = ${c.p.toFixed(3)}` : ""}` : `${lab}: not enough rated songs`;
  const line = (lab, x) => h("p", { class: "lede" }, h("b", { text: lab + ": " }), one("E − A", x.EA) + "; " + one("B − A", x.BA) + ".");
  m.append(h("div", { class: "card" }, h("h2", { class: "sec", text: "Results" }),
    h("p", { class: "small", text: `A is the song table as Classic uses it, B adds the song embedding, E is the embedding alone. E − A is the main comparison (B’s songs are mostly A’s). "Fits" counts "fits well" and "probably fits"; unsure answers are left out. ${round.kind === "confirmatory" ? "This was the confirmatory round." : "This was a pilot: with this many sets only a large difference can show, so an unclear result doesn't mean the methods are equal."}` }),
    line("Songs you didn't know (the main result)", a), line("Neither song nor artist known", Assess.analyze(round, { fam: "newartist" })), line("All songs", all), line("Songs you knew", known),
    h("p", { class: "small", text: `Analysed as registered for this round (protocol v1): ${a.method.test}; ${a.method.interval}.` }),
    h("p", { class: "small", text: `Fit share, all songs: A ${pct(all.pooled.A && all.pooled.A.p)} (${all.pooled.A ? all.pooled.A.n : 0}), B ${pct(all.pooled.B && all.pooled.B.p)} (${all.pooled.B ? all.pooled.B.n : 0}), E ${pct(all.pooled.E && all.pooled.E.p)} (${all.pooled.E ? all.pooled.E.n : 0}), random controls ${pct(all.pooled.control && all.pooled.control.p)}, sound probes ${pct(all.pooled.probe && all.pooled.probe.p)}. Unsure (songs you didn't know): A ${pct(a.unsure.A)}, B ${pct(a.unsure.B)}, E ${pct(a.unsure.E)}, controls ${pct(a.unsure.control)}, probes ${pct(a.unsure.probe)}.` }),
    h("p", { class: "small", text: `${all.hideNames ? "Titles were hidden until each first answer" : "Titles were shown before rating in this round"}; ${plural(all.notBlind, "song")} had ${all.notBlind === 1 ? "its" : "their"} title shown first, ${plural(all.changed, "answer")} changed afterwards (first answers counted).` }),
    h("p", { class: "small", text: `Near the starting songs' listening community (closest 2%): ${all.near.fits} fit, ${all.near.doesnt} didn't. Far from it (the less close half): ${all.far.fits} fit, ${all.far.doesnt} didn't. Fit but you don't like it: ${all.likeFit.fitsDisliked}; liked but doesn't fit: ${all.likeFit.likedNotFit} (of ${all.likeFit.n}).` }),
    h("div", { class: "inl" }, btn("Export the round", "ghost", () => asExport(round), { ic: "dl" }))));
  const tbl = h("div", { class: "card" }, h("h2", { class: "sec", text: "By set" }), ...a.perSet.map(x => h("div", { class: "asrow" }, h("div", {}, h("div", { class: "t", text: x.name }), h("div", { class: "m", text: `New songs that fit: A ${x.A ? pct(x.A.p) + " of " + x.A.n : "–"}, B ${x.B ? pct(x.B.p) + " of " + x.B.n : "–"}, E ${x.E ? pct(x.E.p) + " of " + x.E.n : "–"}` })))));
  m.append(tbl); asSongList(m, round);
}
/* v2: the t interval over sets, the sign-flip test (exact, or seeded random patterns with their error), the sets each contrast left out and
   why, the sets where a list had no eligible song, the answers given once titles showed (titles-hidden rounds, kept apart), and the build */
function asResults2(m, round) {
  const a = Assess.analyze(round), all = Assess.analyze(round, { fam: "all" }), known = Assess.analyze(round, { fam: "known" }), na = Assess.analyze(round, { fam: "newartist" });
  const pv = c => (!c.test ? "" : c.test.method === "exact" ? `, p = ${c.p.toFixed(3)} (exact)` : `, p = ${c.p.toFixed(4)} ± ${c.test.se.toFixed(4)} (${c.test.draws.toLocaleString()} random sign patterns)`);
  const out = c => { const l = c.leftOut || { noEligible: [], noAnswers: [] }, n = l.noEligible.length + l.noAnswers.length;
    return n ? ` [${plural(n, "set")} left out: ${[l.noEligible.length ? `${l.noEligible.length} with no eligible song from a list` : "", l.noAnswers.length ? `${l.noAnswers.length} with no rated song of a list here` : ""].filter(Boolean).join(", ")}]` : ""; };
  const one = (lab, c) => c.sets ? `${lab} = ${c.diff >= 0 ? "+" : ""}${pct(c.diff)} across ${plural(c.sets, "set")}${c.ci ? ` (95% t interval ${pct(c.ci[0])} to ${pct(c.ci[1])}${c.interval && c.interval.degenerate ? ", no spread between sets" : ""})` : ""}${pv(c)}${out(c)}` : `${lab}: not enough rated songs${out(c)}`;
  const line = (lab, x) => h("p", { class: "lede" }, h("b", { text: lab + ": " }), one("E − A", x.EA) + "; " + one("B − A", x.BA) + ".");
  const nameOf = i => round.sets[i] ? round.sets[i].name : "set " + (i + 1);
  const noE = round.sets.map((s, i) => [i, s.none || []]).filter(([, n]) => n.length);
  const card = h("div", { class: "card" }, h("h2", { class: "sec", text: "Results" }),
    h("p", { class: "small", text: `A is the song table as Classic uses it, B adds the song embedding, E is the embedding alone. E − A is the main comparison (B’s songs are mostly A’s). "Fits" counts "fits well" and "probably fits"; unsure answers are left out. ${COND[round.cond][0]} in this round. ${round.kind === "confirmatory" ? "This was the confirmatory round." : "This was a pilot: with this many sets only a large difference can show, so an unclear result doesn't mean the methods are equal."}` }),
    line(round.cond === "identity-hidden" ? "Songs you didn't know or recognise (the main result)" : "Songs you didn't know (the main result)", a), line("Neither song nor artist known", na), line("All songs", all), line("Songs you knew", known),
    h("p", { class: "small", text: `Analysis (protocol v2): ${a.method.test}; ${a.method.interval}. Each set counts once.` }),
    h("p", { class: "small", text: noE.length ? `Sets where a list had no eligible song (left out of that list's comparisons; nothing was put in its place): ${noE.map(([i, n]) => `${nameOf(i)} (${n.join(", ")})`).join("; ")}. Totals: A ${a.noEligible.A}, B ${a.noEligible.B}, E ${a.noEligible.E}.` : "Every list had eligible songs in every set." }));
  if (round.cond === "identity-hidden") { const r = Assess.analyze(round, { answer: "revised" });
    card.append(h("p", { class: "lede" }, h("b", { text: "With the title showing (your answers after the reveal; kept apart, not combined with the main result): " }), one("E − A", r.EA) + "; " + one("B − A", r.BA) + "."),
      h("p", { class: "small", text: `${plural(a.afterReveal, "answer")} changed once the title showed.` })); }
  else card.append(h("p", { class: "small", text: `${plural(all.changed, "answer")} changed after the first (first answers counted).` }));
  card.append(h("p", { class: "small", text: `Fit share, all songs: A ${pct(all.pooled.A && all.pooled.A.p)} (${all.pooled.A ? all.pooled.A.n : 0}), B ${pct(all.pooled.B && all.pooled.B.p)} (${all.pooled.B ? all.pooled.B.n : 0}), E ${pct(all.pooled.E && all.pooled.E.p)} (${all.pooled.E ? all.pooled.E.n : 0}), random controls ${pct(all.pooled.control && all.pooled.control.p)}, sound probes ${pct(all.pooled.probe && all.pooled.probe.p)}. Unsure (main group): A ${pct(a.unsure.A)}, B ${pct(a.unsure.B)}, E ${pct(a.unsure.E)}, controls ${pct(a.unsure.control)}, probes ${pct(a.unsure.probe)}.` }),
    h("p", { class: "small", text: `Near the starting songs' listening community (closest 2%): ${all.near.fits} fit, ${all.near.doesnt} didn't. Far from it (the less close half): ${all.far.fits} fit, ${all.far.doesnt} didn't. Enjoyment, answered for ${all.likeFit.n} songs and skipped for ${all.likeSkipped}: fits but not enjoyed ${all.likeFit.fitsDisliked}; enjoyed but doesn't fit ${all.likeFit.likedNotFit}.` }));
  const tm = all.time, b = Assess.buildSummary(round), sec = ms => (ms == null ? "–" : ms >= 120000 ? Math.round(ms / 60000) + " min" : Math.round(ms / 1000) + " s");
  card.append(h("p", { class: "small", text: `Time per song (median): ${tm.toAnswer != null ? Math.round(tm.toAnswer) + " s to answer" : "–"}, ${tm.dwell != null ? Math.round(tm.dwell) + " s on screen" : "–"}, ${tm.played != null ? Math.round(tm.played) + " s of sample played" : "–"}.` }));
  if (b) { const rq = Object.values(b.req).reduce((u, x) => ({ n: u.n + x.n, failed: u.failed + x.failed, timeouts: u.timeouts + x.timeouts }), { n: 0, failed: 0, timeouts: 0 });
    card.append(h("p", { class: "small", text: `Build: ${sec(b.ms)}${b.parts > 1 ? ` over ${b.parts} sessions` : ""} (song data ${sec(b.emb)}; lookups A ${sec(b.steps.A)}, B ${sec(b.steps.B)}, E ${sec(b.steps.E)}, random songs ${sec(b.steps.control)}, sound songs ${sec((b.steps.pool || 0) + (b.steps.sound || 0) + (b.steps.probeCredits || 0))}); ${rq.n} requests, ${rq.failed} failed${rq.timeouts ? ` (${rq.timeouts} timed out)` : ""}; page hidden ${sec(b.hiddenMs)}${b.frozen ? `, paused by the browser ${plural(b.frozen, "time")}` : ""}; screen kept on: ${b.wake}.` })); }
  card.append(h("div", { class: "inl" }, btn("Export the round", "ghost", () => asExport(round), { ic: "dl" })));
  m.append(card);
  m.append(h("div", { class: "card" }, h("h2", { class: "sec", text: "By set" }), ...a.perSet.map(x => h("div", { class: "asrow" }, h("div", {}, h("div", { class: "t", text: x.name }),
    h("div", { class: "m", text: `Songs that fit (main group): A ${x.A ? pct(x.A.p) + " of " + x.A.n : "–"}, B ${x.B ? pct(x.B.p) + " of " + x.B.n : "–"}, E ${x.E ? pct(x.E.p) + " of " + x.E.n : "–"}${x.none && x.none.length ? ` · no eligible song from ${x.none.join(", ")}` : ""}` }))))));
  asSongList(m, round);
}
function asSongList(m, round) {
  const later = round.order.filter(k => round.ratings[k] && round.ratings[k].later);
  const songs = h("div", { class: "card" }, h("h2", { class: "sec", text: "Every song, and who found it" }));
  for (const k of round.order) { const it = round.items[k], R = round.ratings[k] || {}; const src = it.from.map(f => ({ A: "A (table)", B: "B (table + embedding)", E: "E (embedding alone)", control: "random control", probe: "sound probe" })[f]).join(" and ");
    const fitL = (FIT_CHOICES.find(([kk]) => Assess.FIT[kk] === (isV2(round) ? R.fit0 : R.fit)) || [, "–"])[1];
    songs.append(h("div", { class: "asrow" }, h("div", {}, h("div", { class: "t", text: `${it.t} — ${artistsOf(it.a)}` }), h("div", { class: "m", text: `${round.sets[it.set].name} · ${src} · ${fitL}${R.note ? " · “" + R.note + "”" : ""}` })),
      later.includes(k) && S.pls.size ? btn("Add to a playlist", "ghost sm", () => asAddLater(it), { ic: "plus" }) : null)); }
  m.append(songs);
}
async function asAddLater(it) {
  const items = [...S.pls.values()].map(pl => [pl.name, async () => { const t = await Catalog.resolve(it.t, it.a).catch(() => null) || (it.dz ? await Catalog.Deezer.track(it.dz).catch(() => null) : null);
    if (!t) return toast("Couldn't find it on the catalogs right now."); S.tmp.set(t.id, t); await act(() => mutate(pl.id, p => Core.addMandatory(p, [t.id], getTrack), { tracks: () => [t] }), `Added to ${pl.name}.`);
    const round = [...AS.rounds.values()].find(r => r.items[it.key] === it); if (round) { (round.addedAfter = round.addedAfter || []).push({ key: it.key, pl: pl.id, at: Date.now() }); await asSave(round).catch(() => {}); } }, { ic: "plus" }]);
  menuSheet("Add “" + it.t + "” to", items);
}
/* v1 rounds are exported as they were; v2 rounds add a summary of the analysis and the build */
function asExport(round) { download(`mixer-assessment-${new Date(round.createdAt).toISOString().slice(0, 10)}-${round.id}.json`, JSON.stringify(Assess.exportOf(round), null, 1), "application/json"); toast("Round exported."); }
/* for backups: every round, as stored (sources sealed until a round is complete) */
async function asAll() { await asLoad(); return [...AS.rounds.values()].map(r => Assess.seal(r)); }
/* leaving the assessment stops its sample (the app's own player is stopped by render) and keeps what was measured */
function asLeave() { asStopAudio(); asFlush(true); }
/* another tab saved or deleted a round: read them again (this tab's own saves are always written first, so nothing is lost) */
function asHeard(m) { if (!m || m.t !== "assess") return false; AS.loaded = false; AS.rounds.clear(); if (S.route.v === "assess" && !typing()) render(); return true; }
