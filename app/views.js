/* MIXER — views. Dashboard → playlist workspaces (Section 3). Nothing here is a global rating queue. */
"use strict";
/* ---------- routing ---------- */
function parseRoute() {
  const p = location.hash.replace(/^#\/?/, "").split("/");
  if (p[0] === "new") return { v: "new" };
  if (p[0] === "settings") return { v: "settings" };
  if (p[0] === "assess") { let id = p[1] || null; try { id = id && decodeURIComponent(id); } catch {} return { v: "assess", id }; }
  /* a mangled link (half an escape like %E0%A4%A) shouldn't stop the app: treat it as a playlist that isn't there */
  const dec = x => { try { return decodeURIComponent(x); } catch { return x; } };
  if (p[0] === "p" && p[1]) return { v: "pl", id: dec(p[1]), tab: ["playlist", "recs", "rejected", "settings"].includes(p[2]) ? p[2] : "playlist" };
  return { v: "home" };
}
const routeKey = r => (!r ? "" : r.v + (r.id ? ":" + r.id + ":" + (r.tab || "") : ""));
function go(hash) { if (location.hash === hash) render(true); else location.hash = hash; }
window.addEventListener("hashchange", () => { if (!S.route) return; /* still starting: it reads the address itself when ready */ closeSheets(); S.ui.scroll[routeKey(S.route)] = scrollY; S.route = parseRoute(); render(true); });
function render(nav) {
  if (!S.route) return; /* the app is still starting */
  if (S.ui.dragging) { S.ui.pendingRender = true; return; } /* a playlist is being moved on the home screen: redraw after it's dropped */
  const r = S.route, v = $("#view"); const y = nav ? S.ui.scroll[routeKey(r)] || 0 : scrollY;
  if (r.v !== "home") S.ui.homeEdit = false;
  if (P.k && P.scope && scopeOf(r) !== P.scope) stopPlayer();
  if (r.v !== "assess" && typeof asLeave === "function") asLeave(); /* the assessment's own sample stops when you leave it */
  v.replaceChildren();
  if (r.v === "new") vNew(v); else if (r.v === "settings") vSettings(v); else if (r.v === "assess") vAssess(v, r); else if (r.v === "pl") vPlaylist(v, r); else vHome(v);
  scrollTo(0, y); markRows(); notesWatch();
}
function refresh(id) { if (typeof syncPlayer === "function") syncPlayer(); const r = S.route; if (r.v === "home") return render(); if (r.v === "pl" && r.id === id) { if (r.tab === "settings") return updateHead(id); render(); } }
function setTop(title, sub, back) {
  $("#gear").hidden = S.route.v === "settings";
  $("#ttl").textContent = title; $("#ttl").classList.toggle("brand", title === "MIXER"); const s = $("#sub"); s.replaceChildren(); if (sub) s.append(...[].concat(sub)); $("#back").hidden = !back; $("#back").onclick = () => go(back);
  document.title = title === "MIXER" ? title : title + " · MIXER";
}
const statusLabel = pl => (pl.status === "COMPLETED" ? "Completed" : "In progress");
const statusPill = pl => h("span", { class: "pill" + (pl.status === "COMPLETED" ? " done" : ""), text: statusLabel(pl) });
const headSub = pl => [`${pl.order.length} of ${pl.capacity} songs · ${statusLabel(pl)}`];
function updateHead(id) { const pl = S.pls.get(id); if (pl) { setTop(pl.name, headSub(pl), "#/"); } }
function dirSummary(pl) {
  const d = pl.direction || {}, f = d.form || {}; if (d.text) return d.text;
  const bits = []; const refs = (d.refs || []).map(getTrack).filter(Boolean);
  if (refs.length) bits.push("Sounds like " + refs.slice(0, 3).map(t => t.t).join(", ") + (refs.length > 3 ? ` and ${refs.length - 3} more` : ""));
  if ((d.artists || []).length) bits.push("Artists like " + d.artists.slice(0, 4).map(a => a.name).join(", "));
  if ((f.genres || []).length) bits.push(f.genres.map(g => g.name).join(", ")); if ((f.moods || []).length) bits.push(f.moods.join(", ").toLowerCase());
  return bits.join(". ") || "Built from the songs on it";
}
function mosaic(pl) {
  const job = S.jobs.get(pl.id); let m;
  if (pl.artwork) m = h("div", { class: "mos one", "aria-hidden": "true" }, h("img", { src: pl.artwork, alt: "" }));
  else { const c = pl.order.map(getTrack).filter(t => t && https(t.cov)).slice(0, 4); m = h("div", { class: "mos" + (c.length < 4 ? " one" : ""), "aria-hidden": "true" }); if (!c.length) m.append(placeholder({ id: pl.id, t: pl.name })); else (c.length < 4 ? c.slice(0, 1) : c).forEach(t => { const e = coverEl(t); if (e.removeAttribute) e.removeAttribute("loading"); m.append(e); }); }
  if (job) m.append(h("span", { class: "badge", text: job.kind === "fill" ? "Filling…" : "Finding songs…" }));
  return m;
}

/* ---------- dashboard (NAV-001..006) ---------- */
function vHome(v) {
  const all = S.meta.order.map(id => S.pls.get(id)).filter(Boolean);
  const nIn = all.filter(p => p.status === "IN_PROGRESS").length, nDone = all.length - nIn;
  setTop("MIXER", null, null); /* the filter chips below already count playlists by status */
  const m = h("main", { class: "wrap" }); v.append(m);
  const editing = !!S.ui.homeEdit;
  const createRow = h("div", { class: "btns", style: "margin-top:14px", hidden: editing ? true : null }, btn("Create a playlist", "red", () => { S.create = null; go("#/new"); }, { ic: "plus" }));
  const editBar = h("div", { class: "editbar", hidden: editing ? null : true }, h("p", { text: "Drag to reorder. Tap a playlist to change its cover, rename it or delete it." }), btn("Done", "red sm", () => homeEditing(false)));
  m.append(createRow, editBar);
  const f = S.ui.homeF || "all";
  m.append(h("div", { class: "chips", role: "group", "aria-label": "Show" }, [["all", "All", all.length], ["IN_PROGRESS", "In progress", nIn], ["COMPLETED", "Completed", nDone]].map(([k, l, n]) =>
    h("button", { class: "chip", type: "button", "aria-pressed": String(f === k), onclick: () => { S.ui.homeF = k; render(); } }, l, h("span", { class: "n", text: n })))));
  const list = all.filter(p => f === "all" || p.status === f);
  if (!list.length) m.append(h("p", { class: "empty", text: all.length ? "No playlists with this status." : "No playlists yet. Create one to start, or bring yours from another device with Settings → Backup → Restore." }));
  const g = h("div", { class: "pls" + (editing ? " editing" : "") });
  for (const pl of list) { const c = Core.counts(pl);
    const edb = h("span", { class: "edb", "aria-hidden": "true" }); edb.innerHTML = I("edit");
    g.append(h("a", { class: "pl", href: "#/p/" + encodeURIComponent(pl.id), "data-id": pl.id, draggable: "false" }, h("div", { class: "jig" }, mosaic(pl), edb, h("div", { class: "nm", text: pl.name })), statusPill(pl), /* in edit mode only the cover and the name shake */
      h("div", { class: "ct", text: `${plural(c.approved, "song")}${c.pending ? `, ${c.pending} waiting` : ""}` }))); } /* the creative direction steers recommendations; it isn't the playlist's blurb, so the home card leaves it out */
  m.append(g);
  homeGestures(g, list.map(p => p.id), { createRow, editBar });
}
/* ---------- home edit mode: hold a playlist and they all shake, like apps on a phone's home screen. Keep holding and drag to
   reorder; let go and tap one to change its cover, rename or delete it. Done (or Escape, or a tap on empty space) ends it. ---------- */
let homeUi = null;
function homeEditing(on) {
  S.ui.homeEdit = !!on; if (!homeUi) return;
  homeUi.grid.classList.toggle("editing", !!on); homeUi.createRow.hidden = !!on; homeUi.editBar.hidden = !on;
  if (on && navigator.vibrate) try { navigator.vibrate(12); } catch {}
}
function homeGestures(grid, ids, parts) {
  homeUi = Object.assign({ grid }, parts);
  let press = null, drag = null, swallow = false, raf = 0;
  const cards = () => [...grid.querySelectorAll(".pl")];
  const cancelPress = () => { if (press) { clearTimeout(press.timer); press = null; } };
  /* grid-relative position of the pointer (offsetLeft/Top ignore transforms, so a card's slot is always known) */
  const at = e => { const r = grid.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const place = () => { if (!drag) return; const el = drag.el; el.style.transform = `translate(${drag.px - drag.gx - el.offsetLeft}px,${drag.py - drag.gy - el.offsetTop}px) scale(1.06)`; };
  const lift = (el, e) => { const p = at(e); drag = { el, gx: p.x - el.offsetLeft, gy: p.y - el.offsetTop, px: p.x, py: p.y, cy: e.clientY };
    S.ui.dragging = true; el.classList.add("lift"); place(); raf = requestAnimationFrame(edgeScroll); };
  /* near the top or bottom of the screen, scroll so a playlist can travel the whole list */
  const edgeScroll = () => { if (!drag) return; const y = drag.cy, step = y < 70 ? -10 : y > innerHeight - 90 ? 10 : 0;
    if (step) { const before = scrollY; scrollBy(0, step); if (scrollY !== before) { drag.py += scrollY - before; place(); reflow(); } } raf = requestAnimationFrame(edgeScroll); };
  /* move the held playlist into the slot under the finger; the others slide over (FLIP) */
  const reflow = () => { const el = drag.el, list = cards(), i = list.indexOf(el);
    const hit = list.find(c => c !== el && drag.px >= c.offsetLeft && drag.px <= c.offsetLeft + c.offsetWidth && drag.py >= c.offsetTop && drag.py <= c.offsetTop + c.offsetHeight);
    if (!hit) return; const j = list.indexOf(hit); const before = new Map(list.map(c => [c, [c.offsetLeft, c.offsetTop]]));
    grid.insertBefore(el, j > i ? hit.nextSibling : hit);
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const c of list) { if (c === el) continue; const [x0, y0] = before.get(c), dx = x0 - c.offsetLeft, dy = y0 - c.offsetTop;
      if ((dx || dy) && !still && c.animate) c.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: "none" }], { duration: 200, easing: "cubic-bezier(.2,.7,.2,1)" }); }
    place(); };
  const drop = () => { cancelAnimationFrame(raf); const d = drag; drag = null; S.ui.dragging = false; if (!d) return;
    const el = d.el; el.classList.remove("lift"); el.classList.add("settle"); el.style.transform = ""; setTimeout(() => el.classList.remove("settle"), 220);
    swallow = true; setTimeout(() => (swallow = false), 400); /* the click a browser sends after letting go isn't a tap */
    const now = cards().map(c => c.dataset.id);
    if (now.join() !== ids.join()) { /* a filtered view only reorders the playlists it shows, in the places they held */
      const slots = ids.map(x => S.meta.order.indexOf(x)).sort((a, b) => a - b), order = S.meta.order.slice(); slots.forEach((k, n) => (order[k] = now[n])); ids = now;
      S.meta.order = order; saveMeta().then(() => announce({ t: "meta" })).catch(() => toast("Couldn't save the new order.")); }
    if (S.ui.pendingRender) { S.ui.pendingRender = false; setTimeout(() => render(), 230); } };
  grid.addEventListener("pointerdown", e => { const el = e.target.closest && e.target.closest(".pl"); if (!el || (e.pointerType === "mouse" && e.button !== 0)) return;
    cancelPress(); press = { el, x: e.clientX, y: e.clientY, id: e.pointerId, last: e };
    press.timer = setTimeout(() => { const pr = press; press = null; if (!pr || !document.contains(pr.el)) return; if (!S.ui.homeEdit) homeEditing(true); lift(pr.el, pr.last); }, S.ui.homeEdit ? 200 : 450); });
  grid.addEventListener("contextmenu", e => { if (e.target.closest && e.target.closest(".pl")) e.preventDefault(); });
  grid.addEventListener("dragstart", e => e.preventDefault());
  grid.addEventListener("click", e => { const el = e.target.closest && e.target.closest(".pl"); if (!el) return; if (swallow || drag) { e.preventDefault(); return; }
    if (S.ui.homeEdit) { e.preventDefault(); playlistActions(el.dataset.id); } });
  /* moves and releases are followed on the whole page: the held card moves around in the list, and a mouse can leave the grid */
  homeG = {
    move: e => { if (press && e.pointerId === press.id) { press.last = e; if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 9) cancelPress(); return; } /* moving before the hold is up: a scroll */
      if (!drag) return; const p = at(e); drag.px = p.x; drag.py = p.y; drag.cy = e.clientY; place(); reflow(); },
    end: () => { cancelPress(); if (drag) drop(); } };
}
let homeG = null;
document.addEventListener("pointermove", e => homeG && homeG.move(e));
document.addEventListener("pointerup", () => homeG && homeG.end()); document.addEventListener("pointercancel", () => homeG && homeG.end());
/* while a playlist is held, the finger moves it instead of scrolling the page */
document.addEventListener("touchmove", e => { if (S.ui.dragging && e.cancelable) e.preventDefault(); }, { passive: false });
/* ending edit mode: Done, Escape, or a tap anywhere that isn't a playlist */
document.addEventListener("keydown", e => { if (e.key === "Escape" && S.ui.homeEdit && !sheetStack.length && S.route.v === "home") homeEditing(false); });
document.addEventListener("click", e => { if (!S.ui.homeEdit || S.route.v !== "home" || sheetStack.length) return; const t = e.target;
  if (t.closest && !t.closest(".pl, .editbar, #sheets, .sheetwrap, #player, #notes")) homeEditing(false); });
