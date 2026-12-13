/* MIXER — the blind assessment's screens (#/assess). The protocol and the analysis live in assess.js; this file only shows them.
   Rounds are kept apart from playlists: "assess:<id>" records, listed in "assess:index", never read by any recommender. */
"use strict";
const AS = { draft: null, rounds: new Map(), loaded: false, cur: null, audio: null, building: false, sel: 0 };
const FIT_CHOICES = [["yes", "Fits well"], ["prob", "Probably fits"], ["unsure", "Unsure"], ["probnot", "Probably doesn't"], ["no", "Doesn't fit"]];
const FAM_CHOICES = [["song", "I knew the song"], ["artist", "I knew the artist, not the song"], ["new", "New to me"]];
const LIKE_CHOICES = [[1, "I like it"], [0, "Neutral"], [-1, "I don't like it"]];
const asKey = id => "assess:" + id;

async function asLoad() {
  if (AS.loaded) return; const ix = await DB.get("kv", "assess:index").catch(() => ({ found: true, failed: true }));
  if (ix.failed) throw new Core.OpError("READ", "Couldn't read the saved rounds. Reload the page.");
  const ids = ix.found && Array.isArray(ix.value) ? ix.value : []; AS.bad = [];
  for (const id of ids) { const r = await DB.get("kv", asKey(id)).catch(() => ({ found: true, failed: true })); if (r.failed) throw new Core.OpError("READ", "Couldn't read a saved round. Reload the page.");
    if (r.found && Assess.isRound(r.value)) AS.rounds.set(id, r.value); else if (r.found) AS.bad.push(id); }
  const d = await DB.get("kv", "assess:draft").catch(() => ({ found: false })); AS.draft = d.found && d.value ? d.value : null; AS.loaded = true;
}
const asSaveDraft = () => DB.tx([{ store: "kv", key: "assess:draft", value: AS.draft }]).catch(() => {});
/* a round and the index of rounds, saved together */
/* another tab may have saved rounds this one doesn't know: the index is read again and merged, never rewritten from memory alone */
const asSave = async round => { const ix = await DB.get("kv", "assess:index").catch(() => ({ found: true, failed: true }));
  if (ix.failed) throw new Core.OpError("READ", "Couldn't read the list of rounds, so nothing was saved. Try again.");
  const ids = [...new Set([...(ix.found && Array.isArray(ix.value) ? ix.value : []), ...AS.rounds.keys(), round.id])];
  await DB.tx([{ store: "kv", key: asKey(round.id), value: round }, { store: "kv", key: "assess:index", value: ids }]); AS.rounds.set(round.id, round);
  announce({ t: "assess", id: round.id }); };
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
    return round.status === "done" ? asResults(m, round) : asRate(m, round); }
  m.append(h("div", { class: "card" }, h("h2", { class: "sec", text: "What this is" }),
    h("p", { class: "lede", text: "Ways of finding songs that belong with a set of starting songs are compared without you knowing which found which: the song table Classic uses today, the same table with a song embedding learned from the same listening data, and the embedding alone. You rate each song against the set's intent, which you write down first." }),
    h("p", { class: "small", text: `Each set gets ${P0().perMethod} songs from each method (a song several find is shown once), ${P0().controls} random songs and ${P0().probes} songs chosen for their sound. Titles stay hidden until you rate a song; which method found it shows only when the round is complete. Ratings change nothing in your playlists or in what Classic recommends. A round is built once and then frozen.` })));
  const list = [...AS.rounds.values()].sort((a, b) => b.createdAt - a.createdAt);
  if (list.length) { const c = h("div", { class: "card" }, h("h2", { class: "sec", text: "Rounds" }));
    for (const round of list) { const p = Assess.progress(round);
      c.append(h("div", { class: "asrow" }, h("div", {}, h("div", { class: "t", text: `${round.kind === "confirmatory" ? "Confirmatory" : "Pilot"} round, ${new Date(round.createdAt).toLocaleDateString()}` }),
        h("div", { class: "m", text: round.status === "done" ? `Complete: ${plural(p.n, "song")} rated in ${plural(round.sets.length, "set")}` : `${p.done} of ${p.n} rated · ${plural(round.sets.length, "set")}` })),
        h("div", { class: "inl" }, btn(round.status === "done" ? "Results" : "Continue", "sm", () => go("#/assess/" + round.id)), round.status === "done" ? ibtn("dl", "Export this round", () => asExport(round)) : null,
          ibtn("trash", "Delete this round", async () => { if (await confirmSheet({ title: "Delete this round?", text: round.status === "done" ? "Its ratings and results are removed from this browser. Export it first to keep a copy." : "Its ratings so far are removed from this browser.", ok: "Delete" })) { try { await asDelete(round.id); toast("Round deleted."); } catch (e) { toast(e.message); } render(); } })))); }
    m.append(c); }
  if (AS.bad && AS.bad.length) m.append(h("p", { class: "small", text: `${plural(AS.bad.length, "saved round")} couldn't be read and ${AS.bad.length === 1 ? "is" : "are"} not shown.` }));
  m.append(asDraftCard());
}