/* a playlist's cover, name and place, or delete it (from edit mode on the home screen) */
function playlistActions(id) {
  const pl = S.pls.get(id); if (!pl) return;
  sheet({ title: "Edit playlist", build: close => {
    const nm = h("input", { type: "text", maxlength: "100", value: pl.name, "aria-label": "Playlist name" });
    const saveName = () => { const v = nm.value.trim(); if (!v) return toast("Give it a name."); if (v === pl.name) return close(); close(); act(() => mutate(id, p => { p.name = v.slice(0, 100); Core.log(p, "rename"); }), "Renamed."); };
    nm.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); saveName(); } });
    const file = h("input", { type: "file", accept: "image/*", hidden: true, onchange: async e => { const f = e.target.files[0]; if (!f) return; close();
      try { const url = await shrink(f); await act(() => mutate(id, p => { p.artwork = url; Core.log(p, "artwork"); }), "Cover changed."); } catch { toast("Couldn't read that image."); } } });
    const pos = S.meta.order.indexOf(id), last = S.meta.order.length - 1;
    const move = d => { close(); const o = S.meta.order.slice(), j = pos + d; if (j < 0 || j > last) return; [o[pos], o[j]] = [o[j], o[pos]]; S.meta.order = o; saveMeta().catch(() => {}); render(); };
    return [h("div", { class: "pledit" }, h("div", { class: "pecov" }, mosaic(pl)), h("div", { class: "btns" },
        /* one cover button: pick an image, or (with one set) go back to the song covers */
        btn("Change cover", "sm", () => pl.artwork ? menuSheet("Cover", [["Choose an image", () => file.click(), { ic: "image" }], ["Use song covers", () => { close(); act(() => mutate(id, p => { p.artwork = null; Core.log(p, "artwork"); }), "Using song covers."); }, { ic: "undo" }]]) : file.click()), file)),
      h("div", { class: "field" }, h("label", { text: "Name" }), h("div", { class: "inl" }, nm, btn("Rename", "sm", saveName))),
      last > 0 ? h("div", { class: "btns" }, btn("Move earlier", "ghost sm", () => move(-1), { disabled: pos <= 0 ? true : null }), btn("Move later", "ghost sm", () => move(1), { disabled: pos >= last ? true : null })) : null,
      h("div", { class: "foot" }, btn("Delete playlist", "danger", () => { close(); deletePlaylist(id); }, { ic: "trash" }), btn("Close", "ghost", () => close()))];
  } });
}

/* ---------- engine picker (per playlist) ---------- */
function aiReady(p) { const pv = Engines.PROVIDERS[p]; return pv && !pv.wip && S.meta.ai[p] && S.meta.ai[p].key; }
function firstAi() { return ["gemini", "openrouter"].find(aiReady) || null; }
function defaultModel(p) { return "auto"; }
function aiCtx(eng) { const p = eng && eng.provider; const a = (p && S.meta.ai[p]) || {}; return { provider: p, model: (eng && eng.model) || "auto", key: a.key || null, models: a.models || [], memo: a.memo || {}, onMemo: memo => { if (S.meta.ai[p]) { S.meta.ai[p].memo = memo; saveMeta().catch(() => {}); } } }; }
function engineLabel(eng) { if (!eng || eng.mode !== "ai") return "Classic"; const p = Engines.PROVIDERS[eng.provider]; return `AI (${p ? p.label.replace(/ \(.*\)/, "") : "?"}, ${!eng.model || eng.model === "auto" ? "automatic model" : eng.model})`; }
const CLASSIC_NOTE = "No AI and no key. It finds songs through music databases and what real listeners play together, and learns from every approval and rejection.";
const CLASSIC_MORE = "It reads descriptions with built-in rules and knows over 2,000 genre names. It starts from a map of about 580 scenes and 11,000 artists, finds songs through Deezer and the listening habits of ListenBrainz users (similar artists for 98,000 artists and the 40 songs listeners love most alongside each of 224,000 songs come built in) and of Last.fm users if you add a Last.fm key in Settings, keeps to your genres with MusicBrainz, Wikidata and Discogs data, listens to song previews to tell the style of artists no database knows yet, checks energy, tempo, key and mood with ReccoBeats or the preview, and checks the language with LRCLIB lyrics. When you give it songs, it works out what they share (sound, what the lyrics are about, how graphic they are, explicit or not) and what varies among them, ranks picks on that, and says for each pick what it continues and where it differs. Searches ask Deezer, Apple Music and Spotify (if you connect it in Settings) at once and merge what each knows.";
function enginePicker(eng, onchange) {
  const box = h("div");
  const draw = () => {
    box.replaceChildren();
    box.append(h("div", { class: "seg", role: "group", "aria-label": "Recommendations by" },
      h("button", { type: "button", "aria-pressed": String(eng.mode !== "ai"), onclick: () => { eng.mode = "classic"; onchange(eng); draw(); } }, "Classic"),
      h("button", { type: "button", "aria-pressed": String(eng.mode === "ai"), onclick: () => { eng.mode = "ai"; if (!eng.provider) eng.provider = firstAi() || "gemini"; if (!eng.model) eng.model = defaultModel(eng.provider); onchange(eng); draw(); } }, "AI")));
    if (eng.mode !== "ai") { box.append(h("p", { class: "small", text: CLASSIC_NOTE }), h("details", { class: "lite" }, h("summary", { text: "How Classic works" }), h("p", { class: "small", text: CLASSIC_MORE }))); return; }
    const sel = h("select", { class: "selp", "aria-label": "AI service", onchange: e => { eng.provider = e.target.value; eng.model = defaultModel(eng.provider); onchange(eng); draw(); } });
    for (const [k, p] of Object.entries(Engines.PROVIDERS)) { const o = h("option", { value: k, text: p.label + (p.wip ? " (coming next)" : !aiReady(k) ? " (add a key in Settings)" : "") }); if (p.wip) o.disabled = true; if (k === eng.provider) o.selected = true; sel.append(o); }
    box.append(h("div", { class: "field" }, h("span", { class: "lbl", text: "AI service" }), sel));
    if (!aiReady(eng.provider)) { box.append(h("p", { class: "note" }, `${Engines.PROVIDERS[eng.provider].label} needs a free key first. `, h("a", { class: "lnk", href: "#/settings", text: "Add it in Settings" }))); return; }
    const models = S.meta.ai[eng.provider].models || [];
    const ms = h("select", { class: "selp", "aria-label": "Model", onchange: e => { eng.model = e.target.value; onchange(eng); } });
    const memo = S.meta.ai[eng.provider].memo || {};
    ms.append(h("option", { value: "auto", text: "Automatic" + (memo.model ? ` (lately ${memo.model})` : "") })); if (!eng.model || eng.model === "auto") ms.firstChild.selected = true;
    models.forEach(md => { const o = h("option", { value: md.id, text: md.name && md.name !== md.id ? `${md.name} (${md.id})` : md.id }); if (md.id === eng.model) o.selected = true; ms.append(o); });
    box.append(h("div", { class: "field" }, h("span", { class: "lbl", text: "Model" }), ms, h("span", { class: "small", text: "Automatic uses whichever of your models is answering, and switches if one gets busy or retired." })));
    box.append(h("p", { class: "small", text: "Every song the AI suggests is looked up in Deezer and Apple Music first. Anything that can't be found is left out and listed." }));
  };
  draw(); return box;
}

/* ---------- direction editor (creation + later edits) ---------- */
function emptyDir() { return { text: "", refs: [], artists: [], exclude: { artists: [], songs: [] }, form: { genres: [], keywords: [], notStyles: [], moods: [], energy: "", tempo: "", bpm: null, era: null, langs: [], notLangs: [], explicit: "any", versions: false, avoidHits: false, preferHits: false } }; }
async function loadGenres() { if (S.genres && S.genres.length) return S.genres; try { S.genres = await Catalog.Deezer.genres(); } catch { S.genres = []; } return S.genres; }
const LANGS = Object.entries(Catalog.LANG_NAMES);
function chipToggle(label, on, fn, cls = "") { return h("button", { class: "chip " + cls, type: "button", "aria-pressed": String(!!on), onclick: fn }, label); }
function segPick(label, opts, val, fn) { return h("div", { class: "field" }, h("span", { class: "lbl", text: label }), h("div", {}, h("div", { class: "seg", role: "group", "aria-label": label }, opts.map(([k, l]) => h("button", { type: "button", "aria-pressed": String(val === k), onclick: () => fn(k) }, l))))); }
function formEditor(form) {
  const box = h("div");
  const draw = () => {
    const focus = document.activeElement, index = [...box.querySelectorAll("button")].indexOf(focus);
    const group = focus?.closest('[role="group"]')?.getAttribute("aria-label");
    const opened = [...box.querySelectorAll("details")].map(el => el.open);
    const section = (label, i) => h("details", { class: "more", open: opened[i] ?? i === 0 }, h("summary", { text: label }));
    const ranges = section("Tempo and release years", 0), languages = section("Languages", 1), versions = section("Versions and explicit lyrics", 2);
    const summary = h("p", { class: "small filter-summary", "aria-live": "polite" });
    const update = () => {
      const list = [...(form.genres || []).map(g => g.name), ...form.keywords, ...form.notStyles.map(s => "No " + s), ...(form.moods || []),
        form.energy && form.energy + " energy", form.bpm ? form.bpm.join("–") + " BPM" : form.tempo, form.era?.join("–"),
        ...form.langs.map(k => Catalog.LANG_NAMES[k] || k), ...form.notLangs.map(k => "No " + (Catalog.LANG_NAMES[k] || k)),
        form.explicit !== "any" && form.explicit, form.versions && "Other versions allowed", form.gems ? "Gems" : form.avoidHits ? "Fewer hits" : form.preferHits && "Popular"];
      summary.textContent = list.filter(Boolean).join(" · ") || "No filters selected";
    };
    box.replaceChildren();
    const gl = h("div", { class: "chips wrapc", role: "group", "aria-label": "Genres" });
    if (!S.genres) { gl.append(h("span", { class: "small", text: "Loading genres…" })); loadGenres().then(draw); }
    else { const have = new Set((form.genres || []).map(g => g.name)); S.genres.forEach(g => gl.append(chipToggle(g.name, have.has(g.name), () => { form.genres = have.has(g.name) ? form.genres.filter(x => x.name !== g.name) : [...(form.genres || []), { id: g.id, name: g.name }]; draw(); })));
      (form.genres || []).filter(g => !g.id).forEach(g => gl.append(chipToggle(g.name + " ✕", true, () => { form.genres = form.genres.filter(x => x !== g); draw(); }))); }
    box.append(summary, h("div", { class: "field" }, h("span", { class: "lbl", text: "Genres" }), gl));
    form.keywords = form.keywords || [];
    box.append(namesEditor(form.keywords, "Styles and scenes (optional)", "e.g. lofi, amapiano, corridos tumbados", update));
    form.notStyles = form.notStyles || [];
    box.append(namesEditor(form.notStyles, "Styles to leave out (optional)", "e.g. edm, metal", update));
    const ml = h("div", { class: "chips wrapc", role: "group", "aria-label": "Moods" }); const mo = new Set(form.moods || []);
    Object.keys(Engines.MOODS).concat((form.moods || []).filter(m => !Engines.MOODS[m])).forEach(md => ml.append(chipToggle(md, mo.has(md), () => { form.moods = mo.has(md) ? form.moods.filter(x => x !== md) : [...(form.moods || []), md]; draw(); })));
    box.append(h("div", { class: "field" }, h("span", { class: "lbl", text: "Moods" }), ml));
    box.append(segPick("Energy", [["", "Any"], ["low", "Low"], ["medium", "Medium"], ["high", "High"]], form.energy || "", k => { form.energy = k; draw(); }));
    ranges.append(segPick("Tempo", [["", "Any"], ["slow", "Slow"], ["mid", "Mid"], ["fast", "Fast"]], form.bpm ? "" : form.tempo || "", k => { form.tempo = k; form.bpm = null; draw(); }));
    const b1 = h("input", { type: "number", min: "40", max: "220", inputmode: "numeric", placeholder: "From", "aria-label": "Lowest BPM", value: form.bpm ? form.bpm[0] : "" });
    const b2 = h("input", { type: "number", min: "40", max: "220", inputmode: "numeric", placeholder: "To", "aria-label": "Highest BPM", value: form.bpm ? form.bpm[1] : "" });
    const range = (a, b, key, label) => {
      const error = h("span", { role: "alert", class: "status" });
      function set() {
        const pair = [+(a.value || a.min), +(b.value || b.max)];
        form[key] = a.value || b.value ? pair : null;
        if (key === "bpm" && form.bpm) {
          form.tempo = "";
          ranges.querySelectorAll(".seg button").forEach((el, i) => el.setAttribute("aria-pressed", String(!i)));
        }
        const bad = [a, b].find(f => !f.validity.valid);
        error.textContent = bad ? `Enter whole numbers from ${a.min} to ${b.max}.` : pair[0] > pair[1] ? "The first value must be less than or equal to the second." : "";
        for (const f of [a, b]) f.setAttribute("aria-invalid", String(!!error.textContent));
        update();
        return error.textContent && (bad || a);
      }
      a.oninput = b.oninput = set;
      ranges.append(h("div", { class: "field" }, h("span", { class: "lbl", text: label }), h("div", { class: "inl" }, a, "to", b), error));
      return set;
    };
    const checkBpm = range(b1, b2, "bpm", "Exact BPM range (optional, strict)");
    const y1 = h("input", { type: "number", min: "1900", max: "2100", inputmode: "numeric", placeholder: "From", "aria-label": "From year", value: form.era ? form.era[0] : "" });
    const y2 = h("input", { type: "number", min: "1900", max: "2100", inputmode: "numeric", placeholder: "To", "aria-label": "To year", value: form.era ? form.era[1] : "" });
    const checkYears = range(y1, y2, "era", "Release years (optional)");
    box.validate = () => {
      const first = checkBpm(), second = checkYears(), bad = first || second;
      if (bad) { ranges.open = true; box.closest("details").open = true; bad.focus(); return false; }
      return true;
    };
    const ll = h("div", { class: "langgrid", role: "group", "aria-label": "Languages" });
    form.langs = form.langs || []; form.notLangs = form.notLangs || [];
    LANGS.forEach(([k, l]) => {
      const pick = h("select", { "aria-label": l }, ["Any", "Include", "Exclude"].map(t => h("option", { text: t })));
      pick.selectedIndex = form.langs.includes(k) ? 1 : form.notLangs.includes(k) ? 2 : 0;
      pick.onchange = () => {
        form.langs = form.langs.filter(x => x !== k); form.notLangs = form.notLangs.filter(x => x !== k);
        if (pick.selectedIndex === 1) form.langs.push(k);
        if (pick.selectedIndex === 2) form.notLangs.push(k);
        update();
      };
      ll.append(h("label", {}, l, pick));
    });
    languages.append(h("p", { class: "small", text: "Checked against lyrics when available. Instrumentals always pass." }), ll);
    versions.append(segPick("Explicit or clean", [["any", "Either"], ["clean", "Clean"], ["explicit", "Explicit"]], form.explicit || "any", k => { form.explicit = k; draw(); }));
    box.append(segPick("Popularity", [["", "Any"], ["avoid", "Fewer hits"], ["gems", "Gems"], ["prefer", "Popular"]], form.gems ? "gems" : form.avoidHits ? "avoid" : form.preferHits ? "prefer" : "", k => { form.avoidHits = k === "avoid" || k === "gems"; form.gems = k === "gems"; form.preferHits = k === "prefer"; draw(); }));
    const v1 = h("input", { type: "checkbox" }); v1.checked = !!form.versions; v1.onchange = () => { form.versions = v1.checked; update(); };
    versions.append(h("label", { class: "chk" }, v1, "Remixes, live, sped-up and acoustic versions are OK"));
    box.append(ranges, languages, versions);
    update();
    if (index >= 0) {
      const controls = [...box.querySelectorAll("button")];
      const same = controls.find(b => b.textContent === focus.textContent && b.closest('[role="group"]')?.getAttribute("aria-label") === group);
      (same || controls[index])?.focus({ preventScroll: true });
    }
  };
  draw(); return box;
}
function namesEditor(list, label, placeholder, onchange) {
  const box = h("div", { class: "field" });
  const draw = () => {
    box.replaceChildren(h("span", { class: "lbl", text: label }));
    const chips = h("div", { class: "chips wrapc" }); list.forEach((n, i) => { const c = h("button", { class: "chip", type: "button", "aria-label": "Remove " + n, onclick: () => { list.splice(i, 1); if (onchange) onchange(); draw(); } }, n); const x = h("span", { class: "x" }); x.innerHTML = I("x"); c.append(x); chips.append(c); });
    const inp = h("input", { type: "text", placeholder, "aria-label": label, maxlength: "80" });
    const add = () => { const v = inp.value.trim(); if (v && !list.some(x => Core.norm(x) === Core.norm(v))) { list.push(v); if (onchange) onchange(); } inp.value = ""; draw(); box.querySelector("input").focus(); };
    inp.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); add(); } });
    if (list.length) box.append(chips); box.append(h("div", { class: "inl" }, inp, btn("Add", "ghost sm", add)));
  };
  draw(); return box;
}
/* "Never suggest" editor. A ban is a real artist picked from Deezer, MusicBrainz and Apple Music, so
   other artists who share the name stay allowed. Typing alone adds nothing. */
const andList = a => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]);
function banEditor(list, o = {}) {
  const box = h("div", { class: "field bans" }); let res = null, more = false, msg = "", busy = false, replacing = null;
  const save = () => { if (o.onchange) o.onchange(); };
  const inp = h("input", { type: "search", placeholder: "Artist name", "aria-label": (o.label || "Never suggest") + ": artist name", maxlength: "80", enterkeyhint: "search" });
  const st = h("p", { class: "small", role: "status", "aria-live": "polite" });
  const ava = (pic, name, key) => h("div", { class: "ava" }, pic ? h("img", { src: pic, alt: "", referrerpolicy: "no-referrer" }) : placeholder({ id: key, t: name }));
  const go = async () => {
    const q = inp.value.trim(); if (!q || busy) return; busy = true; res = null; more = false; msg = ""; draw(); st.textContent = "Looking on Deezer, MusicBrainz and Apple Music…";
    try { res = await Artists.find(q, { say: t => { st.textContent = t; } }); } catch { res = { groups: [], failed: ["Deezer", "MusicBrainz", "Apple Music"] }; }
    res.q = q; busy = false; draw(); const first = box.querySelector(".res.found button"); if (first) first.focus({ preventScroll: true });
  };
  const pick = g => {
    const e = Artists.toEntry(g);
    if (replacing) { const j = list.indexOf(replacing); if (j >= 0) list.splice(j, 1); replacing = null; }
    const others = res.groups.filter(x => x.exact && x !== g).length;
    if (!Artists.add(list, e)) msg = `${g.name} is already on this list.`;
    else msg = `${g.name} won't be suggested.` + (others ? ` ${others === 1 ? "1 other artist" : others + " other artists"} with the same name can still be suggested.` : "");
    res = null; inp.value = ""; save(); draw();
  };
  const draw = () => {
    box.replaceChildren(h("span", { class: "lbl", text: o.label || "Never suggest" }));
    list.forEach((e0, i) => { const e = Artists.entry(e0); if (!e) return; const src = Artists.sourcesOf(e);
      const sub = e.plain ? `Not matched to an artist yet, so only songs credited to exactly “${e.name}” are skipped.` : [e.about, src.length ? (src.length > 1 ? "Same artist on " : "On ") + andList(src) : ""].filter(Boolean).join(". ");
      box.append(h("div", { class: "res ban" + (e.plain ? " loose" : "") }, ava(e.pic, e.name, "b" + i + e.name), h("div", {}, h("div", { class: "t", text: e.name }), h("div", { class: "m", text: sub }),
        ), (() => {
          const rm = () => { const j = list.indexOf(e0); if (j >= 0) list.splice(j, 1); if (replacing === e0) replacing = null; msg = `${e.name} can be suggested again.`; save(); draw(); };
          /* one button: remove it, or (a name not matched to an artist yet) choose which artist is meant */
          return e.plain ? moreBtn("Options for " + e.name, e.name, [["Choose the artist", () => { replacing = e0; inp.value = e.name; go(); }, { ic: "search", hint: "So only that artist is skipped" }], ["Remove", rm, { ic: "x", danger: true }]])
            : ibtn("x", "Remove " + e.name, rm); })()));
    });
    if (!list.length) box.append(h("p", { class: "small", text: o.empty || "No artists yet." }));
    inp.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); go(); } };
    box.append(h("div", { class: "inl" }, inp, btn(busy ? "Looking…" : "Find", "ghost sm", go, busy ? { disabled: true } : undefined)));
    st.textContent = busy ? st.textContent : msg; box.append(st);
    if (!res) return;
    /* Wikidata only links artists across services; what matters to say is which of the three searches failed */
    const ex = res.groups.filter(g => g.exact), q = res.q, failed = (res.failed || []).filter(x => x !== "Wikidata");
    let head;
    if (failed.length >= 3 && !res.groups.length) head = "Couldn't reach Deezer, MusicBrainz or Apple Music. Check your connection and try again. Nothing was added.";
    else if (!res.groups.length) head = `No artist called “${q}” on Deezer, MusicBrainz or Apple Music. Nothing was added.`;
    else if (!ex.length) head = `No artist is called exactly “${q}”. Closest names, most-followed first. Nothing is added until you pick one.`;
    else head = "Most-followed first. Pick the artist you mean; nothing is added until you do." + (ex.length > 1 ? ` ${ex.length} different artists are called “${q}”, and the others stay allowed.` : "");
    if (failed.length && failed.length < 3) head += ` ${andList(failed)} didn't answer, so some artists may be missing.`;
    box.append(h("p", { class: "small hint", text: head }));
    const shown = more ? res.groups : res.groups.slice(0, 5);
    shown.forEach((g, i) => { const on = list.some(x => Artists.isLinked(x) && Artists.same(x, g));
      const meta = [g.about, g.fans ? `${Artists.fmtFans(g.fans)} fans on Deezer` : "", g.genre].filter(Boolean).join(" · ");
      const src = g.sources.length ? (g.sources.length > 1 ? "Same artist on " : "Only on ") + andList(g.sources) + (g.dupes ? ` (includes ${g.dupes === 1 ? "a second Deezer profile" : g.dupes + " more Deezer profiles"})` : "") : "";
      box.append(h("div", { class: "res found" }, ava(g.pic, g.name, "g" + i + g.name), h("div", {}, h("div", { class: "t", text: g.name }), meta ? h("div", { class: "m", text: meta }) : null, h("div", { class: "m", text: src }),
        h("div", { class: "pick" }, btn(on ? "✓ On the list" : "Never suggest", on ? "on" : "ghost", on ? () => {} : () => pick(g))))));
    });
    box.append(h("div", { class: "btns" }, !more && res.groups.length > 5 ? btn(`Show ${res.groups.length - 5} more`, "ghost sm", () => { more = true; draw(); }) : null, btn("Cancel", "ghost sm", () => { res = null; replacing = null; inp.value = ""; draw(); })));
  };
  /* bans saved from one service (a description, a Deezer result): add their other IDs in the background, once per visit */
  for (const e0 of list.slice()) { const e = Artists.entry(e0); const k = e && e.dz.join(",");
    if (!e || e.plain || e.mb || banEditor.tried.has(k)) continue; banEditor.tried.add(k);
    Artists.complete(e0).then(full => { const j = list.indexOf(e0); if (j < 0 || !full || typeof full !== "object" || !full.mb) return; list[j] = full; save(); draw(); }).catch(() => {}); }
  box.redraw = draw; draw(); return box;
}
banEditor.tried = new Set();
/* Read a description with the playlist's engine (Classic reader or AI) and merge it into the editor state. */
async function readInto(st, engine, say) {
  const text = (st.dir.text || "").trim(); if (!text) throw new Core.OpError("EMPTY", "Write a description first.");
  let j;
  if (engine && engine.mode === "ai") { if (!aiReady(engine.provider)) throw new Core.OpError("AI_KEY", "Add an AI key in Settings, or switch to Classic."); say("Reading it with " + Engines.PROVIDERS[engine.provider].label.replace(/ \(.*\)/, "") + "…"); j = await Engines.AI.interpret({ ai: aiCtx(engine), say }, text); }
  else { say("Reading it…"); j = Reader.read(text); }
  const r = await Engines.applyReading(j, st, { genres: await loadGenres(), say, keep: t => { if (!S.tr.has(t.id)) S.tmp.set(t.id, t); } });
  if (j.name && st.setName) st.setName(String(j.name).slice(0, 100));
  return r;
}
/* st: {dir, must:[ids], mustLocked:[ids]} — mode: "A" | "B" | "edit"; o.engine decides who reads the description */
function catalogGap(found) {
  const x = found.unresolved?.[0];
  return x ? `Spotify found “${x.t}” by ${artistsOf(x.a)}, but MIXER couldn't verify that recording in the other catalogs. Try again later or search by artist.` : "";
}
function dirEditor(st, mode, o = {}) {
  if (mode === "edit" && st._readText == null) st._readText = st.dir.text || "";
  const nextRequest = () => (st._seq = (st._seq || 0) + 1);
  const root = h("div");
  const draw = () => {
    root.replaceChildren(); const d = st.dir;
    const ta = h("textarea", { maxlength: "4000", "aria-label": "Description", placeholder: "Genres, moods, rhythm or BPM, energy, years, languages, artists or songs it should sound like, anything it must include or never include…" }); ta.value = d.text || ""; const stale = () => st._readText != null && d.text.trim() !== st._readText.trim();
    const keep = btn("Keep my filters", "ghost sm", () => { st._readText = d.text; st._read = null; st._manual = true; st._msg = ""; draw(); });
    const warn = () => {
      keep.hidden = !stale();
      stat.textContent = stale() ? "Description changed. Read it again or keep the current filters." : st._msg || "";
      if (desc.querySelector(".read")) desc.querySelector(".read").hidden = stale();
    };
    ta.oninput = () => { d.text = ta.value; warn(); };
    let editor;
    st.validate = () => {
      if (st._reading) return false;
      if (stale()) { warn(); if (ta.closest("details")) ta.closest("details").open = true; readBtn.focus(); return false; }
      return !editor || editor.validate();
    };
    const stat = h("p", { class: "status", "aria-live": "polite", text: st._msg || "" });
    const readBtn = btn(st._read ? "Read it again" : mode === "B" ? "Read my description" : "Read it", st._read || mode !== "B" ? "ghost" : "red", async () => {
      st._reading = ta.disabled = readBtn.disabled = true; root.inert = true; try { const r = await readInto(st, o.engine && o.engine(), t => (stat.textContent = t)); st._read = r; st._readText = d.text; st._msg = ""; } catch (e) { st._msg = e.message || "Couldn't read it. Try again."; } st._reading = root.inert = false; draw(); if (o.onchange) o.onchange(); }, { ic: "spark" });
    const desc = h("div", {}, h("div", { class: "field" }, h("label", { text: mode === "B" ? "Describe the playlist" : "Creative direction (optional)" }), ta), h("div", { class: "btns" }, readBtn, keep), stat);
    if (st._read) desc.append(h("div", { class: "read" }, h("h3", { text: "How it was read" }), st._read.summary ? h("p", { text: st._read.summary }) : null,
      st._read.missing.length ? h("p", { class: "small", text: "Couldn't find these in the catalog, so they're left out: " + st._read.missing.join("; ") }) : null,
      (st._read.unchecked || []).length ? h("p", { class: "small", text: "Couldn't reach the catalog to check these, so they aren't added yet: " + st._read.unchecked.join("; ") + ". Check your connection and tap Read it again." }) : null,
      h("p", { class: "small", text: "Everything below was filled in from it. Change anything that's off." })));
    warn();
    if (mode === "A") root.append(h("details", { class: "more", open: d.text ? true : null }, h("summary", { text: "Add a creative direction (optional)" }), desc)); else root.append(desc);
    if (mode === "B" && !st._read && !st._manual) { root.append(h("p", { class: "small" }, "Prefer picking things yourself? ", h("button", { class: "lnk", type: "button", text: "Use the form instead", onclick: () => { st._manual = true; draw(); } }))); return; }
    const picks = h("div"), res = h("div");
    /* the picks below and the ✓ marks on the search results show the same choices: every change redraws both */
    const sync = () => { drawPicks(); drawRes(); };
    const drop = id => { d.refs = d.refs.filter(x => x !== id); st.must = st.must.filter(x => x !== id); d.exclude.songs = d.exclude.songs.filter(x => x !== id); };
    const drawPicks = () => {
      picks.replaceChildren();
      const sec = (title, ids, acts, empty) => { if (!ids.length && !empty) return; picks.append(h("h3", { class: "sub2", text: `${title} (${ids.length})` })); if (!ids.length) picks.append(h("p", { class: "small", text: empty }));
        const box = h("div"); rowsInto(box, ids.map(getTrack).filter(Boolean), "pick:" + title, t => ({ acts: acts(t) })); picks.append(box); };
      const off = t => ["Take it off", () => { drop(t.id); sync(); }, { ic: "x", danger: true }];
      sec("Sounds like", d.refs, t => [moreBtn("Options for " + t.t, t.t, [["Must include instead", () => { drop(t.id); st.must.push(t.id); sync(); }, { ic: "check", hint: "Goes straight onto the playlist" }], off(t)])],
        mode === "A" ? "Songs that show the sound you want. They only go on the playlist if you approve them later." : null);
      sec("Must include", st.must, t => [moreBtn("Options for " + t.t, t.t, [["Just a reference instead", () => { drop(t.id); d.refs.push(t.id); sync(); }, { ic: "spark", hint: "Shows the sound; goes on the playlist only if you approve it" }], off(t)])],
        mode === "A" ? "Songs that go straight onto the playlist." : null);
      if ((st.mustLocked || []).length) sec("Already must-include", st.mustLocked, t => [ibtn("x", "Unmark " + t.t + " as must-include", () => { st.mustLocked = st.mustLocked.filter(x => x !== t.id); (st.unmust = st.unmust || []).push(t.id); sync(); })], null);
      if (d.artists.length) { picks.append(h("h3", { class: "sub2", text: `Artists it should sound like (${d.artists.length})` })); picks.append(h("div", { class: "chips wrapc" }, d.artists.map(a => { const c = h("button", { class: "chip", type: "button", "aria-label": "Remove " + a.name, onclick: () => { d.artists = d.artists.filter(x => x !== a); sync(); } }, a.name); const x = h("span", { class: "x" }); x.innerHTML = I("x"); c.append(x); return c; }))); }
      sec("Never include", d.exclude.songs, t => [ibtn("x", "Take " + t.t + " off Never include", () => { drop(t.id); sync(); })], null);
      if (o.onchange) o.onchange();
    };
    const exBox = banEditor(d.exclude.artists, { label: "Never suggest these artists here", empty: "None. Artists in Settings → Never suggest are left out of every playlist.", onchange: () => drawRes() });
    const drawRes = () => {
      res.replaceChildren(); const r = st._res; if (!r) return;
      if (r.msg) res.append(h("p", { class: "small", text: r.msg }));
      (r.artists || []).forEach(a => { const on = d.artists.some(x => x.id === a.id); const exE = { name: a.name, dz: [a.id], pic: a.pic }; const ex = d.exclude.artists.some(x => Artists.isLinked(x) && Artists.same(x, exE));
        res.append(h("div", { class: "res pickrow" }, h("div", { class: "ava" }, a.pic ? h("img", { src: a.pic, alt: "", referrerpolicy: "no-referrer" }) : placeholder({ id: "a" + a.id, t: a.name })),
          h("div", {}, h("div", { class: "t", text: a.name }), h("div", { class: "m", text: "Artist" + (a.fans ? ` · ${Artists.fmtFans(a.fans)} fans` : "") }))));
        const like = () => { if (on) d.artists = d.artists.filter(x => x.id !== a.id); else d.artists.push({ id: a.id, name: a.name }); drawPicks(); drawRes(); };
        const never = () => { const L = d.exclude.artists;
          if (ex) { const j = L.findIndex(x => Artists.same(x, exE)); if (j >= 0) L.splice(j, 1); }
          else { Artists.add(L, exE); /* add this artist's Apple Music and MusicBrainz IDs, and duplicate Deezer profiles, in the background */
            Artists.complete(exE).then(full => { const j = L.findIndex(x => Artists.same(x, exE)); if (j >= 0 && full && typeof full === "object") { L[j] = full; exBox.redraw(); } }).catch(() => {}); }
          exBox.redraw(); drawRes(); };
        /* one button: what to do with this artist */
        res.lastChild.append(h("div", {}, btn(on ? "✓ Sounds like" : ex ? "✓ Never suggest" : "Add", on || ex ? "sm on" : "ghost sm", () => menuSheet(a.name, [
          [on ? "Don't use as a reference" : "Sounds like", like, { ic: on ? "x" : "spark", hint: on ? null : "Songs should sound like this artist" }],
          [ex ? "Allow again" : "Never suggest", never, { ic: ex ? "undo" : "x", hint: ex ? null : "Not in this playlist, as lead or featured", danger: !ex }]]), on || ex ? {} : { ic: "plus" })));
      });
      Q["search"] = (r.tracks || []).map(t => t.id);
      (r.tracks || []).forEach(t => { const cur = d.refs.includes(t.id) ? "ref" : st.must.includes(t.id) || (st.mustLocked || []).includes(t.id) ? "must" : d.exclude.songs.includes(t.id) ? "ex" : "";
        const set = k => async e => { const b = e && e.currentTarget; if (b && k !== cur && k !== "ex") { b.disabled = true; b.textContent = "Adding…"; } /* looking up the song's details takes a moment */
          drop(t.id);
          /* a song already must-include on this playlist: choosing anything else (or tapping ✓ again) unmarks it */
          if ((st.mustLocked || []).includes(t.id)) { st.mustLocked = st.mustLocked.filter(x => x !== t.id); (st.unmust = st.unmust || []).push(t.id); }
          if (k !== cur) { if (k !== "ex") { try { const full = await Catalog.complete(t); S.tmp.set(full.id, full); } catch { /* the song is usable as is; its details fill in later */ } }
            drop(t.id); if (k === "must" && (st.unmust || []).includes(t.id)) { st.unmust = st.unmust.filter(x => x !== t.id); st.mustLocked.push(t.id); } /* it was must-include already: just keep it */
            else (k === "ref" ? d.refs : k === "must" ? st.must : d.exclude.songs).push(t.id); } sync(); };
        const cv = coverBtn(t, "search"), LB = { ref: "Sounds like", must: "Must include", ex: "Never include" };
        /* one button per song: what to do with it, chosen from a short list */
        const one = btn(cur ? "✓ " + LB[cur] : "Add", cur ? "sm on" : "ghost sm", () => menuSheet(t.t, [
          ["Sounds like", () => set("ref")({ currentTarget: one }), { ic: cur === "ref" ? "check" : "spark", hint: "Shows the sound you want; it goes on the playlist only if you approve it later" }],
          ["Must include", () => set("must")({ currentTarget: one }), { ic: cur === "must" ? "check" : "plus", hint: "Goes straight onto the playlist" }],
          ["Never include", () => set("ex")({ currentTarget: one }), { ic: cur === "ex" ? "check" : "x", hint: "Never suggested for this playlist" }],
          cur ? ["Take it off", () => set(cur)({ currentTarget: one }), { ic: "undo", danger: true }] : null]), cur ? {} : { ic: "plus" });
        res.append(h("div", { class: "res pickrow", "data-k": t.id }, cv, h("div", {}, h("div", { class: "t", text: t.t }), h("div", { class: "m", text: artistsOf(t.a) + (t.exp ? ` · ${t.exp === "explicit" ? "Explicit" : "Clean"}` : "") })), one)); });
    };
    const inp = h("input", { type: "search", enterkeyhint: "search", autocomplete: "off", placeholder: "Search a song or an artist", "aria-label": "Search songs and artists", value: st._q || "" });
    inp.oninput = () => { nextRequest(); st._q = inp.value; st._res = null; drawRes(); };
    const srch = async () => { const request = nextRequest(), q = inp.value.trim(); st._q = q; if (!q) return; st._res = { msg: "Searching…" }; drawRes();
      /* Deezer, Apple Music and Spotify (when connected) at once, merged into one list of songs */
      let tracks = [], artists = [], msg = "", down = false; try { const found = await Catalog.searchAll(q, 15); tracks = found.tracks; msg = catalogGap(found); } catch { down = true; }
      /* karaoke, instrumental, sped-up and similar versions only when the search asks for one */
      if (request !== st._seq) return;
      const want = Core.versionTags(q, true); tracks = tracks.filter(t => Core.versionTags(t.t).filter(v => /karaoke|instrumental|sped up|slowed|8d|extended|cover|a cappella/.test(v)).every(v => want.includes(v)));
      /* and not the acts that only re-record other people's hits (karaoke makers, lullaby and 8-bit tributes), unless named */
      const TRIB = /\b(karaoke|kar vogue|express groove|8-?bit|rockabye baby|twinkle twinkle|lullaby|lullabies|tribute|vitamin string quartet|piano covers?|instrumental (versions|hits)|the hit crew|party hit kings)\b/i;
      if (!TRIB.test(q)) tracks = tracks.filter(t => !TRIB.test(t.a));
      try { artists = await Artists.quick(q, tracks, 3); } catch {}
      if (request !== st._seq) return;
      if (!tracks.length && !artists.length && down) msg = "Couldn't reach any music catalog. Check your connection and try again.";
      tracks = Artists.songOrder(q, tracks); tracks.forEach(t => { if (!S.tr.has(t.id)) S.tmp.set(t.id, t); });
      st._res = { tracks, artists: artists.slice(0, 3), msg: msg || (!tracks.length && !artists.length ? "Nothing found. Try other words." : "") }; drawRes(); };
    /* the user's own Spotify songs as a list to pick from, each found on Deezer by its ISRC (for its sample and catalog data) */
    const mine = async (what, label) => { const request = nextRequest(); st._q = ""; inp.value = ""; st._res = { msg: `Loading your ${label} from Spotify…` }; drawRes();
      let sp = []; try { sp = await Spotify[what](); } catch (e) { if (request !== st._seq) return; st._res = { msg: e.status === 403 ? "Spotify refused. Your account must be on the app's user list in the Spotify dashboard." : "Couldn't load them from Spotify. Try again, or connect again in Settings." }; return drawRes(); }
      const got = await Promise.all(sp.map(async x => { const d = x.isrc ? await Catalog.Deezer.byIsrc(x.isrc).catch(() => null) : null; return d && Spotify.attach(d, x); }));
      if (request !== st._seq) return;
      const tracks = got.filter(Boolean); tracks.forEach(t => { if (!S.tr.has(t.id)) S.tmp.set(t.id, t); }); const miss = sp.length - tracks.length;
      st._res = { tracks, artists: [], msg: !sp.length ? "Nothing there yet on your Spotify." : `Your ${label} on Spotify` + (miss ? ` (${plural(miss, "song")} not on Deezer left out)` : "") + "." }; drawRes(); };
    const spRow = Spotify.ready() ? h("div", { class: "chips wrapc spmine", role: "group", "aria-label": "Your Spotify songs" }, h("span", { class: "small", text: "From your Spotify:" }),
      [["top", "top songs"], ["saved", "saved songs"], ["recent", "recently played"]].map(([k, l]) => h("button", { class: "chip", type: "button", text: l[0].toUpperCase() + l.slice(1), onclick: () => mine(k, l) }))) : null;
    root.append(h("form", { class: "field", role: "search", onsubmit: e => { e.preventDefault(); srch(); } }, h("label", { text: mode === "A" ? "Find artists and songs" : "Add songs or artists" }), h("div", { class: "inl" }, inp, btn("Search", "", null, { type: "submit", ic: "search" }))), spRow || "", res, picks);
    const det = h("details", { class: "more" }, h("summary", { text: mode === "A" ? "Genres, mood, rhythm, years and languages (optional)" : "Genres, mood, rhythm, years and languages" }), editor = formEditor(d.form), exBox);
    if (mode !== "A" || st._read) det.open = true; root.append(det);
    drawPicks(); drawRes();
  };
  draw(); return root;
}