/* ---------- a new round: its sets, each with an intent written first and 3–5 starting songs ---------- */
function asDraftCard() {
  const c = h("div", { class: "card" }), d = AS.draft;
  if (!d) { c.append(h("h2", { class: "sec", text: "New round" }), h("p", { class: "small", text: `A round needs ${P0().minSets} to ${P0().maxSets} sets. For each, write in one line what the playlist is for, then pick ${P0().seedsMin} to ${P0().seedsMax} starting songs. Sets that mix scenes or languages for one purpose are as useful as sets from one scene. For a confirmatory round, use new sets rather than ones from playlists this research has already studied.` }),
    btn("Start a new round", "", () => { AS.draft = { curator: (S.meta && S.meta.assessCurator) || "", kind: "pilot", hideNames: true, sets: [newSet()] }; asSaveDraft(); render(); }, { ic: "plus" })); return c; }
  const sync = () => asSaveDraft();
  c.append(h("h2", { class: "sec", text: "New round" }));
  const cur = h("input", { type: "text", value: d.curator || "", placeholder: "Your name or initials", "aria-label": "Who is rating", oninput: e => { d.curator = e.target.value; sync(); } });
  c.append(h("div", { class: "field" }, h("label", { text: "Who is rating (kept with the results, so they stay yours rather than everyone's)" }), cur));
  const kind = h("div", { class: "chips wrapc", role: "group", "aria-label": "Kind of round" }, ...[["pilot", "Pilot (first look, sizes the next round)"], ["confirmatory", "Confirmatory (new sets, decides)"]].map(([k, l]) =>
    h("button", { class: "chip", type: "button", "aria-pressed": String(d.kind === k), text: l, onclick: () => { d.kind = k; sync(); render(); } })));
  c.append(kind);
  if (d.kind === "confirmatory") d.hideNames = true; /* blinding isn't optional in a round that decides */
  c.append(h("label", { class: "small inl" }, h("input", { type: "checkbox", checked: d.hideNames !== false, disabled: d.kind === "confirmatory", onchange: e => { d.hideNames = e.target.checked; sync(); } }), h("span", { style: "flex:1 1 0;min-width:0", text: d.kind === "confirmatory" ? "Titles and artists stay hidden until you rate each song (always, in a confirmatory round)" : "Hide titles and artists until I rate each song (recorded with the round)" })));
  d.sets.forEach((s, i) => c.append(asSetEditor(d, s, i)));
  if (d.sets.length < P0().maxSets) c.append(btn("Add a set", "ghost", () => { d.sets.push(newSet()); sync(); render(); }, { ic: "plus" }));
  const ready = d.sets.filter(s => s.intent.trim() && s.seeds.filter(x => x.inTable !== false).length >= P0().seedsMin);
  const why = d.sets.length < P0().minSets ? `Add ${plural(P0().minSets - d.sets.length, "more set")} (at least ${P0().minSets}).` : ready.length < d.sets.length ? `${plural(d.sets.length - ready.length, "set")} still need${d.sets.length - ready.length === 1 ? "s" : ""} an intent and ${P0().seedsMin} starting songs from the song table.` : "";
  c.append(h("p", { class: "small", "aria-live": "polite", text: why || `Ready: ${plural(d.sets.length, "set")}. Building loads about 16 MB of song data and makes about ${d.sets.length * 50} Deezer lookups; it takes a minute or two.` }));
  c.append(h("div", { class: "inl" }, btn(AS.building ? "Building…" : "Build the round", "", () => asBuild(), { disabled: !!why || AS.building }), btn("Discard this draft", "ghost", async () => { if (await confirmSheet({ title: "Discard the draft?", text: "Its sets and starting songs are removed. Rounds already built stay.", ok: "Discard" })) { AS.draft = null; await DB.tx([{ store: "kv", key: "assess:draft", del: true }]).catch(() => {}); render(); } })));
  return c;
}
function asSetEditor(d, s, i) {
  const sync = () => asSaveDraft(); const box = h("div", { class: "card cardmore" });
  box.append(h("div", { class: "inl" }, h("h3", { class: "sec", text: `Set ${i + 1}` }), d.sets.length > 1 ? ibtn("trash", "Remove this set", () => { d.sets.splice(i, 1); sync(); render(); }) : null));
  box.append(h("div", { class: "field" }, h("label", { text: "Name" }), h("input", { type: "text", value: s.name, placeholder: "A short name", oninput: e => { s.name = e.target.value; sync(); } })));
  box.append(h("div", { class: "field" }, h("label", { text: "Intent: what the playlist is for, in one line, before you see any results" }), h("textarea", { rows: 2, value: s.intent, oninput: e => { s.intent = e.target.value; sync(); } }, s.intent)));
  const seeds = h("div", {}); const drawSeeds = () => { seeds.replaceChildren(...s.seeds.map((t, k) => h("div", { class: "asrow" }, h("div", {}, h("div", { class: "t", text: t.t }), h("div", { class: "m", text: artistsOf(t.a) + " · " + (t.inTable === undefined ? "checking the song table…" : t.inTable === null ? "couldn't check the song table; it's checked again when the round is built" : t.inTable ? "in the song table" : "not in the song table: pick another") })),
    ibtn("x", "Remove " + t.t, () => { s.seeds.splice(k, 1); sync(); drawSeeds(); render(); })))); };
  drawSeeds(); box.append(h("p", { class: "small", text: `Starting songs (${s.seeds.length} of ${P0().seedsMin}–${P0().seedsMax})` }), seeds);
  if (s.seeds.length < P0().seedsMax) { const res = h("div", {}); const inp = h("input", { type: "search", placeholder: "Search a song", "aria-label": `Search a starting song for set ${i + 1}` });
    const go2 = async () => { const q = inp.value.trim(); if (!q) return; res.replaceChildren(h("p", { class: "small", text: "Searching…" })); let tr = [];
      try { tr = (await Catalog.searchAll(q, 8)).tracks; } catch { res.replaceChildren(h("p", { class: "small", text: "Couldn't reach the catalogs. Try again." })); return; }
      res.replaceChildren(...tr.slice(0, 8).map(t => h("div", { class: "asrow" }, h("div", {}, h("div", { class: "t", text: t.t }), h("div", { class: "m", text: artistsOf(t.a) })), btn("Add", "ghost sm", async () => {
        if (s.seeds.some(x => x.dz && x.dz === t.dz)) return; const x = { t: t.t, a: t.a, dz: t.dz || null, isrc: t.isrc || null, inTable: undefined }; s.seeds.push(x); sync(); res.replaceChildren(); inp.value = ""; render();
        const e = await Catalog.SongTable.of(t.t, t.a).catch(() => undefined); x.inTable = e === undefined ? null : !!(e && e.id != null); x.id = e && e.id != null ? e.id : null; sync(); if (S.route.v === "assess") render(); }, { ic: "plus" })))); };
    box.append(h("form", { class: "field", role: "search", onsubmit: e => { e.preventDefault(); go2(); } }, h("div", { class: "inl" }, inp, btn("Search", "", null, { type: "submit", ic: "search" }))), res); }
  return box;
}
async function asBuild() {
  const d = AS.draft; if (!d || AS.building) return;
  /* a starting song that was a song to rate in an earlier round carries that round's methods into this one: said, and recorded */
  const earlier = new Set(); for (const rd of AS.rounds.values()) for (const it of Object.values(rd.items)) if (it.dz) earlier.add(it.dz);
  const reused = d.sets.flatMap(s => s.seeds.filter(x => x.dz && earlier.has(x.dz)).map(x => x.t));
  const ok = await confirmSheet({ title: "Build the round?", text: `${plural(d.sets.length, "set")}. Once built, its songs and their order are fixed.${reused.length ? ` ${plural(reused.length, "starting song")} (${reused.slice(0, 3).join(", ")}) ${reused.length === 1 ? "was a song" : "were songs"} to rate in an earlier round; that's recorded with this one.` : ""}`, ok: "Build" }); if (!ok) return;
  AS.building = true; render(); const t0 = Date.now();
  const say = msg => { const el = $(".card [aria-live]"); if (el) el.textContent = msg; };
  try {
    const round = await Assess.buildRound(d.sets.map(s => ({ name: s.name.trim() || "Untitled", intent: s.intent.trim(), seeds: s.seeds })), {
      onProgress: say, kind: d.kind, curator: d.curator || "", hideNames: d.hideNames !== false, tableVersion: Catalog.SONG_V || null,
      features: async ts => { /* sound data on copies: nothing from a round goes into the app's own song store */
        const cp = new Map(ts.map((t, i) => [t, { t: t.t, a: t.a, dz: t.dz || null, isrc: t.isrc || null, dur: t.dur || null, id: t.dz ? "dz:" + t.dz : "as:" + i }]));
        await Engines.featuresFor([...cp.values()], async () => {}).catch(() => null); return t => { const c = cp.get(t); return c && c.f && !c.f.none ? c.f : null; }; }, featSim: Engines.featSim });
    round.reusedSeeds = reused; round.buildMs = Date.now() - t0;
    round.app = [...document.querySelectorAll("script[src^='app/']")].map(s => s.getAttribute("src").replace(/^app\//, "")).join(" ");
    await asSave(round); S.meta.assessCurator = d.curator || ""; saveMeta().catch(() => {});
    AS.draft = null; await DB.tx([{ store: "kv", key: "assess:draft", del: true }]).catch(() => {}); AS.building = false; toast(`Round built: ${plural(round.order.length, "song")} to rate.`); go("#/assess/" + round.id);
  } catch (e) { AS.building = false; render(); toast(e instanceof Core.OpError ? e.message : "Couldn't build the round: " + ((e && e.message) || "something went wrong") + ". Nothing was saved.", 8000); }
}

/* ---------- rating: one song at a time, its source hidden ---------- */
function asAudio() { if (!AS.audio) { AS.audio = new Audio(); AS.audio.preload = "none"; AS.audio.loop = true; } return AS.audio; }
/* every tap, stop and exit takes a new number; a sample lookup that comes back under an older one is dropped (two quick taps used to
   end on whichever lookup finished last) */
function asStopAudio() { AS.sel++; if (AS.audio) { try { AS.audio.pause(); } catch {} } }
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
    const my = ++AS.sel; a.pause(); b.innerHTML = I("pause"); let u = null; try { u = t.dz ? (await Catalog.Deezer.track(t.dz) || {}).prev : null; } catch {}
    if (my !== AS.sel) { b.innerHTML = I("play"); return; }
    if (!u) { b.innerHTML = I("play"); toast("No sample for this one. Open the full song instead."); return; }
    a.dataset.k = String(t.dz); a.src = u; a.play().catch(() => { if (my === AS.sel) b.innerHTML = I("play"); }); });
  return b;
}

/* ---------- results: shown once every song is rated ---------- */
const pct = x => (x == null ? "–" : Math.round(x * 100) + "%");
function asResults(m, round) {
  const a = Assess.analyze(round), all = Assess.analyze(round, { fam: "all" }), known = Assess.analyze(round, { fam: "known" });
  const one = (lab, c) => c.sets ? `${lab} = ${c.diff >= 0 ? "+" : ""}${pct(c.diff)} across ${plural(c.sets, "set")}${c.ci ? ` (95% interval ${pct(c.ci[0])} to ${pct(c.ci[1])})` : ""}${c.p != null ? `, p = ${c.p.toFixed(3)}` : ""}` : `${lab}: not enough rated songs`;
  const line = (lab, x) => h("p", { class: "lede" }, h("b", { text: lab + ": " }), one("E − A", x.EA) + "; " + one("B − A", x.BA) + ".");
  m.append(h("div", { class: "card" }, h("h2", { class: "sec", text: "Results" }),
    h("p", { class: "small", text: `A is the song table as Classic uses it, B adds the song embedding, E is the embedding alone. E − A is the main comparison (B’s songs are mostly A’s). "Fits" counts "fits well" and "probably fits"; unsure answers are left out. ${round.kind === "confirmatory" ? "This was the confirmatory round." : "This was a pilot: with this many sets only a large difference can show, so an unclear result doesn't mean the methods are equal."}` }),
    line("Songs you didn't know (the main result)", a), line("Neither song nor artist known", Assess.analyze(round, { fam: "newartist" })), line("All songs", all), line("Songs you knew", known),
    h("p", { class: "small", text: `Fit share, all songs: A ${pct(all.pooled.A && all.pooled.A.p)} (${all.pooled.A ? all.pooled.A.n : 0}), B ${pct(all.pooled.B && all.pooled.B.p)} (${all.pooled.B ? all.pooled.B.n : 0}), E ${pct(all.pooled.E && all.pooled.E.p)} (${all.pooled.E ? all.pooled.E.n : 0}), random controls ${pct(all.pooled.control && all.pooled.control.p)}, sound probes ${pct(all.pooled.probe && all.pooled.probe.p)}. Unsure (songs you didn't know): A ${pct(a.unsure.A)}, B ${pct(a.unsure.B)}, E ${pct(a.unsure.E)}, controls ${pct(a.unsure.control)}, probes ${pct(a.unsure.probe)}.` }),
    h("p", { class: "small", text: `${all.hideNames ? "Titles were hidden until each first answer" : "Titles were shown before rating in this round"}; ${plural(all.notBlind, "song")} had ${all.notBlind === 1 ? "its" : "their"} title shown first, ${plural(all.changed, "answer")} changed afterwards (first answers counted).` }),
    h("p", { class: "small", text: `Near the starting songs' listening community (closest 2%): ${all.near.fits} fit, ${all.near.doesnt} didn't. Far from it (the less close half): ${all.far.fits} fit, ${all.far.doesnt} didn't. Fit but you don't like it: ${all.likeFit.fitsDisliked}; liked but doesn't fit: ${all.likeFit.likedNotFit} (of ${all.likeFit.n}).` }),
    h("div", { class: "inl" }, btn("Export the round", "ghost", () => asExport(round), { ic: "dl" }))));
  const tbl = h("div", { class: "card" }, h("h2", { class: "sec", text: "By set" }), ...a.perSet.map(x => h("div", { class: "asrow" }, h("div", {}, h("div", { class: "t", text: x.name }), h("div", { class: "m", text: `New songs that fit: A ${x.A ? pct(x.A.p) + " of " + x.A.n : "–"}, B ${x.B ? pct(x.B.p) + " of " + x.B.n : "–"}, E ${x.E ? pct(x.E.p) + " of " + x.E.n : "–"}` })))));
  m.append(tbl);
  const later = round.order.filter(k => round.ratings[k] && round.ratings[k].later);
  const songs = h("div", { class: "card" }, h("h2", { class: "sec", text: "Every song, and who found it" }));
  for (const k of round.order) { const it = round.items[k], R = round.ratings[k] || {}; const src = it.from.map(f => ({ A: "A (table)", B: "B (table + embedding)", E: "E (embedding alone)", control: "random control", probe: "sound probe" })[f]).join(" and ");
    const fitL = (FIT_CHOICES.find(([kk]) => Assess.FIT[kk] === R.fit) || [, "–"])[1];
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
function asExport(round) { download(`mixer-assessment-${new Date(round.createdAt).toISOString().slice(0, 10)}-${round.id}.json`, JSON.stringify(Object.assign({ app: "prendete-mix", kind: "assessment" }, round), null, 1), "application/json"); toast("Round exported."); }
/* for backups: every round, as stored */
async function asAll() { await asLoad(); return [...AS.rounds.values()].map(r => Assess.seal(r)); }
/* leaving the assessment stops its sample (the app's own player is stopped by render) */
function asLeave() { asStopAudio(); }
/* another tab saved or deleted a round: read them again (this tab's own saves are always written first, so nothing is lost) */
function asHeard(m) { if (!m || m.t !== "assess") return false; AS.loaded = false; AS.rounds.clear(); if (S.route.v === "assess" && !typing()) render(); return true; }