/* ---------- create (Section 5) ---------- */
function vNew(v) {
  const D = S.create || (S.create = { step: "method", method: null, name: "", capacity: 50, engine: { mode: firstAi() ? "ai" : "classic", provider: firstAi(), model: firstAi() ? defaultModel(firstAi()) : null }, st: { dir: emptyDir(), must: [] }, busy: false, msg: "" });
  D.st.setName = n => { if (!D.name) D.name = n; };
  setTop("New playlist", h("span", { text: D.step === "method" ? "Step 1 of 2" : "Step 2 of 2" }), "#/");
  const m = h("main", { class: "wrap" }); v.append(m);
  if (D.step === "method") {
    m.append(h("h2", { class: "sec", text: "How do you want to start?" }));
    m.append(h("div", { class: "opts" },
      h("button", { class: "optc", type: "button", onclick: () => { D.method = "A"; D.step = "build"; render(); } }, h("b", { text: "From artists and songs" }), h("span", { text: "Search and pick artists or songs that show the sound. Mark any song as must-include." })),
      h("button", { class: "optc", type: "button", onclick: () => { D.method = "B"; D.step = "build"; render(); } }, h("b", { text: "Describe it" }), h("span", { text: "Write what you want in your own words. Classic or AI reads it, and you check what it understood before creating." }))));
    return;
  }
  m.append(h("div", { class: "btns" }, h("button", { class: "lnk", type: "button", text: "Change how to start", onclick: () => { D.step = "method"; render(); } })));
  const name = h("input", { type: "text", maxlength: "100", placeholder: "Playlist name", "aria-label": "Playlist name", value: D.name, oninput: e => (D.name = e.target.value) });
  const cap = h("select", { "aria-label": "Capacity", onchange: e => (D.capacity = +e.target.value) }); Core.capacityOptions().forEach(c => { const o = h("option", { value: c, text: `${c} songs` }); if (c === D.capacity) o.selected = true; cap.append(o); });
  m.append(h("div", { class: "card" }, h("div", { class: "field", style: "margin-top:0" }, h("label", { text: "Name" }), name),
    h("div", { class: "field" }, h("label", { text: "Capacity" }), cap, h("span", { class: "small", text: "The most songs it can hold. It's a ceiling, not a goal: you decide when it's done." })),
    h("div", { class: "field", style: "margin-bottom:0" }, h("span", { class: "lbl", text: "Recommendations by" }), enginePicker(D.engine, () => render()))));
  m.append(h("h2", { class: "sec", text: D.method === "A" ? "Artists and songs" : "Describe it" }));
  /* describing it: the create button waits until the description has been read (or the form is in use), so there's one next step at a time */
  const waiting = () => D.method === "B" && !D.st._read && !D.st._manual;
  const cta = h("div", { class: "btns", hidden: waiting() ? true : null }, btn(D.busy ? "Creating…" : "Create and find songs", "red", () => createFromDraft(D), { ic: "spark", disabled: D.busy ? true : null }));
  m.append(dirEditor(D.st, D.method, { engine: () => D.engine, onchange: () => { const n = $('input[aria-label="Playlist name"]'); if (n && D.name && !n.value) n.value = D.name; cta.hidden = waiting(); } }));
  m.append(h("p", { class: "status", "aria-live": "polite", text: D.msg || "" }));
  m.append(cta);
}
/* Classic can start from any of these: songs, artists, genres, styles, moods, or the years, language, energy or tempo asked for */
function hasSeeds(st) { const d = st.dir, f = d.form || {}; return d.refs.length || st.must.length || d.artists.length || (f.genres || []).some(g => g.id) || (f.moods || []).length || (f.keywords || []).length
  || (Array.isArray(f.era) && f.era[0]) || (f.langs || []).length === 1 || f.energy || f.tempo || (Array.isArray(f.bpm) && f.bpm[0]) || f.crowd || f.gems; }
async function createFromDraft(D) {
  if (D.busy || !D.st.validate()) return;
  const st = D.st, d = st.dir; const name = D.name.trim(); if (!name) { D.msg = "Give the playlist a name."; return render(); }
  if (D.method === "A" && !d.refs.length && !st.must.length && !d.artists.length) { D.msg = "Pick at least one artist or song."; return render(); }
  if (D.method === "B" && !st._read && !hasSeeds(st)) { D.msg = d.text.trim() ? "Tap “Read my description” first so you can check what it understood." : "Write a description, or use the form instead."; return render(); }
  if (D.engine.mode !== "ai" && !hasSeeds(st)) { D.msg = "Add a genre, mood, style, artist, song, years or a language so Classic has a starting point."; return render(); }
  if (D.engine.mode === "ai" && !aiReady(D.engine.provider)) { D.msg = "Add an AI key in Settings, or switch to Classic."; return render(); }
  if (st.must.length > D.capacity) { D.msg = `You picked ${st.must.length} must-include songs but the capacity is ${D.capacity}. Raise the capacity or unmark some.`; return render(); }
  D.busy = true; D.msg = "Creating…"; render();
  try {
    const ids = [...d.refs, ...st.must, ...d.exclude.songs]; const tracks = [];
    for (const id of ids) { let t = getTrack(id); if (t && !d.exclude.songs.includes(id)) t = await Catalog.complete(t); if (t) tracks.push(t); }
    tracks.forEach(t => S.tmp.set(t.id, t));
    const eng = D.engine.mode === "ai" ? { mode: "ai", provider: D.engine.provider, model: D.engine.model || defaultModel(D.engine.provider) } : { mode: "classic" };
    const pl = Core.createPlaylist({ name, method: D.method === "A" ? "ARTISTS_AND_SONGS" : "NATURAL_LANGUAGE", direction: clone(d), capacity: D.capacity, engine: eng });
    Core.addMandatory(pl, st.must, getTrack); Core.validate(pl);
    S.meta.order.unshift(pl.id); /* saved with the playlist, in one transaction, through the merging save */
    try { await saveMeta([{ store: "kv", key: "pl:" + pl.id, value: pl }, ...tracks.map(t => ({ store: "tracks", value: slimTrack(t) }))]); }
    catch (e) { const i = S.meta.order.indexOf(pl.id); if (i >= 0) S.meta.order.splice(i, 1); throw e; }
    tracks.forEach(t => { S.tr.set(t.id, t); S.tmp.delete(t.id); }); S.pls.set(pl.id, pl); S.create = null; announce({ t: "pl", id: pl.id });
    go("#/p/" + encodeURIComponent(pl.id) + "/recs"); startJob(pl.id, "initial");
  } catch (e) { D.busy = false; D.msg = e.message || "Couldn't create it. Nothing was saved."; render(); }
}

/* ---------- playlist workspace (Section 9) ---------- */
/* how full the playlist is (the tabs below already count recommendations and rejected songs) */
function vPlaylist(v, r) {
  const pl = S.pls.get(r.id);
  if (!pl) { setTop("Not found", null, "#/"); v.append(h("main", { class: "wrap" }, h("p", { class: "empty", text: "This playlist doesn't exist anymore." }), btn("Back to playlists", "", () => go("#/")))); return; }
  setTop(pl.name, headSub(pl), "#/");
  const m = h("main", { class: "wrap" }); v.append(m); const c = Core.counts(pl), job = S.jobs.get(pl.id), rep = S.reports.get(pl.id);
  /* the occasional ones (status, export, Spotify) tucked into one "⋯" in the summary's corner */
  const moreB = ibtn("more", "More for this playlist", () => menuSheet(pl.name, [
    pl.status === "COMPLETED" ? ["Reopen curation", () => act(() => mutate(pl.id, p => Core.setStatus(p, "IN_PROGRESS")), "Back to In progress. Nothing else changed."), { ic: "undo" }]
      : ["Mark as completed", () => act(() => mutate(pl.id, p => Core.setStatus(p, "COMPLETED")), "Marked as completed. Everything stays editable."), { ic: "done" }],
    [spSaved(pl.id) ? "Update on Spotify" : "Save to Spotify", () => saveToSpotify(S.pls.get(pl.id)), { ic: "open" }],
    rep && !rep.err ? ["Last run", () => sheet({ title: "Last run", build: () => [h("p", { text: rep.text }), rep.action] }), { ic: "spark" }] : null,
    ["Export CSV", () => exportCsv(pl), { ic: "dl", hint: "A file with the songs in order" }]]), "cardmore");
  m.classList.add("playlist");
  const summary = dirSummary(pl) || "No direction yet";
  m.append(h("div", { class: "card plsum" },
    h("p", { class: "lede dirsum", title: summary, text: summary }),
    h("a", { class: "lnk editdir", href: `#/p/${encodeURIComponent(pl.id)}/settings`, text: "Edit direction" }), moreB));
  if (job) { const s = h("div", { class: "job", role: "status" }, h("span", { class: "spin", "aria-hidden": "true" }), h("p", { id: "jobmsg", text: job.stop ? "Stopping…" : job.kind === "fill" ? "Filling playlist…" : "Finding songs…" })); s.append(btn("Stop", "sm", () => { job.stop = true; const e = $("#jobmsg"); if (e) e.textContent = "Stopping…"; })); m.append(s); }
  // Keep diagnostics in More. Reserve inline notes for user actions and failures.
  for (const reports of [spotifyReports, S.reports]) {
    const note = reports.get(pl.id);
    if (!note || (reports === S.reports && !note.err)) continue;
    m.append(h("div", { class: "note jobreport" + (note.err ? " err" : ""), role: "status" },
      h("span", { class: note.busy ? "sp-progress" : "", text: note.text }), " ", note.action, " ",
      note.busy ? null : h("button", { class: "lnk", type: "button", text: "Dismiss", onclick: () => { reports.delete(pl.id); render(); } })));
  }

  const base = `#/p/${encodeURIComponent(pl.id)}/`;
  const tab = (k, label, n) => { const a = h("a", { class: "tab", role: "tab", href: base + k, "aria-selected": String(r.tab === k), "aria-label": n != null ? `${label}, ${n}` : label }); if (k === "settings") a.innerHTML = I("tune"); else {
    a.append(h("b", { text: n }), h("span", { text: label }));
    if (k === "recs") a.append(h("span", { class: "short-tab", text: "For you" }));
  } return a; };
  m.append(h("div", { class: "tabsbar" }, h("div", { class: "tabs", role: "tablist", "aria-label": "Playlist sections" }, tab("playlist", "Playlist", c.approved), tab("recs", "Recommendations", c.pending), tab("rejected", "Rejected", c.rejected), tab("settings", "Playlist settings", null))));
  const body = h("div", { class: r.tab }); m.append(body);
  ({ playlist: tabPlaylist, recs: tabRecs, rejected: tabRejected, settings: tabSettings })[r.tab](body, pl);
}
const uiOf = id => S.ui.view[id] || (S.ui.view[id] = { plMode: null, plSort: "order", plDir: "asc", recView: "cards", recSort: "added", recDir: "desc", recSel: false, rjSel: false });
const selOf = (id, k) => { const key = id + ":" + k; if (!S.ui.sel.has(key)) S.ui.sel.set(key, new Set()); return S.ui.sel.get(key); };
// A rendered item can be stale by the time its write holds the playlist lock.
function decisionVersion(pl, id) {
  const r = pl.rels[id];
  return r && [pl.epoch, r.state, Core.relToken(pl, id), r.changedAt, r.approvalSeq].join("/");
}
function checkDecision(p, shown, ids, state) {
  if (!shown || ids.some(id => Core.stateOf(p, id) !== state || decisionVersion(p, id) !== decisionVersion(shown, id)))
    throw new Core.OpError("STALE", "The selection changed in another tab or round. Review the list and try again.");
}
function visibleSelection(sel, pl, list) {
  const visible = new Set(list.map(t => t.id));
  for (const id of sel) if (!visible.has(id) || sel.versions?.get(id) !== decisionVersion(pl, id)) sel.delete(id);
  sel.versions = new Map([...sel].map(id => [id, decisionVersion(pl, id)]));
}
function toggleSelected(sel, pl, id, on) {
  if (on) { sel.add(id); sel.versions.set(id, decisionVersion(pl, id)); }
  else { sel.delete(id); sel.versions.delete(id); }
}
function batchBar(set, actions) { if (!set.size) return null; return h("div", { class: "batch", role: "region", "aria-label": "Selected songs" }, h("b", { text: `${set.size} selected` }), ...actions, btn("Clear", "ghost sm", () => { set.clear(); render(); })); }
function selHandler(box, set, actions) { return () => { const b = $(".batch"); const nb = batchBar(set, actions()); if (b) b.replaceWith(nb || h("span")); else if (nb) box.append(nb); }; }
/* sort pickers: what to sort by, and a separate ascending/descending toggle (its label says the current direction) */
const DIR_WORDS = { az: ["A–Z", "Z–A"], time: ["Oldest", "Newest"] };
// Rotation or resizing can switch between a combined sort picker and two controls.
window.matchMedia?.("(max-width: 660px)")?.addEventListener?.("change", () => {
  if (S.route?.v === "pl" && ["playlist", "recs"].includes(S.route.tab)) render();
});
function sortTools(opts, cur, dir, words, onSort, onDir) {
  if (matchMedia("(max-width: 660px)").matches) {
    const pick = h("select", { class: "compact-sort", "aria-label": "Sort by", onchange: () => {
      const [key, direction] = pick.value.split("|");
      if (key !== cur) onSort(key);
      if (direction) onDir(direction);
    } });
    for (const [key, label] of opts) {
      const labels = key === "order" ? [""] : ["added", "year"].includes(key) ? DIR_WORDS.time : DIR_WORDS.az;
      labels.forEach((l, i) => {
        const direction = i ? "desc" : "asc";
        pick.append(h("option", { value: key + "|" + direction, selected: key === cur && (!l || direction === dir), text: key === "added" ? l : [label, l].filter(Boolean).join(" · ") }));
      });
    }
    return [pick];
  }
  const sel = h("select", { "aria-label": "Sort by", onchange: e => onSort(e.target.value) }); opts.forEach(([k, l]) => { const o = h("option", { value: k, text: l }); if (k === cur) o.selected = true; sel.append(o); });
  if (!words) return [sel];
  const now = words[dir === "asc" ? 0 : 1], other = words[dir === "asc" ? 1 : 0];
  const b = h("button", { class: "dirb", type: "button", "aria-label": `${now}. Switch to ${other}`, title: `Switch to ${other}`, onclick: () => onDir(dir === "asc" ? "desc" : "asc") }); b.innerHTML = I("updown"); b.append(now);
  return [sel, b];
}
function plSorted(pl, u) {
  const list = pl.order.map(getTrack).filter(Boolean); if (u.plSort === "order") return list;
  const k = u.plSort, sign = u.plDir === "desc" ? -1 : 1, cmp = (a, b) => a.localeCompare(b, undefined, { sensitivity: "base" });
  return list.slice().sort((a, b) => k === "year" ? (!a.y - !b.y) || sign * ((a.y || 0) - (b.y || 0)) /* songs without a year last either way */
    : sign * (k === "title" ? cmp(a.t, b.t) || cmp(artistsOf(a.a), artistsOf(b.a)) : cmp(artistsOf(a.a), artistsOf(b.a)) || cmp(a.t, b.t)));
}
/* Search within a playlist without editing its direction or starting a round. */
function addSongsSheet(pl) {
  const id = pl.id, q = "add:" + id;
  let seq = 0, tracks = [], busy = null;
  const discard = () => {
    seq++;
    if (P.k && P.qk === q) stopPlayer();
    for (const t of tracks) if (S.tmp.get(t.id) === t) S.tmp.delete(t.id);
    tracks = [];
    delete Q[q];
  };
  sheet({ title: "Add songs", cls: "addsongs", back: true, onClose: () => {
    discard();
    if (S.route.id === id) $(".addpick")?.focus({ preventScroll: true });
  }, build: close => {
    const input = h("input", { type: "search", enterkeyhint: "search", autocomplete: "off", autofocus: true,
      placeholder: "Song or artist", "aria-label": "Search by song or artist" });
    const sub = h("p", { class: "small" }), msg = h("div", { class: "small", role: "status" });
    const results = h("div", { class: "songresults" });
    const draw = () => {
      const p = S.pls.get(id); if (!p) return close();
      const room = Core.counts(p).available, full = room <= 0 || p.legacyOver;
      sub.textContent = p.name + " · " + (full ? "Full. Remove a song or raise the capacity in settings." : plural(room, "open spot"));
      Q[q] = tracks.map(t => t.id);
      results.replaceChildren(...tracks.map(t => {
        const match = Core.findDuplicate(p, t, getTrack), state = match && Core.stateOf(p, match);
        const added = state === Core.S.A, rejected = state === Core.S.R, excluded = !Engines.allowedNow(t, p, S.meta.never, getTrack);
        const label = added ? "Added" : excluded ? "Excluded" : full ? "Full" : busy === t ? "Adding…" : rejected ? "Restore" : "Add";
        const action = btn(label, added ? "ok sm" : "ghost sm", () => add(t, rejected), {
          disabled: !!busy || added || excluded || full, "aria-label": label + " " + t.t + " by " + artistsOf(t.a) });
        const globalBan = excluded && Artists.banned(t, Artists.banSet(S.meta.never));
        const artistBan = excluded && Artists.banned(t, Artists.banSet(p.direction.exclude?.artists || []));
        const rule = excluded ? h("button", { type: "button", class: "lnk",
          text: globalBan ? "Artist excluded in Settings" : artistBan ? "Artist excluded in direction" : "Song excluded in direction",
          onclick: () => {
            if (globalBan) {
              const settings = () => go("#/settings");
              if (history.state?.mixerSheet) addEventListener("popstate", settings, { once: true }); else settings();
            }
            close(); if (!globalBan) directionSheet(id);
          } }) : null;
        const details = [metaLine(t), rejected ? "Restore reverses the rejection" : state === Core.S.P ? "Recommended" : ""].filter(Boolean).join(" · ");
        return h("div", { class: "res pickrow", "data-k": t.id }, coverBtn(t, q),
          h("div", {}, h("div", { class: "t", text: t.t }), h("div", { class: "m", text: artistsOf(t.a) }),
            details ? h("div", { class: "m", text: details }) : null, rule), action);
      }));
      markRows();
    };
    const add = async (t, restore) => {
      if (busy) return;
      const request = seq;
      busy = t; draw();
      try {
        const track = S.tr.get(t.id) || await Catalog.complete({ ...t });
        const key = await mutate(id, p => {
          if (!Engines.allowedNow(track, p, S.meta.never, getTrack)) throw new Core.OpError("EXCLUDED", "This song or artist is excluded.");
          return Core.addManual(p, track, getTrack, restore);
        }, { epoch: pl.epoch, tracks: k => k === track.id && !S.tr.has(k) ? [track] : [] });
        selOf(id, "rec").delete(key); selOf(id, "rj").delete(key);
        msg.classList.remove("preview-hint");
        if (request === seq) msg.textContent = "Added “" + t.t + "”. It helps guide the next round.";
        else toast("Added “" + t.t + "” to " + pl.name + ".");
      } catch (e) { toast(e.message || "Couldn't add this song. Try again."); }
      finally { busy = null; if (results.isConnected) draw(); }
    };
    const clear = () => {
      discard(); msg.classList.remove("preview-hint"); msg.textContent = ""; draw();
    };
    input.addEventListener("input", clear);
    const search = async e => {
      e.preventDefault(); clear();
      const term = input.value.trim(), request = seq; if (!term) return input.focus();
      input.blur(); msg.textContent = "Searching…";
      try {
        const found = await Catalog.searchAll(term, 15); if (request !== seq) return;
        tracks = Artists.songOrder(term, found.tracks);
        tracks.forEach(t => { if (!getTrack(t.id)) S.tmp.set(t.id, t); });
        msg.classList.toggle("preview-hint", !!tracks.length && !found.unresolved?.length);
        msg.textContent = catalogGap(found) || (tracks.length ? "Tap a cover to preview." : "No songs found. Try a different title or artist.");
        draw();
      } catch { if (request === seq) msg.textContent = "Couldn't reach the music catalogs. Check your connection and try again."; }
    };
    draw();
    return [sub, h("form", { class: "field", role: "search", onsubmit: search },
      h("div", { class: "inl" }, input, btn("Search", "red", null, { type: "submit", ic: "search" }))),
      msg, results, h("div", { class: "foot" }, btn("Done", "", () => close()))];
  } });
}
// Keep the input mounted while typing. Filtering never mutates playlist order.
function localFilter(box, pl, u, key, items, selected, draw) {
  const label = key === "query" ? "Find in playlist" : "Find in rejected";
  const field = h("input", { type: "search", "aria-label": label, placeholder: label, value: u[key] || "", autocomplete: "off" });
  const clear = btn("Clear search", "ghost sm", () => { field.value = ""; update(); field.focus(); });
  const count = h("span", { class: "small", role: "status" });
  const results = h("div");
  const searchable = items.map(t => Core.norm(t.t + " " + t.a));
  function update() {
    u[key] = field.value;
    const words = Core.norm(field.value).split(/\s+/).filter(Boolean);
    const visible = items.filter((t, i) => words.every(w => searchable[i].includes(w)));
    visibleSelection(selected, pl, visible);
    clear.hidden = !field.value; count.hidden = !words.length;
    count.textContent = `${visible.length} of ${items.length}`;
    results.replaceChildren();
    draw(results, visible, !!words.length);
  }
  field.oninput = update;
  if (items.length || field.value) box.append(h("div", { class: "findlocal" }, field, clear, count));
  box.append(results); update();
}
function capacityHelp(pl) {
  const larger = Core.capacityOptions().filter(n => n > pl.capacity);
  return h("div", { class: "roomhelp" }, h("span", { class: "small", text: "Playlist full" }),
    larger.length ? btn("Raise capacity", "sm", () => menuSheet("Raise capacity", larger.map(n =>
      [plural(n, "song"), () => capacityFlow(pl.id, n), { ic: "plus" }]))) : null,
    btn("Manage songs", "ghost sm", () => {
      const u = uiOf(pl.id); u.plMode = "arrange"; u.query = "";
      if (S.route.tab === "playlist") render(); else go(`#/p/${encodeURIComponent(pl.id)}/playlist`);
    }));
}
function tabPlaylist(box, pl) {
  const u = uiOf(pl.id), sel = selOf(pl.id, "pl"), arrange = u.plMode === "arrange";
  const full = pl.legacyOver || Core.counts(pl).available <= 0;
  const words = u.plSort === "order" ? null : u.plSort === "year" ? DIR_WORDS.time : DIR_WORDS.az;
  box.append(h("div", { class: "tool edits" }, ...sortTools([["order", "Custom"], ["title", "Song"], ["artist", "Artist"], ["year", "Year"]], u.plSort, u.plDir, words,
      k => { u.plSort = k; u.plDir = k === "year" ? "desc" : "asc"; render(); }, d => { u.plDir = d; render(); }),
    h("div", { class: "seg", role: "group", "aria-label": "Mode" }, h("button", { type: "button", "aria-pressed": String(arrange), onclick: () => { u.plMode = arrange ? null : "arrange"; sel.clear(); render(); } }, "Arrange")),
    h("div", { class: "songtools" },
      !full && btn("Random fill", "sm yel", () => fillFlow(pl.id), { ic: "shuffle", disabled: S.jobs.has(pl.id) }),
      btn("Add songs", "sm red addpick", () => addSongsSheet(pl), { ic: "plus", "aria-haspopup": "dialog", disabled: full }))));
  if (arrange && u.plSort !== "order") box.append(h("p", { class: "small", text: "Moving a song saves this sorted order as your custom order." }));
  if (pl.legacyOver) box.append(h("div", { class: "note err", text: `This playlist has ${pl.order.length} songs but the app's limit is ${Core.CONFIG.maxConfirmed}. Nothing was deleted. Remove songs until it fits; new approvals wait until then.` }));
  if (full) box.append(capacityHelp(pl));

  localFilter(box, pl, u, "query", plSorted(pl, u), sel, (body, list, filtering) => {
    drawPlaylist(body, pl, u, sel, arrange, list, filtering);
  });
}
function drawPlaylist(box, pl, u, sel, arrange, list, filtering) {
  if (filtering && arrange) box.append(h("p", { class: "small", text: "Clear search to move songs." }));
  if (!list.length && filtering) { Q["pl:" + pl.id] = []; box.append(h("p", { class: "empty", text: "No matching songs." })); return; }
  if (!list.length) { box.append(h("p", { class: "empty", text: "No songs yet." })); return; }
  /* moving a song in a sorted view keeps what's on screen as the new custom order, with that one move made */
  const move = (t, step) => { if (filtering) return; const ids = list.map(x => x.id), i = ids.indexOf(t.id), j = i + step; if (j < 0 || j >= ids.length) return;
    ids.splice(i, 1); ids.splice(j, 0, t.id); const custom = u.plSort === "order"; u.plSort = "order";
    act(() => mutate(pl.id, p => (custom ? Core.reorder(p, t.id, j) : Core.setOrder(p, ids)))); };
  const rows = h("div"); box.append(rows); const acts = () => plBatch(pl, sel); const onSel = selHandler(box, sel, acts);
  rowsInto(rows, list, "pl:" + pl.id, (t, i) => {
    const r = pl.rels[t.id]; const tags = [];
    if (r.mandatory) tags.push({ t: "Must include", c: "r" });
    if (r.origin === Core.ORIGIN.FILL) tags.push({ t: "Auto-filled", c: "y" });
    const a = arrange ? [ibtn("aup", "Move " + t.t + " up", () => move(t, -1), "", { disabled: filtering || i === 0 ? true : null }), ibtn("adn", "Move " + t.t + " down", () => move(t, 1), "", { disabled: filtering || i === list.length - 1 ? true : null })]
      : [moreBtn("Options for " + t.t, t.t, () => [["Open in Spotify", () => openSpotify(t), { ic: "open" }],
          r.origin === Core.ORIGIN.FILL ? ["Keep as my pick", () => act(() => mutate(pl.id, p => Core.confirmKeep(p, t.id)), "Marked as your pick."), { ic: "check", hint: "It was auto-filled; this marks it as chosen by you" }] : null,
          ["Remove from the playlist", () => removeFlow(pl, [t.id]), { ic: "x", danger: true }]])];
    return { tags, acts: a, ctx: pl.id, why: r.origin === Core.ORIGIN.FILL ? r.why : null, sel: arrange ? { checked: sel.has(t.id), onchange: on => { toggleSelected(sel, pl, t.id, on); onSel(); } } : null };
  });
  if (arrange) { const b = batchBar(sel, acts()); if (b) box.append(b); }
}
const plBatch = (pl, sel) => [btn(`Remove ${sel.size}`, "danger sm", () => removeFlow(pl, [...sel], () => sel.clear()))];
/* recommendations by when they were added (a batch stays together, in the order it was found) or by artist */
function pendingSorted(pl, how, dir = how === "artist" ? "asc" : "desc") {
  const list = Core.idsIn(pl, "PENDING").map(getTrack).filter(Boolean), sign = dir === "desc" ? -1 : 1;
  if (how === "artist") return list.sort((a, b) => sign * (artistsOf(a.a).localeCompare(artistsOf(b.a), undefined, { sensitivity: "base" }) || a.t.localeCompare(b.t)));
  const bt = new Map((pl.batches || []).map(b => [b.id, b.at]));
  const grp = t => { const r = pl.rels[t.id]; return Math.max(r.restoredAt || 0, (r.batch && bt.get(r.batch)) || r.recAt || 0); };
  const at = t => pl.rels[t.id].recAt || 0;
  return list.sort((a, b) => sign * (grp(a) - grp(b)) || at(a) - at(b));
}
function tagsFor(t, r) {
  const meta = [metaLine(t), r && r.restoredAt ? "Restored" : ""].filter(Boolean).join(" · ");
  return meta ? h("div", { class: "m m2", text: meta }) : "";
}
function skipShown(pl, ids) {
  return act(() => mutate(pl.id, p => { checkDecision(p, pl, ids, Core.S.P); return Core.skip(p, ids, getTrack); }));
}
function tabRecs(box, pl) {
  const u = uiOf(pl.id), sel = selOf(pl.id, "rec"), c = Core.counts(pl), full = c.available <= 0 || pl.legacyOver;
  const sort = sortTools([["added", "Added"], ["artist", "Artist"]], u.recSort, u.recDir, u.recSort === "artist" ? DIR_WORDS.az : DIR_WORDS.time,
    k => { u.recSort = k; u.recDir = k === "artist" ? "asc" : "desc"; render(); }, d => { u.recDir = d; render(); });
  /* icons only, so the view, the sort and its direction fit on one line on a phone */
  const vs = h("div", { class: "seg ico", role: "group", "aria-label": "View" }, h("button", { type: "button", "aria-label": "Cards", title: "Cards", "aria-pressed": String(u.recView === "cards"), icon: "cards", onclick: () => { u.recView = "cards"; render(); } }),
    h("button", { type: "button", "aria-label": "List", title: "List", "aria-pressed": String(u.recView === "list"), icon: "list", onclick: () => { u.recView = "list"; sel.clear(); render(); } }));
  if (u.recView === "list") vs.append(h("button", { type: "button", "aria-label": "Select songs", title: "Select songs", icon: "select", "aria-pressed": String(u.recSel), onclick: () => { u.recSel = !u.recSel; sel.clear(); render(); } }));
  box.append(h("div", { class: "tool review-tools" }, vs, ...sort,
    btn("Recalibrate", "sm red recal", () => startJob(pl.id, "recal"), { ic: "spark", disabled: S.jobs.has(pl.id) })));

  if (full) box.append(capacityHelp(pl));
  const list = pendingSorted(pl, u.recSort, u.recDir);
  visibleSelection(sel, pl, list);
  if (!list.length) {
    if (!S.jobs.has(pl.id)) box.append(h("p", { class: "empty", text: "No recommendations waiting." }));
    return;
  }
  Q["rec:" + pl.id] = list.map(t => t.id);
  if (u.recView === "cards") {
    const i = Math.max(0, list.findIndex(t => t.id === S.ui.card[pl.id])); const t = list[i]; S.ui.card[pl.id] = t.id; const r = pl.rels[t.id];
    /* a sample playing from these recommendations moves on with the card: the one you hear is the one you're deciding on */
    if (playing() && P.k !== t.id && P.qk === "rec:" + pl.id) setTimeout(() => { if (S.ui.card[pl.id] === t.id && playing() && P.k !== t.id) togglePlay(t, "rec:" + pl.id, pl.id); }, 0);
    const nextId = () => (list[i + 1] || list[i - 1] || {}).id;
    const big = h("button", { class: "big", type: "button", "aria-label": "Play sample of " + t.t, onclick: () => togglePlay(t, "rec:" + pl.id, pl.id) }, coverEl(t), h("span", { class: "ov" })); big.querySelector(".ov").innerHTML = I("play", "pi") + I("pause", "pz"); /* shows pause while this card's sample plays */
    const card = h("div", { class: "rcard", "data-k": t.id });
    const leave = (dir, fn) => { if (matchMedia("(prefers-reduced-motion: reduce)").matches) return fn(); card.classList.add(dir); setTimeout(fn, 170); };
    card.append(h("div", { class: "rnav" }, ibtn("prev", "Previous recommendation", () => { S.ui.card[pl.id] = (list[i - 1] || t).id; render(); }, "", { disabled: i === 0 ? true : null }), h("span", { text: `${i + 1} of ${list.length}` }), ibtn("next", "Next recommendation", () => { S.ui.card[pl.id] = (list[i + 1] || t).id; render(); }, "", { disabled: i === list.length - 1 ? true : null })),
      big, h("div", { class: "t", text: t.t }), h("div", { class: "m", text: artistsOf(t.a) + (t.al ? ` · ${t.al}` : "") }), h("div", { class: "why", text: whyText(r.why) || "" }), tagsFor(t, r), /* the DOM's own append writes null as the word "null" */
      h("div", { class: "decide" }, btn("Reject", "ghost", () => { const n = nextId(); rejectFlow(pl, [t.id], () => { S.ui.card[pl.id] = n; }, f => leave("out-l", f)); }, { ic: "x" }),
        /* Skip stays neutral. The recording can return after the pause. */
        btn("Skip", "ghost", () => { const n = nextId(); leave("out-l", () => skipShown(pl, [t.id]).then(r => { if (r !== undefined) S.ui.card[pl.id] = n; render(); })); }),
        btn("Approve", "ok", () => { const n = nextId(); leave("out-r", () => approveFlow(pl, [t.id], Core.ORIGIN.MANUAL, () => { S.ui.card[pl.id] = n; })); }, { ic: "check", disabled: full ? true : null })));
    box.append(card); return;
  }
  const rows = h("div"); box.append(rows); const acts = () => recBatch(pl, sel, full); const onSel = selHandler(box, sel, acts);
  rowsInto(rows, list, "rec:" + pl.id, t => { const r = pl.rels[t.id];
    return { why: whyText(r.why) || "", ctx: pl.id, tags: r.restoredAt ? [{ t: "Restored" }] : [], acts: u.recSel ? [] : [ibtn("x", "Reject " + t.t, () => rejectFlow(pl, [t.id]), "rj"), ibtn("next", "Skip " + t.t, () => skipShown(pl, [t.id]), "sk"), ibtn("check", "Approve " + t.t, () => approveFlow(pl, [t.id]), "ap", { disabled: full ? true : null })],
      sel: u.recSel ? { checked: sel.has(t.id), onchange: on => { toggleSelected(sel, pl, t.id, on); onSel(); } } : null }; });
  if (u.recSel) { const b = batchBar(sel, acts()); if (b) box.append(b); }
}
const recBatch = (pl, sel, full) => [btn(`Reject ${sel.size}`, "danger sm", () => rejectFlow(pl, [...sel], () => sel.clear())), btn(`Skip ${sel.size}`, "sm", () => skipShown(pl, [...sel]).then(() => { sel.clear(); render(); })), btn(`Approve ${sel.size}`, "ok sm", () => approveFlow(pl, [...sel], Core.ORIGIN.BATCH, () => sel.clear()), { disabled: full ? true : null })];
function tabRejected(box, pl) {
  const u = uiOf(pl.id), sel = selOf(pl.id, "rj");
  const items = Core.idsIn(pl, "REJECTED").sort((a, b) => (pl.rels[b].changedAt || 0) - (pl.rels[a].changedAt || 0)).map(getTrack).filter(Boolean);
  localFilter(box, pl, u, "rejectedQuery", items, sel, (body, list, filtering) => drawRejected(body, pl, u, sel, list, filtering));
}
function drawRejected(box, pl, u, sel, list, filtering) {
  if (!list.length && filtering) { Q["rj:" + pl.id] = []; box.append(h("p", { class: "empty", text: "No matching rejections." })); return; }
  box.append(h("p", { class: "lede", style: "margin-top:14px", text: "Rejected songs stay out of this playlist's recommendations until you restore them. Other playlists aren't affected." }));
  if (!list.length) { box.append(h("p", { class: "empty", text: "Nothing rejected here." })); return; }
  box.append(h("div", { class: "tool" }, h("div", { class: "seg" }, h("button", { type: "button", "aria-pressed": String(u.rjSel), onclick: () => { u.rjSel = !u.rjSel; sel.clear(); render(); } }, "Select"))));
  const c = Core.counts(pl), full = c.available <= 0 || pl.legacyOver; const rows = h("div"); box.append(rows); const acts = () => rjBatch(pl, sel); const onSel = selHandler(box, sel, acts);
  rowsInto(rows, list, "rj:" + pl.id, t => { const r = pl.rels[t.id]; const tags = []; if (r.from === "APPROVED") tags.push({ t: "Removed from playlist" });
    return { fb: [r.reason, r.text].filter(Boolean).join(": ") || null, tags, ctx: pl.id,
      acts: u.rjSel ? [] : [moreBtn("Options for " + t.t, t.t, () => [["Back to recommendations", () => act(() => restoreShown(pl, [t.id], "PENDING"), "Back in recommendations."), { ic: "undo" }],
        ["Add to the playlist", () => act(() => restoreShown(pl, [t.id], "APPROVED"), "Back on the playlist."), { ic: "plus", disabled: full, hint: full ? "The playlist is full" : null }],
        ["Open in Spotify", () => openSpotify(t), { ic: "open" }]])],
      sel: u.rjSel ? { checked: sel.has(t.id), onchange: on => { toggleSelected(sel, pl, t.id, on); onSel(); } } : null }; });
  if (u.rjSel) { const b = batchBar(sel, acts()); if (b) box.append(b); }
}
function restoreShown(pl, ids, dest) {
  return mutate(pl.id, p => { checkDecision(p, pl, ids, Core.S.R); ids.forEach(id => Core.restore(p, id, dest)); });
}
const rjBatch = (pl, sel) => [btn(`Restore ${sel.size} to recommendations`, "sm", () => act(() => restoreShown(pl, [...sel], "PENDING"), `Restored ${sel.size}.`).then(() => { sel.clear(); render(); }))];

/* ---------- decisions ---------- */
function approveFlow(source, ids, origin = Core.ORIGIN.MANUAL, after) {
  const pl = typeof source === "string" ? S.pls.get(source) : source, id = pl.id;
  return act(() => mutate(id, p => { checkDecision(p, pl, ids, Core.S.P); return Core.approve(p, ids, origin); }), ids.length > 1 ? r => `Approved ${r.length}.` : null).then(r => { if (r !== undefined) { if (after) after(); if (!$("#npw").hidden) renderNp(); } render(); });
}
/* Rejecting (or removing) takes effect at once: no reason, confirmation or menu first. Then the note offers a reason for exactly
   the songs this rejection changed, in this playlist; each song's changedAt is kept, so a song restored since gets none.
   Its undo arrow reverses exactly that rejection while the note shows; after that, restoring is in the Rejected tab (REJ-011). */
function rejectFlow(source, ids, after, anim, removed) {
  const pl = typeof source === "string" ? S.pls.get(source) : source, id = pl.id;
  const run = async () => {
    /* each rejected song as it was just before (for an exact undo) and with the stamp the rejection left (for its reason) */
    const r = await act(() => mutate(id, p => { checkDecision(p, pl, ids, removed ? Core.S.A : Core.S.P); const was = Object.fromEntries(ids.map(x => { const o = p.rels[x] || {};
        return [x, { state: o.state, origin: o.origin || null, mandatory: !!o.mandatory, restoredAt: o.restoredAt || null, pos: p.order.indexOf(x) }]; }));
      return Core.reject(p, ids).map(x => Object.assign({ id: x, at: p.rels[x].changedAt }, was[x])); }));
    if (r === undefined) { noteHide(); return; } /* a failed save: an older note must not look like this rejection's */
    if (after) after(); render(); if (r.length) reasonNote(id, r, removed);
  };
  if (anim) anim(run); else run();
}
/* Removing an approved song is neutral (owner's decision, 12 Dec 2026): it leaves the playlist, its approval stops counting, and it isn't
   rejected, so it can be suggested again. The note offers undo only: a reason would make it a rejection */
async function removeFlow(source, ids, after) {
  const pl = typeof source === "string" ? S.pls.get(source) : source, id = pl.id;
  const snap = await act(() => mutate(id, p => { checkDecision(p, pl, ids, Core.S.A); return Core.remove(p, ids); })); if (snap === undefined) { noteHide(); return; }
  if (after) after(); render(); if (!snap.length) return; const n = snap.length;
  rejectNote(`${n === 1 ? "Song" : n + " Songs"} Removed`, null, async () => {
    const why = {}, got = await act(() => mutate(id, p => Core.unremove(p, snap, why, getTrack))); if (got === undefined) return; render();
    if ((why.reset || []).length) { toast("Couldn't put back: the playlist was reset since."); return; }
    const full = (why.full || []).length, back = n - got.length - full, who = k => (k === n ? (n === 1 ? "it" : "they") : String(k)), one = k => k === 1;
    const parts = [full ? `the playlist is full, so ${who(full)} ${one(full) ? "stays" : "stay"} out` : "", back ? `${who(back)} ${one(back) ? "is" : "are"} already back` : ""].filter(Boolean).join("; ");
    toast(got.length === n ? "Put back." : `${got.length ? `Put back ${got.length} of ${n}` : "Couldn't put back"}: ${parts}.`); });
}
/* the undo arrow: puts back exactly what that rejection changed, for the songs it still holds; says what actually happened */
async function undoReject(id, done) {
  const why = {}; const got = await act(() => mutate(id, p => Core.undoReject(p, done, why))); if (got === undefined) return; render();
  const n = done.length, full = (why.full || []).length, other = n - got.length - full;
  const lead = got.length === n ? "Undone." : !got.length ? (full === n ? "Couldn't undo:" : "Nothing to undo:") : `Undone for ${got.length} of ${n}.`;
  const parts = [full ? `the playlist is full, so ${full === n ? (n === 1 ? "the song stays" : "they stay") : `${full} ${full === 1 ? "stays" : "stay"}`} in Rejected` : "",
    other ? `${other === n ? (n === 1 ? "that song was" : "those songs were") : `${other} ${other === 1 ? "was" : "were"}`} restored or changed since` : ""].filter(Boolean);
  toast(got.length === n ? lead : `${lead} ${parts.join("; ").replace(/^./, c => got.length ? c.toUpperCase() : c)}.`);
}
function reasonNote(id, done, removed) {
  const ids = done.map(x => x.id), at = Object.fromEntries(done.map(x => [x.id, x.at])), n = ids.length, t = getTrack(ids[0]), nm = `“${t ? t.t : "this song"}”`;
  rejectNote(`${n === 1 ? "Song" : n + " Songs"} ${removed ? "Removed" : "Rejected"}`, async () => {
    const got = await feedbackSheet({ count: n, title: removed ? (n === 1 ? `Why remove ${nm}?` : `Why remove these ${n} songs?`) : n === 1 ? `Why not ${nm}?` : `Why not these ${n} songs?`,
      lede: removed ? (n === 1 ? "It's in Rejected either way. A reason is optional and only applies to this playlist." : `They're in Rejected either way. A reason is optional; one applies to all ${n} songs, only in this playlist.`) : null,
      save: fb => mutate(id, p => Core.setRejectReason(p, ids, fb, { at })) });
    if (!got) return;
    toast(got.length === n ? "Reason saved." : !got.length ? `${n === 1 ? "That song was" : "Those songs were"} restored or changed since, so the reason wasn't saved.` : `Reason saved for ${got.length} of ${n}. The others were restored or changed since.`);
  }, () => undoReject(id, done));
}
/* Random fill fills every open spot or, when there are more than 5, as many as chosen (compendium O09, UX-NEW-01) */
async function fillFlow(id) {
  const pl = S.pls.get(id); const open = Core.counts(pl).available; if (open <= 0) return;
  const text = "Picks songs that fit this playlist and adds them straight to it, marked Auto-filled. It uses waiting recommendations first and finds new ones if needed. You can remove any of them.";
  const opts = [5, 10, 25].filter(n => n < open);
  if (!opts.length) { if (await confirmSheet({ title: `Random fill: ${plural(open, "open spot")}?`, text, ok: `Fill ${plural(open, "spot")}`, cls: "yel" })) startJob(id, "fill"); return; }
  let n = open;
  const n2 = await new Promise(res => sheet({ title: `Random fill: ${plural(open, "open spot")}`, onClose: v => res(v || 0), build: close => {
    const go = btn(`Fill ${plural(n, "spot")}`, "yel", () => close(n), { autofocus: true });
    const pick = m => { n = m; go.textContent = `Fill ${plural(m, "spot")}`; row.querySelectorAll(".chip").forEach(c => c.setAttribute("aria-pressed", String(+c.dataset.n === m))); };
    const row = h("div", { class: "chips wrapc", role: "group", "aria-label": "How many songs to add" }, opts.concat(open).map(m =>
      h("button", { class: "chip", type: "button", "data-n": String(m), "aria-pressed": String(m === n), onclick: () => pick(m), text: m === open ? `All ${open}` : String(m) })));
    return [h("p", { class: "lede", text }), h("p", { class: "lbl", text: "How many songs to add" }), row, h("div", { class: "foot" }, btn("Cancel", "ghost", () => close(0)), go)]; } }));
  if (n2 > 0) startJob(id, "fill", n2 < open ? { n: n2 } : undefined);
}
// Only unresolved recordings need a decision. Keep manual overrides out of the match cache.
function pickSpotifyTrack(track, choose, suggestions) {
  let request = 0;
  sheet({ title: "Find on Spotify", cls: "addsongs spmatch", onClose: () => request++, build: close => {
    const q = h("input", { type: "search", autofocus: true, autocomplete: "off", "aria-label": "Song, artist or Spotify link",
      placeholder: "Song, artist or Spotify link", value: [track.t, Core.firstArtist(track.a)].join(" ") });
    const results = h("div", { class: "songresults" }), msg = h("p", { class: "small", role: "status" });
    const search = async initial => {
      const n = ++request, query = q.value.trim();
      results.replaceChildren();
      if (!query) { msg.textContent = "Enter a song or Spotify link."; return; }
      msg.textContent = "Searching…";
      try {
        const rows = Array.isArray(initial) ? initial : await Spotify.findTracks(query);
        if (n !== request) return;
        msg.textContent = rows.length ? "" : "No playable matches. Try a different title or link.";
        for (const x of rows) {
          const length = x.dur ? Math.floor(x.dur / 60) + ":" + String(x.dur % 60).padStart(2, "0") : "";
          const use = async () => {
            if (!Spotify.same(track, x) && !await confirmSheet({ title: "Use this recording?", safe: true,
              text: `Replace “${track.t}” by ${artistsOf(track.a)} with “${x.t}” by ${artistsOf(x.a)} for this transfer?`,
              ok: "Use recording" })) return;
            if (n === request) { close(); choose(x); }
          };
          results.append(h("div", { class: "res pickrow" }, h("div", { class: "cov" }, coverEl(x)),
            h("div", {}, h("a", { class: "lnk", href: "https://open.spotify.com/track/" + x.sp, target: "_blank", rel: "noopener noreferrer", text: x.t + " ↗" }),
              h("p", { text: artistsOf(x.a) }), h("p", { class: "small", text: [x.al, length, x.spx === 1 ? "Explicit" : ""].filter(Boolean).join(" · ") })),
            btn("Use", "sm red", use, { "aria-label": "Use " + x.t + " by " + artistsOf(x.a) })));
        }
      } catch (err) { if (n === request) msg.textContent = err.message || "Search failed. Try again."; }
    };
    q.oninput = () => { request++; results.replaceChildren(); msg.textContent = ""; };
    q.onkeydown = e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); search(); } };
    search(suggestions);
    return [h("div", { class: "inl" }, q, btn("Search", "sm", search)), msg, results];
  } });
}
function reviewSpotify(missing, matched, failures, updating, suggestions, fallback) {
  const choices = new Map(), total = matched + missing.length;
  return new Promise(resolve => sheet({ title: "Review matches", cls: "spmatch", onClose: resolve, build: close => {
    const status = h("p", { class: "lede", role: "status" }), list = h("div", { class: "reviewlist" });
    const submit = btn("", "red", async () => {
      const n = matched + choices.size;
      if (fallback && n < total && !await confirmSheet({ title: updating ? "Replace with fewer songs?" : "Save fewer songs?",
        text: `${plural(total - n, "song")} will be left out.`, ok: updating ? "Replace" : "Save", safe: true })) return;
      close(choices);
    });
    const catalog = fallback?.catalog, actions = [];
    const useAll = catalog?.size ? btn("Use catalog matches", "sm", () => actions.forEach(select => select())) : null;
    const update = () => {
      const n = matched + choices.size;
      status.textContent = n + " of " + total + (fallback ? " selected." :
        " matched." + (n < total ? " Unmatched songs will be left out." : ""));
      submit.hidden = !n;
      if (useAll) useAll.hidden = choices.size === catalog.size;
      submit.textContent = (updating ? "Replace with " : "Save ") + plural(n, "song");
    };
    for (const t of missing) {
      const candidate = catalog?.get(t);
      const selected = h("p", { class: "small", text: fallback ? (candidate ? "" : "No confirmed link") : failures.has(t) ? "Lookup failed" : "" });
      const undo = btn("Undo", "sm ghost", () => {
        choices.delete(t); selected.textContent = ""; undo.hidden = true; find.hidden = catalog?.size === 1; find.textContent = candidate ? "Use" : "Find";
        update(); (find.hidden ? useAll : find).focus();
      });
      undo.hidden = true;
      const select = x => {
        choices.set(t, x); selected.textContent = candidate ? "✓ Selected" : "✓ " + x.t + " · " + artistsOf(x.a);
        undo.hidden = false;
        if (candidate) find.hidden = true; else find.textContent = "Change";
        update();
      };
      const find = fallback ? candidate && btn("Use", "sm", () => select(candidate), { "aria-label": "Use " + t.t })
        : btn("Find", "sm", () => pickSpotifyTrack(t, select, suggestions?.get(t)), { "aria-label": "Find " + t.t });
      if (candidate) {
        actions.push(() => select(candidate));
        if (catalog.size === 1) find.hidden = true;
      }
      const title = candidate ? h("a", { class: "lnk", href: "https://open.spotify.com/track/" + candidate.sp,
        target: "_blank", rel: "noopener noreferrer", text: candidate.t, "aria-label": "Open " + candidate.t + " on Spotify" }) : h("b", { text: t.t });
      list.append(h("div", { class: "res pickrow" }, h("div", { class: "cov" }, coverEl(t)),
        h("div", {}, title, h("p", { class: "small", text: artistsOf(candidate?.a || t.a) }), selected, undo), find));
    }
    update();
    return [fallback && h("p", { class: "small", text: fallback.limit.message +
      (useAll ? " You can review links from ReccoBeats instead." : "") }), status, useAll, list, updating && h("p", { class: "small warning", text: "This replaces the songs in your Spotify playlist." }),
      h("div", { class: "foot" }, btn("Cancel", "ghost", () => close(null), { autofocus: true }), submit)];
  } }));
}

/* the playlist on the user's Spotify: made once (private), then its songs replaced on each update */
const spSaved = id => ((S.meta.keys.spotify || {}).pls || {})[id] || null;
const spotifySaves = new Set(), spotifyReports = new Map();
function spotifyIntent(pl) {
  return { id: pl.id, name: pl.name, epoch: pl.epoch, order: pl.order.slice(), destination: spSaved(pl.id) };
}
async function saveToSpotify(pl) {
  if (!pl) return;
  if (!pl.order.length) return addSongsSheet(pl);
  if (S.ui.spBusy) return toast("Signing in to Spotify…");
  if (!Spotify.ready()) return sheet({ label: "Connect Spotify", cls: "spconnect", build: () => spotifyCard(location.hash, pl) });
  const list = pl.order.map(getTrack).filter(Boolean);

  if (list.length !== pl.order.length) return toast("Song details are missing. Spotify was left unchanged.");
  if (spotifySaves.has(pl.id)) return toast("Already saving this playlist.");
  spotifySaves.add(pl.id);
  const account = S.meta.keys.spotify?.account, prev = spSaved(pl.id); spotifyReports.set(pl.id, { busy: true, text: "Finding songs on Spotify…" }); render();
  const controller = new AbortController();
  const wait = message => {
    const note = spotifyReports.get(pl.id);
    if (!note?.busy) return;
    note.text = message || "Saving to Spotify…";
    note.action = message ? h("button", { class: "lnk", type: "button", text: "Cancel", onclick: () => controller.abort() }) : null;
    if (S.route.id === pl.id) render();
  };
  try {
    const r = await Spotify.savePlaylist({ name: pl.name, description: "Made with MIXER", tracks: list, id: prev,
      signal: controller.signal, onWait: wait,
      catalogLinks: (rows, rejected) => Catalog.ReccoBeats.transferLinks(rows, rejected),
      review: (missing, n, failures, suggestions, fallback) => reviewSpotify(missing, n, failures, !!prev, suggestions, fallback),
      current: async () => {
        const stored = await DB.get("kv", "pl:" + pl.id);
        return Spotify.ready() && S.meta.keys.spotify?.account === account && stored.value?.epoch === pl.epoch && JSON.stringify(stored.value.order) === JSON.stringify(pl.order) && spSaved(pl.id) === prev;
      }
    }, msg => { const e = spotifyReports.get(pl.id); if (e) { e.text = msg; const n = S.route.id === pl.id && $(".sp-progress"); if (n) n.textContent = msg; } });
    saveTracks(list.filter(t => t.spid));
    const sp = S.meta.keys.spotify; if (sp && sp.account === account) { S.meta.keys = Object.assign({}, S.meta.keys, { spotify: Object.assign({}, sp, { pls: Object.assign({}, sp.pls, { [pl.id]: r.id }) }) }); await saveMeta().catch(() => toast("Saved on Spotify. The link could not be stored here.")); }
    const miss = r.missing.length ? ` ${plural(r.missing.length, "song")} could not be verified on Spotify: ${r.missing.slice(0, 5).map(t => `“${t.t}”`).join(", ")}${r.missing.length > 5 ? "…" : ""}.` : "";
    spotifyReports.set(pl.id, { text: `${prev && r.id === prev ? "Updated" : "Saved"} on Spotify with ${plural(r.added, "song")}.${miss}`, action: h("a", { class: "lnk", href: r.url, target: "_blank", rel: "noopener noreferrer", text: "Open in Spotify ↗" }) });
  } catch (e) {
    if (e.code === "CANCELLED" && !e.pid) { spotifyReports.delete(pl.id); render(); return; }
    /* it stopped after making or changing the playlist: remember which one, so trying again updates it instead of making another */
    if (e.pid) { const sp = S.meta.keys.spotify; if (sp && sp.account === account) { S.meta.keys = Object.assign({}, S.meta.keys, { spotify: Object.assign({}, sp, { pls: Object.assign({}, sp.pls, { [pl.id]: e.pid }) }) }); await saveMeta().catch(() => toast("Couldn’t store the Spotify playlist link.")); }
      spotifyReports.set(pl.id, { err: true, text: `${e.added} of ${e.total} songs saved. ${e.status === 429 ? e.message + " " : ""}Choose Update on Spotify to finish.`, action: h("a", { class: "lnk", href: e.url, target: "_blank", rel: "noopener noreferrer", text: "Open in Spotify ↗" }) }); render(); return; }
    spotifyReports.set(pl.id, { err: true, text: e.code === "NOAUTH" || e.code === "invalid_grant" || e.status === 401 ? "Reconnect Spotify in Settings." : e.status === 403 ? "Spotify denied access to this playlist. Check which account is signed in." : (e.message || "Couldn't save to Spotify.") }); }
  finally { spotifySaves.delete(pl.id); }
  render();
}
function exportCsv(pl) { const list = pl.order.map(getTrack).filter(Boolean); if (!list.length) return toast("The playlist is empty."); download((pl.name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "playlist") + ".csv", toCsv(list), "text/csv;charset=utf-8"); }
