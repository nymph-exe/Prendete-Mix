/* MIXER — playlist settings, global settings, background jobs, first run + migration, boot. */
"use strict";
const SILENT = "data:audio/mpeg;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjYwLjE2LjEwMAAAAAAAAAAAAAAA//NwwAAAAAAAAAAAAEluZm8AAAAPAAAACAAAA/oAR0dHR0dHR0dHR0dHYmJiYmJiYmJiYmJifHx8fHx8fHx8fHx8fJaWlpaWlpaWlpaWlrGxsbGxsbGxsbGxsbHLy8vLy8vLy8vLy8vl5eXl5eXl5eXl5eXl////////////////AAAAAExhdmM2MC4zMQAAAAAAAAAAAAAAACQC1AAAAAAAAAP6yysejgAAAAAAAAAAAAAAAAD/80DEAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/zQsRbAAADSAAAAABVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/zQMSkAAADSAAAAABVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NCxKMAAANIAAAAAFVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NAxKQAAANIAAAAAFVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/80LEowAAA0gAAAAAVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/80DEpAAAA0gAAAAAVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/zQsSjAAADSAAAAABVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVQ==";
S.snaps = new Map();

/* ---------- playlist settings tab ---------- */
function tabSettings(box, pl) {
  const id = pl.id;
  /* name and cover in one card: the name saves when you press Enter or leave the box; the cover is its own button */
  const nm = h("input", { type: "text", maxlength: "100", value: pl.name, "aria-label": "Playlist name", enterkeyhint: "done" });
  const saveName = () => { const v = nm.value.trim(); if (!v) { nm.value = pl.name; return toast("Give it a name."); } if (v === pl.name) return;
    act(() => mutate(id, p => { p.name = v.slice(0, 100); Core.log(p, "rename"); }), "Renamed.").then(() => render()); };
  nm.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); nm.blur(); } }); nm.addEventListener("change", saveName);
  const file = h("input", { type: "file", accept: "image/*", hidden: true, onchange: async e => { const f = e.target.files[0]; if (!f) return; try { const url = await shrink(f); await act(() => mutate(id, p => { p.artwork = url; Core.log(p, "artwork"); }), "Cover changed."); render(); } catch { toast("Couldn't read that image."); } } });
  const coverB = h("button", { class: "pecov sm", type: "button", "aria-label": "Change the cover", onclick: () => pl.artwork
    ? menuSheet("Cover", [["Choose an image", () => file.click(), { ic: "image" }], ["Use song covers", () => act(() => mutate(id, p => { p.artwork = null; Core.log(p, "artwork"); }), "Using song covers.").then(() => render()), { ic: "undo" }]])
    : file.click() }, mosaic(pl));
  box.append(h("div", { class: "card namecard" }, coverB, file, h("div", { class: "field", style: "margin:0" }, h("label", { text: "Name" }), nm, h("p", { class: "small", style: "margin:6px 0 0", text: "Tap the cover to change it." }))));
  const c = Core.counts(pl);
  /* capacity applies as soon as it's picked (a lower one than the playlist holds asks which songs to remove first) */
  const cap = h("select", { "aria-label": "Capacity", onchange: () => capacityFlow(id, +cap.value) }); Core.capacityOptions().forEach(n => { const o = h("option", { value: n, text: `${n} songs` + (n < c.approved ? " (needs removals)" : "") }); if (n === pl.capacity) o.selected = true; cap.append(o); });
  box.append(h("div", { class: "card" }, h("h3", { class: "sub2", style: "margin-top:0", text: "Capacity" }), h("p", { class: "small", text: `${c.approved} on the playlist now. Capacity is a ceiling; changing it never adds songs or changes the status.` }),
    h("div", { class: "field" }, cap)));
  const eng = clone(pl.engine || { mode: "classic" });
  box.append(h("div", { class: "card" }, h("h3", { class: "sub2", style: "margin-top:0", text: "Recommendations by" }), h("p", { class: "small", text: "Only this playlist. Switching doesn't change any songs or run anything." }),
    enginePicker(eng, e => act(() => mutate(id, p => { p.engine = e.mode === "ai" ? { mode: "ai", provider: e.provider, model: e.model || defaultModel(e.provider) } : { mode: "classic" }; Core.log(p, "engine", { mode: e.mode }); }, { quiet: true })))));
  box.append(h("div", { class: "card" }, h("h3", { class: "sub2", style: "margin-top:0", text: "Creative direction" }), h("p", { text: dirSummary(pl) }),
    dirDetails(pl), h("div", { class: "btns" }, btn("Edit direction", "", () => directionSheet(id), { ic: "edit" })),
    S.snaps.has(id) ? h("div", { class: "btns" }, btn("Undo the last reset", "ghost", () => undoReset(id), { ic: "undo" })) : null));
  const hist = pl.history.slice(-12).reverse();
  if (hist.length) box.append(h("details", { class: "more" }, h("summary", { text: "Activity" }), h("div", {}, hist.map(e => h("p", { class: "small", text: `${new Date(e.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} · ${histText(e)}` })))));
  box.append(h("div", { class: "card" }, h("h3", { class: "sub2", style: "margin-top:0", text: "Delete playlist" }), h("p", { class: "small", text: "Deletes this playlist and its own decisions. Songs in other playlists aren't affected." }),
    btn("Delete playlist", "danger", () => deletePlaylist(id), { ic: "trash" })));
}
function histText(e) {
  const n = e.ids ? e.ids.length : 0;
  return ({ approve: `Approved ${n}`, reject: `Rejected ${n}${e.reason ? ` (${e.reason})` : ""}`, reason: `Reason given for ${n}${e.reason ? ` (${e.reason})` : ""}`, restore: `Restored ${n}`, undo: `Undid the rejection of ${n}`, remove: `Removed ${n} from the playlist`, unremove: `Put back ${n}`, round: `Recalibrated: ${e.cleared} earlier suggestion${e.cleared === 1 ? "" : "s"} cleared`, "round-back": `Kept ${e.restored} earlier suggestion${e.restored === 1 ? "" : "s"} (the round didn't finish)`, fill: `Random fill added ${n}`, candidates: `${e.added} recommendations added`, mandatory: `Must-include ${n}`,
    capacity: `Capacity ${e.from} → ${e.to}`, status: e.status === "COMPLETED" ? "Marked as completed" : "Reopened curation", direction: "Direction edited", reset: "Curation reset", rename: "Renamed", engine: `Recommendations by ${e.mode === "ai" ? "AI" : "Classic"}`,
    confirm: "Kept an auto-filled song", migrated: "Set up", artwork: "Artwork changed", "undo-reset": "Reset undone" })[e.type] || e.type;
}
function dirDetails(pl) {
  const d = pl.direction || {}, f = d.form || {}, ex = d.exclude || {}, lines = [];
  const refs = (d.refs || []).map(getTrack).filter(Boolean); if (refs.length) lines.push("Sounds like: " + refs.map(t => `${t.t} — ${artistsOf(t.a)}`).join("; "));
  if ((d.artists || []).length) lines.push("Reference artists: " + d.artists.map(a => a.name).join(", "));
  const must = pl.order.filter(x => pl.rels[x].mandatory).length; if (must) lines.push(`Must-include: ${must} song${must === 1 ? "" : "s"}`);
  const ln = k => (LANGS.find(x => x[0] === k) || [k, k])[1];
  const tr = []; if ((f.genres || []).length) tr.push(f.genres.map(g => g.name).join(", ")); if ((f.keywords || []).length) tr.push(f.keywords.join(", ")); if ((f.notStyles || []).length) tr.push("no " + f.notStyles.join(" or ")); if ((f.moods || []).length) tr.push(f.moods.join(", ").toLowerCase()); if (f.energy) tr.push(f.energy + " energy");
  if (Array.isArray(f.bpm) && f.bpm[0]) tr.push(`${f.bpm[0]}–${f.bpm[1]} BPM`); else if (f.tempo) tr.push(f.tempo + " tempo");
  if (f.era) tr.push(`${f.era[0]}–${f.era[1]}`); if ((f.langs || []).length) tr.push("in " + f.langs.map(ln).join(" or ")); if ((f.notLangs || []).length) tr.push("nothing in " + f.notLangs.map(ln).join(" or "));
  if (f.explicit === "clean") tr.push("clean only"); if (f.explicit === "explicit") tr.push("explicit preferred");
  if (f.crowd) tr.push("crowd-pleasers"); if (f.gems) tr.push("lesser-known artists and deep cuts"); else if (f.avoidHits) tr.push("skipping the most-played hits"); if (f.preferHits) tr.push("leaning popular"); tr.push(f.versions ? "other versions OK" : "original versions only"); lines.push(tr.join(", "));
  if ((ex.artists || []).length) lines.push("Never: " + ex.artists.map(Artists.nameOf).join(", ")); if ((ex.songs || []).length) lines.push(`Never include: ${ex.songs.length} song${ex.songs.length === 1 ? "" : "s"}`);
  return h("div", {}, lines.map(l => h("p", { class: "small", style: "margin:2px 0", text: l })));
}
function shrink(file) {
  return new Promise((res, rej) => { const fr = new FileReader(); fr.onerror = rej; fr.onload = () => { const im = new Image(); im.onerror = rej; im.onload = () => {
    const s = 320, cv = document.createElement("canvas"); cv.width = cv.height = s; const x = cv.getContext("2d"); const k = Math.max(s / im.width, s / im.height); const w = im.width * k, hh = im.height * k;
    x.drawImage(im, (s - w) / 2, (s - hh) / 2, w, hh); res(cv.toDataURL("image/jpeg", 0.85)); }; im.src = fr.result; }; fr.readAsDataURL(file); });
}
/* lowering capacity below membership needs an explicit choice of songs to remove (CAP-008, AT-020) */
function capacityFlow(id, cap) {
  const pl = S.pls.get(id); const c = Core.counts(pl);
  if (cap === pl.capacity && !pl.legacyOver) return toast("That's already the capacity.");
  if (cap >= c.approved) return act(() => mutate(id, p => Core.setCapacity(p, cap)), `Capacity set to ${cap}.`).then(() => render());
  const excess = c.approved - cap, pick = new Set(); let reason = "";
  sheet({ title: `Remove ${excess} to fit ${cap}`, cls: "tall", onClose: () => render(), build: close => { /* closing without removing puts the picker back */
    const go = btn("", "red", () => { close(); act(() => mutate(id, p => Core.setCapacity(p, cap, [...pick], { reason: reason || null })), `Capacity set to ${cap}. ${pick.size} moved to Rejected.`).then(() => render()); });
    const upd = () => { go.textContent = pick.size >= excess ? `Remove ${pick.size} and set capacity to ${cap}` : `Pick ${excess - pick.size} more`; go.disabled = pick.size < excess; };
    const rs = h("select", { "aria-label": "Reason (optional)", onchange: e => (reason = e.target.value) }, h("option", { value: "", text: "No reason" }), Core.REASONS.flatMap(([g, l]) => l).map(r => h("option", { value: r, text: r })));
    const list = h("div"); rowsInto(list, pl.order.map(getTrack).filter(Boolean), "cap:" + id, t => ({ sel: { checked: false, onchange: on => { on ? pick.add(t.id) : pick.delete(t.id); upd(); } } })); upd();
    return [h("p", { class: "lede", text: `The playlist has ${c.approved} songs. Pick at least ${excess} to remove; they move to Rejected. Nothing is removed until you confirm.` }), h("div", { class: "field" }, h("span", { class: "lbl", text: "Reason (optional)" }), rs), list, h("div", { class: "foot" }, btn("Cancel", "ghost", () => close()), go)];
  } });
}
function fixDir(d) { const e = emptyDir(); d = Object.assign(e, clone(d || {})); d.exclude = Object.assign({ artists: [], songs: [] }, d.exclude || {}); d.form = Object.assign(emptyDir().form, d.form || {}); return d; }
/* editing direction preserves curation by default; reset needs explicit confirmation (EDIT-006/007) */
function directionSheet(id) {
  const pl = S.pls.get(id);
  const st = { dir: fixDir(pl.direction), must: [], mustLocked: pl.order.filter(x => pl.rels[x].mandatory), unmust: [] };
  sheet({ title: "Edit creative direction", cls: "tall", build: close => [h("p", { class: "lede", text: "Changes guide future Recalibrate and Random fill. Nothing runs by itself." }), dirEditor(st, "edit", { engine: () => S.pls.get(id).engine }),
    h("div", { class: "foot" }, btn("Cancel", "ghost", () => close()), btn("Save", "red", () => { if (!st.validate()) return; close(); saveDirection(id, st); }))] });
}
function saveDirection(id, st) {
  const pl = S.pls.get(id); const c = Core.counts(pl);
  const tracks = () => [...st.dir.refs, ...st.must, ...st.dir.exclude.songs].map(getTrack).filter(Boolean);
  const apply = (p, reset) => {
    st.unmust.forEach(x => { if (p.rels[x]) p.rels[x].mandatory = false; });
    Core.editDirection(p, clone(st.dir), { reset });
    if (st.must.length) Core.addMandatory(p, st.must, getTrack);
  };
  sheet({ title: "Keep your curation?", build: close => [
    h("p", { class: "lede", text: "Keeping it saves the new direction and leaves every approved, waiting and rejected song as it is." }),
    h("div", { class: "foot" }, btn("Reset curation…", "danger", async () => {
      const preview = clone(pl);
      try { apply(preview, true); } catch (e) { return toast(e.message); }
      close();
      const mand = preview.order.length, cleared = pl.order.filter(x => !preview.order.includes(x)).length;
      const ok = await confirmSheet({ title: "Reset this playlist's curation?", ok: "Reset curation", text: `This clears ${plural(cleared, "song")} from the playlist (keeping ${plural(mand, "must-include song")}), ${plural(c.pending, "recommendation")}, and ${plural(c.rejected, "rejection")} with their reasons, so rejected songs can be suggested again. The status goes back to In progress. Name, capacity and the new direction stay. Other playlists aren't touched. You can undo it once from this playlist's Settings.` });
      if (!ok) return;
      const undo = { store: "kv", key: "snap:" + id };
      const r = await act(() => mutate(id, p => {
        if (pl.updatedAt !== p.updatedAt) throw new Core.OpError("STALE", "This playlist changed. Review it before resetting.");
        undo.value = clone(p);
        apply(p, true);
      }, { tracks, also: [undo], quiet: true }), "Curation reset. Tap Recalibrate when you want fresh recommendations.");
      if (r !== undefined) {
        S.snaps.set(id, undo.value);
        const j = S.jobs.get(id); if (j) j.stop = true;
      }
      render();
    }), btn("Keep curation and save", "red", () => { close(); const j = S.jobs.get(id); if (j) j.stop = true; /* a run in progress was using the old direction */
      act(() => mutate(id, p => apply(p, false), { tracks }), j ? "Direction saved; the run in progress was stopped because it used the old direction. Tap Recalibrate to use the new one." : "Direction saved. Your curation is unchanged.").then(() => render()); }, { autofocus: true }))] });
}
async function undoReset(id) {
  const saved = await DB.get("kv", "snap:" + id);
  const snap = saved.value;
  if (!snap) { if (!saved.failed) S.snaps.delete(id); render(); return toast("The undo copy is unavailable."); }
  const ok = await confirmSheet({ title: "Undo the last reset?", text: "Brings back the songs, recommendations, rejections, direction and status from just before the reset. Anything done since the reset is replaced.", ok: "Undo reset" }); if (!ok) return;
  if (!S.pls.get(id)) return; const j = S.jobs.get(id); if (j) j.stop = true;
  /* through mutate, like every other change: it starts from the newest saved copy, so its history is kept and the new epoch is past any
     other tab's (a run that tab started before can't save into the restored playlist) */
  try { await mutate(id, p => {
      if (snap.epoch + 1 !== p.epoch) throw new Core.OpError("STALE", "The reset changed. Reopen Settings.");
      const back = clone(snap); back.epoch = p.epoch + 1; back.history = p.history.concat([{ at: Date.now(), type: "undo-reset" }]);
      for (const k of Object.keys(p)) delete p[k]; Object.assign(p, back); }, { also: [{ store: "kv", key: "snap:" + id, del: true }], quiet: true });
    S.snaps.delete(id); toast("Reset undone."); render(); }
  catch (e) { toast(e.message || "Couldn't undo. Nothing changed."); }
}
async function deletePlaylist(id) {
  const pl = S.pls.get(id); if (!pl) return;
  const ok = await confirmSheet({ title: `Delete “${pl.name}”?`, text: "This removes the playlist with its recommendations, rejections and feedback. It can't be undone, so save a backup first if you might want it back. Other playlists keep all their songs.", ok: "Delete playlist" }); if (!ok) return;
  const j = S.jobs.get(id); if (j) j.stop = true;
  const was = S.meta.order.slice(); S.meta.order = was.filter(x => x !== id);
  try { await saveMeta([{ store: "kv", key: "pl:" + id, del: true }, { store: "kv", key: "snap:" + id, del: true }]); }
  catch (e) { if (!S.meta.order.includes(id)) S.meta.order.splice(Math.min(Math.max(was.indexOf(id), 0), S.meta.order.length), 0, id); return toast(e.message || "Couldn't delete. Nothing changed."); }
  S.pls.delete(id); S.snaps.delete(id); S.reports.delete(id); if (Engines.dropTrace) Engines.dropTrace(id); announce({ t: "del", id }); toast(`Deleted “${pl.name}”.`); go("#/");
}

/* ---------- global settings ---------- */
async function forgetConnection(which, original) {
  const ai = which !== "lastfm" && which !== "spotify";
  try {
    await saveMeta([], draft => {
      const group = ai ? draft.ai : draft.keys;
      const current = group[which];
      if (current && (ai ? current.key : which === "spotify" ? current.id : current) !== original)
        throw new Error("Connection changed");
      delete group[which];
    });
  } catch { toast("Removal failed. The connection is still saved. Please retry."); return; }
  if (which === "lastfm") Catalog.SETTINGS.lastfm = null;
  if (which === "spotify") Spotify.configure({ id: null, tok: null });
  S.ui.keyEdit = null; toast(which === "spotify" ? "Spotify removed." : "Key removed."); render();
}
function vSettings(v) {
  setTop("Settings", h("span", { text: "Everything is saved in this browser" }), "#/");
  const m = h("main", { class: "wrap" }); v.append(m);
  const ai = h("div", { class: "card" }, h("h2", { class: "sec", text: "AI connections" }), h("p", { class: "lede", text: "Keys stay in this browser and are only sent to that service. Each playlist chooses Classic or AI in its own settings." })), wip = [];
  for (const [k, p] of Object.entries(Engines.PROVIDERS)) {
    if (p.wip) { wip.push(k === "claude" ? "Claude" : "ChatGPT"); continue; }
    const a = S.meta.ai[k] || {}; const key = h("input", { type: "password", autocomplete: "off", placeholder: a.key ? "Key saved · paste a new one to replace it" : "Paste your key", "aria-label": p.label + " key" });
    const stat = h("p", { class: "small", "aria-live": "polite", text: a.key ? `Connected. ${plural((a.models || []).length, "model")} available${a.memo && a.memo.model ? `; answering lately: ${a.memo.model}` : ""}.` : "Not set up" });
    if (a.key && p.quota) p.quota(a.key).then(q => { if (q && document.contains(stat)) stat.textContent += ` ${q.remaining} of ${q.limit} free requests left today.`; });
    const save = async () => { const v2 = key.value.trim() || a.key; if (!v2) return toast("Paste a key first."); stat.textContent = "Checking the key…";
      try { const models = await p.models(v2); if (!models.length) throw new Core.OpError("AI", "That key works but no usable models came back.");
        await saveMeta([], m => { m.ai[k] = { key: v2, models, model: "auto", memo: {} }; }); stat.textContent = `Key works. Checking which of your ${models.length} models are answering…`;
        if (p.noProbe) { const q = p.quota ? await p.quota(v2) : null; S.meta.ai[k].quota = q ? Object.assign(q, { at: Date.now() }) : null; await saveMeta(); S.ui.keyEdit = null; toast(`${p.label.replace(/ \(.*\)/, "")} connected.${q ? ` ${q.remaining} of ${q.limit} free requests left today.` : ""}`, 6000); render(); return; }
        const ctx = aiCtx({ provider: k, model: "auto" }); const m = await Engines.workingModel(ctx, p); S.ui.keyEdit = null; toast(`${p.label.replace(/ \(.*\)/, "")} connected. Answering now: ${m}.`, 6000); render(); }
      catch (e) { stat.textContent = e.message || "The key didn't work."; if (!stat.isConnected) toast(stat.textContent); } };
    /* connected: its status and one "⋯" (check, replace, remove); not set up: where to get a key, the box and one button */
    const editing = !a.key || S.ui.keyEdit === k;
    ai.append(h("div", { class: "prov" }, h("div", { class: "nm" }, p.label, a.key ? h("span", { class: "tag", text: "Connected" }) : null,
        a.key ? moreBtn(p.label + " options", p.label, [["Check the key again", save, { ic: "undo" }], ["Replace the key", () => { S.ui.keyEdit = k; render(); }, { ic: "edit" }],
          ["Remove the key", () => forgetConnection(k, a.key), { ic: "trash", danger: true }]]) : null),
      editing ? h("p", { class: "small" }, p.note + " · ", h("a", { class: "lnk", href: p.keyUrl, target: "_blank", rel: "noopener noreferrer", text: "Get a key ↗" })) : null,
      editing ? h("div", { class: "inl" }, key, btn(a.key ? "Replace" : "Save key", "sm", save)) : null, stat));
  }
  if (wip.length) ai.append(h("p", { class: "small", text: `Using your ${wip.join(" or ")} subscription instead of a key is coming later.` }));
  m.append(ai);
  /* Last.fm: optional, with the user's own free key, kept in this browser like the AI keys */
  const lf = (S.meta.keys || {}).lastfm || null, lfEdit = !lf || S.ui.keyEdit === "lastfm";
  const lkey = h("input", { type: "password", autocomplete: "off", placeholder: lf ? "Paste the new key" : "Paste your API key", "aria-label": "Last.fm API key" });
  const lstat = h("p", { class: "small", "aria-live": "polite", text: lf ? "Classic also uses what Last.fm listeners play together and how they tag songs." : "" });
  const lsave = async () => { const v = lkey.value.trim() || lf; if (!v) return toast("Paste a key first."); lstat.textContent = "Checking the key…";
    try { if (!(await Catalog.LastFm.check(v))) throw new Error("Last.fm didn't answer with that key."); await saveMeta([], m => { m.keys.lastfm = v; }); Catalog.SETTINGS.lastfm = v; S.ui.keyEdit = null; toast("Last.fm connected."); render(); }
    catch (e) { lstat.textContent = e.code === 10 || e.code === 26 ? "That key wasn't accepted. Copy the API key (not the shared secret) from your Last.fm API account page." : (e.message || "Couldn't reach Last.fm. Try again."); } };
  m.append(h("div", { class: "card" }, h("div", { class: "hrow" }, h("h2", { class: "sec", text: "Last.fm" }), lf ? h("span", { class: "tag", text: "Connected" }) : null,
      lf ? moreBtn("Last.fm options", "Last.fm", [["Check the key again", lsave, { ic: "undo" }], ["Replace the key", () => { S.ui.keyEdit = "lastfm"; render(); }, { ic: "edit" }],
        ["Remove the key", () => forgetConnection("lastfm", lf), { ic: "trash", danger: true }]]) : null),
    lfEdit ? h("p", { class: "lede", text: "Optional. With your own free key, Classic also uses what Last.fm listeners play together and how they tag songs and artists. The key stays in this browser." }) : null,
    lfEdit ? h("p", { class: "small" }, "Free from your Last.fm account (non-commercial use) · ", h("a", { class: "lnk", href: "https://www.last.fm/api/account/create", target: "_blank", rel: "noopener noreferrer", text: "Get a key ↗" })) : null,
    lfEdit ? h("div", { class: "inl" }, lkey, btn(lf ? "Replace" : "Save key", "sm", lsave)) : null, lstat));
  m.append(spotifyCard());
  m.append(h("div", { class: "card" }, h("h2", { class: "sec", text: "Never suggest" }), h("p", { class: "lede", text: "Artists no playlist should ever suggest, as lead or featured. Pick the artist you mean: other artists with the same name stay allowed." }),
    banEditor(S.meta.never, { label: "Artists", onchange: () => act(() => saveMeta(), "Saved.") })));
  const cc = h("select", { "aria-label": "Apple Music store", onchange: async () => {
    const country = cc.value; cc.disabled = true;
    try { await saveMeta([], m => { m.country = country; }); Catalog.SETTINGS.country = S.meta.country; toast("Saved."); }
    catch { cc.value = S.meta.country; toast("Store change failed. Your previous store is still selected."); }
    finally { cc.disabled = false; }
  } });
  Catalog.STORES.forEach(([k, l]) => { const o = h("option", { value: k, text: l }); if (k === Catalog.store()) o.selected = true; cc.append(o); });
  m.append(h("div", { class: "card" }, h("h2", { class: "sec", text: "Search and samples" }), h("div", { class: "field" }, h("label", { text: "Apple Music store (for songs Deezer doesn't carry and their samples)" }), cc)));
  const inp = h("input", { type: "file", accept: ".json,application/json", hidden: true, onchange: e => { const f = e.target.files[0]; if (f) restoreBackup(f); e.target.value = ""; } });
  /* one button: save a copy or bring one back */
  m.append(h("div", { class: "card" }, h("h2", { class: "sec", text: "Research" }), h("p", { class: "lede", text: "A blind test of two ways of finding songs: you rate songs against an intent you write down, without knowing which method found them. Opt-in; it loads about 16 MB of song data when you build a round." }),
    h("div", { class: "btns" }, btn("Blind assessment", "", () => go("#/assess"), { ic: "spark" }))));
  m.prepend(h("div", { class: "card" }, h("h2", { class: "sec", text: "Backup" }), h("p", { class: "lede", text: "Save a copy now and then, or use it to move your playlists to another device. Keys and sign-ins aren't included." }),
    h("div", { class: "btns" }, btn("Backup", "", () => menuSheet("Backup", [["Save a backup", saveBackup, { ic: "dl", hint: "Downloads a file with every playlist" }],
      ["Restore from a backup", () => inp.click(), { ic: "undo", hint: "Replaces what's in this browser with the file's playlists" }]]), { ic: "dl" }), inp)));
  const sm = h("p", { class: "lede" }, "Erases every playlist, decision and key in this browser and sets ", h("b", { text: "MIXER" }), " up fresh." + (DB.mode === "ls" ? " (This browser is using simpler storage.)" : ""));
  m.append(h("div", { class: "card" }, h("h2", { class: "sec", text: "Start over" }), sm, btn("Erase everything in this browser", "danger", eraseAll, { ic: "trash" })));
  m.append(h("p", { class: "small", style: "margin-top:20px" }, "Songs and samples from Deezer and Apple Music" + (Spotify.ready() ? ", song matching from Spotify" : "") + ". Music data from MusicBrainz, ListenBrainz, Discogs, Wikidata, ReccoBeats and LRCLIB", S.meta.keys.lastfm ? h("span", {}, ", and ", h("a", { class: "lnk", href: "https://www.last.fm", target: "_blank", rel: "noopener noreferrer", text: "Last.fm" })) : null, "."));
}
/* Spotify: optional, with the user's own developer app. Only the Client ID (public by design) and the sign-in are kept, in this browser */
function spotifyCard() {
  const sp = S.meta.keys.spotify || null, on = Spotify.ready(), uri = Spotify.redirectUri(), editing = !on && (!sp || S.ui.keyEdit === "spotify");
  const idIn = h("input", { type: "text", autocomplete: "off", spellcheck: "false", placeholder: sp ? "Client ID saved · paste a new one to replace it" : "Paste your Client ID", "aria-label": "Spotify Client ID" });
  const stat = h("p", { class: "small", "aria-live": "polite", text: S.ui.spBusy ? "Finishing the Spotify sign-in…" : on ? `Connected${sp.name ? " as " + sp.name : ""}.` : "" });
  /* one button saves the Client ID (a new one, or the one already saved) and goes to Spotify's sign-in */
  const connect = async () => { const v = idIn.value.trim().toLowerCase() || (sp && sp.id) || "";
    if (!/^[0-9a-f]{32}$/.test(v)) return (stat.textContent = "A Client ID is 32 letters and numbers, from your app's page in the Spotify dashboard. Use the Client ID, not the Client secret.");
    if (!sp || sp.id !== v) { try { await saveMeta([], m => { m.keys.spotify = { id: v }; }); }
      catch { stat.textContent = "Couldn’t save the client ID. Try again."; return; }
      Spotify.configure({ id: v, tok: null }); }
    stat.textContent = "Opening Spotify…"; try { await Spotify.connect("#/settings"); } catch (e) { stat.textContent = e.message; } };
  const remove = () => forgetConnection("spotify", sp.id);
  const copy = btn("Copy", "ghost sm", async () => { try { await navigator.clipboard.writeText(uri); toast("Copied."); } catch { toast("Couldn't copy. Select the address and copy it."); } });
  /* once set up, the rest sits in one "⋯" */
  const menu = sp ? moreBtn("Spotify options", "Spotify", [on ? ["Disconnect", () => { Spotify.disconnect(); toast("Disconnected from Spotify."); render(); }, { ic: "x", hint: "Signs out; the Client ID stays" }] : null,
    !on && !editing ? ["Use another Client ID", () => { S.ui.keyEdit = "spotify"; render(); }, { ic: "edit" }] : null, ["Remove Spotify", remove, { ic: "trash", danger: true, hint: "Forgets the Client ID and the sign-in" }]]) : null;
  const card = h("div", { class: "card" }, h("div", { class: "hrow" }, h("h2", { class: "sec", text: "Spotify" }), on ? h("span", { class: "tag", text: "Connected" }) : null, menu));
  if (editing) card.append(h("p", { class: "lede", text: "Optional. With your own free Spotify app, MIXER finds each song on Spotify exactly, you can start a playlist from your Spotify songs, and save playlists to your Spotify. Spotify allows this for Premium accounts, up to 5 people you add in its dashboard." }),
    h("ol", { class: "small steps" },
      h("li", {}, "Create an app in the ", h("a", { class: "lnk", href: "https://developer.spotify.com/dashboard", target: "_blank", rel: "noopener noreferrer", text: "Spotify developer dashboard ↗" }), " and tick Web API."),
      h("li", {}, "Add this Redirect URI exactly:", h("span", { class: "urirow" }, h("code", { class: "uri", text: uri }), copy)),
      h("li", { text: "Paste the app's Client ID here (not the Client secret) and connect." })),
    h("div", { class: "inl" }, idIn, btn("Connect", "sm", connect)));
  else if (!on && !S.ui.spBusy) card.append(h("div", { class: "btns" }, btn("Connect Spotify", "", connect)));
  card.append(stat);
  return card;
}
function spotifySetup() {
  const sp = S.meta.keys.spotify || null;
  Spotify.configure({ id: sp && sp.id, tok: sp && sp.tok || null, save: tok => { const cur = S.meta.keys.spotify; if (!cur) return; const nx = Object.assign({}, cur, { tok }); if (!tok) delete nx.tok, delete nx.name;
    S.meta.keys = Object.assign({}, S.meta.keys, { spotify: nx }); saveMeta().catch(() => toast("Spotify sign-in changes could not be saved. Please retry.")); },
    fresh: async () => { const r = await DB.get("kv", "meta"); return (r.found && r.value && r.value.keys && r.value.keys.spotify && r.value.keys.spotify.tok) || null; } });
}
/* back from Spotify's sign-in page. The address is cleaned right away (before the first wait), so the app opens at once; the
   sign-in finishes in the background and Settings updates when it's done. Nothing here may hold up the app starting */
async function spotifyReturn() {
  if (!/[?&](code|error)=/.test(location.search)) return;
  S.ui.spBusy = true; let r = null; try { r = await Spotify.finish(); } catch (e) { r = { error: e.message || "The Spotify sign-in didn't finish. Try again." }; } finally { S.ui.spBusy = false; }
  const redraw = () => { if (S.route && S.route.v === "settings" && !typing()) render(); };
  if (!r) return redraw();
  if (r.error) { redraw(); return toast(r.error === "invalid_client" ? "Spotify didn't recognise the Client ID." : /redirect/i.test(r.error) ? "Spotify needs the Redirect URI from Settings added to your app exactly." : r.error, 7000); }
  toast("Spotify connected."); redraw();
  /* the account name, only for showing who's connected */
  try { const me = await Spotify.me(); if (S.meta.keys.spotify) { S.meta.keys.spotify.name = me.display_name || me.id; await saveMeta(); redraw(); } }
  catch (e) { if (e.status === 403) toast("Spotify connected, but it refused your account: in development mode, add your Spotify email under User Management in the app's dashboard.", 9000); }
}
async function saveBackup() {
  const meta = clone(S.meta); delete meta.ai; delete meta.keys; /* keys never go in a backup */
  const assess = typeof asAll === "function" ? await asAll().catch(() => []) : []; /* blind-assessment rounds, as recorded */
  const data = { app: "prendete-mix", v: 3, at: Date.now(), meta, playlists: [...S.pls.values()], snaps: [...S.snaps.entries()], tracks: [...S.tr.values()].map(slimTrack), assess };
  download(`mixer-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data), "application/json"); toast("Backup saved.");
}
/* settings from outside this session (a backup, an old save): keep the right types so no screen trips on them */
function fixMeta(m, defaults = {}) {
  const o = Object.assign({ v: 3, order: [], never: [], country: "us", ai: {} }, defaults, m && typeof m === "object" && !Array.isArray(m) ? m : {});
  o.order = Array.isArray(o.order) ? o.order.filter(x => typeof x === "string") : [];
  o.never = Array.isArray(o.never) ? o.never : typeof o.never === "string" ? [o.never] : [];
  o.never = o.never.filter(e => (typeof e === "string" && e.trim()) || (e && typeof e === "object" && typeof e.name === "string" && e.name.trim()));
  if (typeof o.country !== "string" || !/^[a-z]{2}$/.test(o.country)) o.country = "us";
  delete o.autoNext; delete o.loopV; /* the old "play the next sample" setting: samples always repeat now */
  if (!o.ai || typeof o.ai !== "object" || Array.isArray(o.ai)) o.ai = {};
  if (!o.keys || typeof o.keys !== "object" || Array.isArray(o.keys)) o.keys = {}; if (typeof o.keys.lastfm !== "string") delete o.keys.lastfm;
  const sp = o.keys.spotify; if (!sp || typeof sp !== "object" || typeof sp.id !== "string" || !/^[0-9a-f]{32}$/.test(sp.id)) delete o.keys.spotify;
  else if (sp.tok && (typeof sp.tok !== "object" || typeof sp.tok.rt !== "string")) delete sp.tok;
  delete o.unsorted; /* songs the old app left unsorted: that screen is gone */
  return o;
}
async function restoreBackup(file) {
  let data; try { data = JSON.parse(await file.text()); } catch { return toast("That file isn't a backup from this app."); }
  if (!data || data.app !== "prendete-mix" || !Array.isArray(data.playlists)) return toast("That file isn't a backup from this app.");
  try { data.playlists.forEach(Core.checkShape); } catch (e) { return toast(`The backup is damaged: ${e.code === "SHAPE" ? e.message : String(e.message || e).replace(/\.$/, "").toLowerCase()}. Nothing changed.`); }
  if (new Set(data.playlists.map(p => p.id)).size !== data.playlists.length) return toast("The backup is damaged: two playlists in it share an ID. Nothing changed.");
  const when = Number.isFinite(new Date(data.at).getTime()) ? new Date(data.at).toLocaleString() : "an unknown date";
  // Build the preview and the eventual write from the same validated records.
  const valid = new Map();
  for (const raw of Array.isArray(data.tracks) ? data.tracks : []) {
    const t = Core.checkTrack(raw); if (t && t.t.trim()) valid.set(t.id, t);
  }
  data.snaps = (Array.isArray(data.snaps) ? data.snaps : []).filter(x => {
    if (!Array.isArray(x) || !data.playlists.some(p => p.id === x[0]) || x[1]?.id !== x[0]) return false;
    try { Core.checkShape(x[1]); return true; } catch { return false; }
  });
  const gone = new Set(), affected = new Set();
  const keep = (id, p) => {
    if (!valid.has(id)) {
      const local = S.tr.get(id);
      if (local?.t?.trim() && Core.checkTrack(clone(local))) valid.set(id, clone(local));
    }
    if (valid.has(id)) return true;
    gone.add(id); affected.add(p.name); return false;
  };
  for (const p of [...data.playlists, ...data.snaps.map(x => x[1])]) {
    for (const id of Object.keys(p.rels)) if (!keep(id, p)) delete p.rels[id];
    p.order = p.order.filter(id => p.rels[id]);
    p.direction.refs = p.direction.refs.filter(id => keep(id, p));
    p.direction.exclude.songs = p.direction.exclude.songs.filter(id => keep(id, p));
    if (p.cleared) p.cleared.rels = p.cleared.rels.filter(([id]) => keep(id, p));
    Core.validate(p);
  }
  data.tracks = [...valid.values()];
  const warn = gone.size ? ` ${plural(gone.size, "song")} in it ${gone.size === 1 ? "has" : "have"} no details saved. These entries will be omitted from ${[...affected].join(", ")}. Cancel to keep your current library.` : "";
  /* assessment rounds are records of what was rated: the backup's are added, and none in this browser is removed */
  const rounds = (Array.isArray(data.assess) ? data.assess : []).map(x => { try { return typeof Assess !== "undefined" ? Assess.unseal(x) : null; } catch { return null; } }).filter(x => typeof Assess !== "undefined" && Assess.isRound(x));
  const mine = typeof asAll === "function" ? await asAll().catch(() => []) : []; const addR = rounds.filter(x => !mine.some(y => y.id === x.id));
  const rTxt = mine.length || addR.length ? ` Assessment rounds are kept${addR.length ? `, and ${plural(addR.length, "round")} from the backup ${addR.length === 1 ? "is" : "are"} added` : ""}.` : "";
  const ids = new Set(data.playlists.map(p => p.id)), meta = fixMeta(data.meta);
  meta.order = [...new Set([...meta.order.filter(id => ids.has(id)), ...ids])];
  Object.assign(meta, { ai: S.meta.ai, keys: S.meta.keys, bansV2: 1 });
  const count = data.playlists.reduce((s, p) => s + p.order.length, 0);
  const existing = [...S.pls.values()].map(p => p.name);
  const summary = existing.length ? ` Replaces ${existing.join(", ")} on this device.` : "";
  const ok = await confirmSheet({ title: "Restore this backup?", safe: true,
    text: `Backup from ${when} with ${plural(ids.size, "playlist")} and ${plural(count, "approved song")}.${summary} Your keys and sign-ins stay on this device.${rTxt}${warn}`,
    ok: gone.size ? "Restore with omissions" : "Replace with backup" }); if (!ok) return;
  for (const j of S.jobs.values()) j.stop = true;
  const ops = [...S.pls.keys()].map(k => ({ store: "kv", key: "pl:" + k, del: true })).concat([...S.snaps.keys()].map(k => ({ store: "kv", key: "snap:" + k, del: true })),
    data.playlists.map(p => ({ store: "kv", key: "pl:" + p.id, value: p })), data.snaps.map(([k, v]) => ({ store: "kv", key: "snap:" + k, value: v })), data.tracks.map(t => ({ store: "tracks", value: t })), [{ store: "kv", key: "meta", value: meta }],
    addR.map(x => ({ store: "kv", key: "assess:" + x.id, value: x })), addR.length ? [{ store: "kv", key: "assess:index", value: mine.map(x => x.id).concat(addR.map(x => x.id)) }] : []);
  /* under the settings lock, so a settings save in another tab lands before the restore or after it, never in between */
  const write = () => DB.tx(ops);
  try { await (navigator.locks && navigator.locks.request ? navigator.locks.request("mixer-meta", write) : write()); } catch (e) { return toast(e.message || "Couldn't restore. Nothing changed."); }
  announce({ t: "reload" }); toast("Backup restored."); setTimeout(() => { location.hash = "#/"; location.reload(); }, 600);
}
async function eraseAll() {
  const ok = await confirmSheet({ title: "Erase everything?", text: "Deletes all playlists, decisions, keys, sign-ins and assessment rounds in this browser. Save a backup first if you might want them.", ok: "Erase everything" }); if (!ok) return;
  for (const j of S.jobs.values()) j.stop = true; announce({ t: "reload" });
  try { if (DB.mode === "idb") { DB.close(); await new Promise(r => { const q = indexedDB.deleteDatabase("prendete-mix"); q.onsuccess = q.onerror = () => r(); setTimeout(r, 4000); }); } Object.keys(localStorage).filter(k => k.startsWith("pmx:")).forEach(k => localStorage.removeItem(k)); } catch {}
  location.hash = "#/"; location.reload();
}

/* ---------- background jobs (scoped to one playlist; OPS-004..013) ---------- */
function engineFor(pl) {
  const e = pl.engine || { mode: "classic" };
  if (e.mode !== "ai") return { impl: Engines.Classic };
  const p = Engines.PROVIDERS[e.provider];
  if (!p || p.wip) return { err: `${p ? p.label : "That AI connection"} is coming next. For now pick Gemini or OpenRouter, or switch this playlist to Classic.` };
  if (!aiReady(e.provider)) return { err: `Add your ${p.label} key in Settings, or switch this playlist to Classic.` };
  return { impl: Engines.AI, ai: aiCtx(e) };
}
const targetFor = pl => Math.min(40, Math.max(20, Core.counts(pl).available + 10));
function report(id, text, o = {}) {
  S.reports.set(id, Object.assign({ text }, o)); const pl = S.pls.get(id);
  /* while you're typing on that screen the note waits for the next re-draw; a toast says it now */
  if (S.route.v === "pl" && S.route.id === id && !typing()) render(); else if (pl) toast(`${pl.name}: ${text}`, 6000);
}
async function startJob(id, kind, opt = {}) {
  const pl = S.pls.get(id); if (!pl) return; if (S.jobs.has(id)) return toast("Already working on this playlist.");
  const eng = engineFor(pl);
  if (eng.err) return report(id, eng.err, { err: true, action: h("span", {}, h("a", { class: "lnk", href: "#/settings", text: "Open Settings" }), " · ", h("button", { class: "lnk", type: "button", text: "Use Classic for this playlist", onclick: () => act(() => mutate(id, p => { p.engine = { mode: "classic" }; Core.log(p, "engine", { mode: "classic" }); }), "Switched to Classic.").then(() => { S.reports.delete(id); render(); }) })) });
  if (Engines.dropTrace) Engines.dropTrace(id); /* the trace shows this job or nothing: an AI run leaves no older Classic trace behind */
  const job = { kind, msg: kind === "fill" ? "Getting ready to fill…" : "Getting ready…", stop: false, epoch: pl.epoch, rev: pl.dirRev || 0, found: 0 }; S.jobs.set(id, job); S.reports.delete(id);
  const say = t => { job.msg = t; const e = $("#jobmsg"); if (e && S.route.id === id && !job.stop) e.textContent = t; };
  /* requests that failed during this run: a shortfall then may be the network's doing, not a sign that nothing else fits */
  refresh(id); /* before the run is counted, so a throw here can't leave it open */
  const net = Catalog.netRun ? Catalog.netRun() : null;
  const netNote = short => { if (!net || !short) return ""; const n = net.get();
    return n.failed > 0 ? ` ${plural(n.failed, "request")} to Deezer or the song table failed during this run (of ${n.asked}${n.shared ? ", counting another run that was going at the same time" : ""}), so songs that fit may have been missed. Try again in a little while.` : ""; };
  const ctx = { latest: () => S.pls.get(id) || null, getTrack, never: S.meta.never, saveTracks, ai: eng.ai, stopped: () => job.stop || !S.pls.has(id) };
  let round = null; /* Recalibrate's cleared suggestions, to put back if the round fails or is stopped before adding anything */
  const putBack = async () => { if (!round || !round.rels.length || job.found) return 0; const r = await mutate(id, p => Core.restoreUndecided(p, round, getTrack)).catch(() => []); round = null; return (r || []).length; };
  try {
    if (kind === "fill") {
      const open = Core.counts(S.pls.get(id)).available, slots = opt.n > 0 ? Math.min(opt.n, open) : open; /* as many as chosen, never more than are open */
      const r = await eng.impl.fill(ctx, slots, { onProgress: say, stopped: ctx.stopped });
      if (!S.pls.has(id)) return;
      if (job.stop) { report(id, "Stopped. Nothing was added."); return; } /* Random fill approves songs: stopping it means none */
      const why = new Map(r.fresh.map(x => [x.t.id, x.why])); const fresh = new Map(r.fresh.map(x => [x.t.id, x.t]));
      const gt = x => getTrack(x) || fresh.get(x);
      const ok = (p, x) => Engines.finalOk(gt(x), p, S.meta.never, gt); /* the current direction, whichever route the pick came by */
      const got = await mutate(id, p => { const a = Core.fillCommit(p, r.picks.filter(x => ok(p, x.id)).concat(r.fresh.filter(x => ok(p, x.t.id)).map(x => ({ id: x.t.id, isNew: true }))), gt, slots); a.forEach(x => { if (why.get(x)) p.rels[x].why = why.get(x); }); return a; },
        { epoch: job.epoch, rev: job.rev, tracks: a => a.map(x => fresh.get(x)).filter(Boolean), quiet: true, cancelled: () => job.stop }).catch(e => { if (e && e.code === "STOPPED") return null; throw e; });
      if (!got) { report(id, "Stopped. Nothing was added."); return; }
      const left = Core.counts(S.pls.get(id)).available;
      const via = eng.ai && eng.ai.used ? ` Model: ${eng.ai.used}.` : "";
      report(id, (got.length ? `Random fill added ${plural(got.length, "song")}${left ? `. ${plural(left, "open spot")} left${got.length < slots ? ": not enough songs that fit turned up, so the rest stay open" : ""}` : ". The playlist is full"}.${(r.missing || []).length ? ` ${plural(r.missing.length, "AI suggestion")} couldn't be found in the catalog and ${r.missing.length === 1 ? "was" : "were"} left out.` : ""}`
        : "Random fill didn't find songs that fit well enough, so nothing was added.") + netNote(got.length < slots) + via);
    } else {
      /* Rotate the waiting queue. A failed run can still restore it. */
      round = await mutate(id, p => Core.clearUndecided(p, { keep: true, getTrack }), { epoch: job.epoch, rev: job.rev });
      if (!S.pls.has(id)) return;
      const cleared = round.ids;
      const batchId = "b" + Date.now().toString(36); const target = targetFor(S.pls.get(id));
      const seen = new Set(); /* this round only, in memory: a song skipped during the run isn't offered again by the same run */
      const r = await eng.impl.generate(ctx, { target, onProgress: say, stopped: ctx.stopped,
        onBatch: async list0 => {
          if (job.stop) return { added: 0, addedIds: [] }; /* after Stop, results still on their way aren't saved */
          const list = list0.filter(x => !seen.has(x.t.id)); list.forEach(x => seen.add(x.t.id));
          const nt = new Map(list.map(x => [x.t.id, x])); const gt = x => getTrack(x) || (nt.get(x) && nt.get(x).t);
          const res = await mutate(id, p => { const a = Core.appendCandidates(p, list.map(x => x.t).filter(t => Engines.finalOk(t, p, S.meta.never, gt)) /* the same last check as every route */, { batchId, source: kind }, gt); a.added.forEach(x => { if (nt.get(x).why) p.rels[x].why = nt.get(x).why; }); return a; },
            { epoch: job.epoch, rev: job.rev, round: round.round, tracks: a => a.added.map(x => nt.get(x).t), cancelled: () => job.stop }).catch(e => { if (e && e.code === "STOPPED") return null; throw e; });
          if (!res) return { added: 0, addedIds: [] };
          job.found += res.added.length; return { added: res.added.length, addedIds: res.added };
        } });
      const miss = (r.missing || []).length;
      const stopped = job.stop && S.pls.has(id);
      const backN = stopped ? await putBack() : 0; /* stopped before anything was added: as if it never ran */
      if (!stopped && round && S.pls.has(id)) { const rn = round.round; await mutate(id, p => Core.roundDone(p, rn), { quiet: true, round: rn, epoch: job.epoch, rev: job.rev }); } /* it ended: its cleared queue is no longer handed on */
      const via = eng.ai && eng.ai.used ? ` Model: ${eng.ai.used}.` : "";
      /* Classic's reading of the starting songs: what they share and what varies (each part's own when the playlist was built in parts) */
      const readOne = (rd, label) => !rd ? "" : (label ? `${label}: ` : "") + [rd.shared.length ? rd.shared.join(", ") : "", rd.varies.length ? `varying in ${rd.varies.join(", ")}` : ""].filter(Boolean).join("; ");
      const rdText = r && r.reading ? readOne(r.reading) : r && r.parts ? r.parts.filter(x => x.reading).map(x => readOne(x.reading, x.label)).join(". ") : "";
      const reading = rdText ? ` What your songs share, as Classic read them: ${rdText}.` : "";
      /* a mood in the direction that the playlist's own songs don't have: the songs decided (engines: moodAside) */
      const aside = r && r.moodAside && r.moodAside.length ? ` Your songs don't sound ${r.moodAside.map(m => `“${m.toLowerCase()}”`).join(" or ")}, so Classic followed the songs instead.` : "";
      /* a ruled-out style: how the added songs were checked against it (the song's own tags, its artist's only, or nothing to go on) */
      /* songs whose own listener tags showed the style were never added; a song's tags staying silent about it proves nothing, so the
         added ones were cleared, at best, by their artist's reading */
      const sc = r && r.styleCheck, scN = sc ? (sc.sound || 0) + (sc.artistSound || 0) + sc.artist + sc.none + (sc.tags || 0) : 0;
      const andList = a => (a.length <= 1 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]);
      const styleNote = scN ? ` Against “no ${sc.names.join(" or ")}”: ${andList([sc.sound ? `${sc.sound} checked by how the song itself sounds` : "", sc.artistSound ? `${sc.artistSound} by how one of the artist's songs sounds (not the song itself)` : "", sc.artist ? `${sc.artist} cleared only by what's known about the artist` : "", sc.tags ? `${sc.tags} only because the song's own tags don't name it` : "",
        sc.none ? `${sc.none} not checked at all (marked “Not checked”)` : ""].filter(Boolean))}.` : "";
      const prev = cleared.length === 1 ? "the earlier suggestion" : `the ${cleared.length} earlier suggestions`, prevIs = cleared.length === 1 ? "was" : "were";
      const was = cleared.length ? ` They replace ${prev}.` : "";
      report(id, (stopped ? (job.found ? `Stopped. ${plural(job.found, "recommendation")} added.${was}` : `Stopped. Nothing was added.${backN ? ` ${prev[0].toUpperCase() + prev.slice(1)} ${prevIs} kept.` : ""}`)
        : job.found ? `${plural(job.found, "new recommendation")} added.${was}${miss ? ` ${plural(miss, "AI suggestion")} couldn't be found in the catalog and ${miss === 1 ? "was" : "were"} left out.` : ""}${r && r.offDeezer ? " Deezer wasn't answering, so they were found on Apple Music and ListenBrainz." : ""}`
        : `No new songs that fit turned up this time.${cleared.length ? ` ${prev[0].toUpperCase() + prev.slice(1)} ${prevIs} cleared; tap Recalibrate to try again.` : " Nothing else changed."}${miss ? ` ${plural(miss, "AI suggestion")} couldn't be found in the catalog.` : ""}${r && r.offDeezer ? " Deezer wasn't answering, so only Apple Music and ListenBrainz were searched; try again in a few minutes." : ""}`) + (stopped ? "" : netNote(job.found < target)) + styleNote + via + reading + aside,
        reading ? { action: h("a", { class: "lnk", href: `#/p/${encodeURIComponent(id)}/settings`, text: "Change the direction" }) } : undefined);
    }
  } catch (e) {
    if (typeof console !== "undefined" && !(e instanceof Core.OpError)) console.error("[mixer] job", e);
    if (!S.pls.has(id) || (e && e.code === "GONE")) return;
    const msg = e instanceof Core.OpError ? e.message : "Something unexpected went wrong. Try again.";
    const backN = await putBack(); const kept = backN ? ` Your ${backN === 1 ? "earlier suggestion is" : backN + " earlier suggestions are"} still there.` : "";
    report(id, job.found && e.code !== "STALE" ? `${plural(job.found, "new recommendation")} added, then it stopped: ${msg}` : msg + kept, { err: !job.found });
  } finally { if (net) net.end(); S.jobs.delete(id); if (S.pls.has(id)) refresh(id); }
}

/* ---------- quiet background job: language tags for songs already in playlists (lyrics via LRCLIB) ---------- */
/* "Never suggest" lists from before artist IDs: plain names are linked to a real artist when one is the clear answer; the rest stay
   plain (exact full-name match only) and the editor offers "Choose the artist". Every entry is kept. */
async function upgradeBans() {
  const key = e => Core.norm(Artists.nameOf(e)).replace(/\s+/g, "");
  if (!S.meta.bansV2) { S.meta.bansV2 = 1; await saveMeta().catch(() => {}); }
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  const tried = new Map(); const linkOf = async n => { const k = key(n); if (!tried.has(k)) tried.set(k, await Artists.link(Artists.nameOf(n)).catch(() => null)); return tried.get(k); };
  for (const n of (S.meta.never || []).filter(e => !Artists.isLinked(e))) { const e = await linkOf(n); if (!e) continue; const i = S.meta.never.indexOf(n); if (i >= 0) { S.meta.never[i] = e; await saveMeta().catch(() => {}); } }
  for (const id of [...S.pls.keys()]) { const p = S.pls.get(id); const L = (p && p.direction && p.direction.exclude && p.direction.exclude.artists) || [];
    for (const n of L.filter(e => !Artists.isLinked(e))) { const e = await linkOf(n); if (!e) continue;
      await mutate(id, q => { const M = q.direction.exclude.artists; const i = M.findIndex(x => x === n); if (i >= 0) M[i] = e; }, { quiet: true }).catch(() => {}); } }
  if (S.route && S.route.v === "settings" && !typing()) render();
}
async function backfillLanguages() {
  const ids = new Set(); for (const pl of S.pls.values()) for (const k in pl.rels) if (pl.rels[k].state !== "REJECTED") ids.add(k);
  const need = [...ids].map(getTrack).filter(t => t && !t.lang).slice(0, 400);
  for (let i = 0; i < need.length; i += 4) {
    if (document.hidden || !navigator.onLine || S.jobs.size) { await sleep(5000); i -= 4; continue; }
    await Engines.langsFor(need.slice(i, i + 4), saveTracks, false); await sleep(2500);
  }
}

/* ---------- first run: an empty MIXER. Nobody's playlists or bans are preloaded; to bring your own to a new browser, restore a backup ---------- */
async function firstRun() {
  const meta = { v: 3, created: Date.now(), order: [], never: [], country: "us", ai: {} };
  await DB.tx([{ store: "kv", key: "meta", value: meta }]); S.meta = meta;
}
/* changes saved in another tab of the app: load them here. Screens re-draw unless you're typing in one. */
function typing() { const a = document.activeElement; return !!a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && !!a.closest("#view, .sheet"); }
async function heard(m) {
  if (!m || !S.meta) return;
  if (m.t === "assess") { if (typeof asHeard === "function") asHeard(m); return; }
  if (m.t === "reload") return setTimeout(() => location.reload(), 800);
  if (m.t === "meta") {
    /* another tab saved settings: take them, keeping this tab's own changes that aren't saved yet */
    const sync = async () => { const r = await DB.get("kv", "meta"); if (!r.found || !r.value) return false; const fresh = fixMeta(r.value); fresh.order = fresh.order.filter(id => S.pls.has(id));
      adoptMeta(META_BASE ? mergeMeta(META_BASE, S.meta, fresh) : fresh); metaBase(fresh); return true; };
    const got = navigator.locks && navigator.locks.request ? await navigator.locks.request("mixer-meta", sync) : await sync(); if (!got) return;
    Catalog.SETTINGS.country = S.meta.country; Catalog.SETTINGS.lastfm = S.meta.keys.lastfm || null; spotifySetup();
    if ((S.route.v === "settings" || S.route.v === "home") && !typing()) render(); return; }
  /* a playlist added or deleted in another tab is that tab's saved change to the order, not this tab's: the baseline gets it too */
  if (m.t === "del") { S.pls.delete(m.id); S.meta.order = S.meta.order.filter(x => x !== m.id); if (META_BASE && Array.isArray(META_BASE.order)) META_BASE.order = META_BASE.order.filter(x => x !== m.id); if ((S.route.v === "home" || (S.route.v === "pl" && S.route.id === m.id)) && !typing()) render(); return; }
  if (m.t === "pl") { const r = await DB.get("kv", "pl:" + m.id); if (!r.found || !r.value) return; let pl; try { pl = Core.checkShape(r.value); } catch { return; }
    const missing = Object.keys(pl.rels).filter(x => !S.tr.has(x));
    for (const x of missing) { const t = await DB.get("tracks", x); const ok = t.found && Core.checkTrack(t.value); if (ok) S.tr.set(ok.id, ok); }
    if (pl.epoch !== S.pls.get(m.id)?.epoch) {
      const undo = await DB.get("kv", "snap:" + m.id);
      if (undo.value) S.snaps.set(m.id, undo.value); else if (!undo.failed) S.snaps.delete(m.id);
    }
    S.pls.set(m.id, pl); if (!S.meta.order.includes(m.id)) S.meta.order.unshift(m.id); if (META_BASE && Array.isArray(META_BASE.order) && !META_BASE.order.includes(m.id)) META_BASE.order.unshift(m.id);
    if (!typing()) refresh(m.id); }
}
if (BC) BC.onmessage = e => { heard(e.data).catch(() => {}); };
/* anything that slips past the app's own error handling still gets said, not swallowed (at most once every 10 s);
   an interrupted or blocked sample isn't an error */
let lastOops = 0;
function oops(e) {
  if (e && /^(AbortError|NotAllowedError|NotSupportedError)$/.test(e.name || "")) return;
  if (typeof console !== "undefined") console.error("[mixer]", e);
  if (Date.now() - lastOops < 10000 || !document.querySelector("#toast")) return; lastOops = Date.now();
  toast(e instanceof Core.OpError ? e.message : "Something went wrong there. Try again; your playlists are saved.", 6000);
}
window.addEventListener("unhandledrejection", e => oops(e.reason));
window.addEventListener("error", e => { if (e.error) oops(e.error); });
async function boot() {
  initPlayer(); $("#gear").innerHTML = I("gear"); $("#gear").onclick = () => go("#/settings"); $("#back").innerHTML = I("back");
  $("#view").replaceChildren(h("main", { class: "wrap" }, h("p", { class: "empty", text: "Loading your playlists…" })));
  await DB.open();
  try {
    const [kv, tr] = await Promise.all([DB.all("kv"), DB.all("tracks")]);
    /* a damaged saved record is skipped (and left in storage) instead of stopping the whole app */
    for (const [k, v] of kv) { try { if (k === "meta") S.meta = v; else if (k.startsWith("pl:")) { Core.checkShape(v); if (v.id !== k.slice(3)) throw new Error("key"); S.pls.set(v.id, v); } else if (k.startsWith("snap:")) S.snaps.set(k.slice(5), Core.checkShape(v)); } catch { if (k.startsWith("pl:")) S.damaged = (S.damaged || 0) + 1; } }
    for (const [, t] of tr) { const ok = Core.checkTrack(t); if (ok) S.tr.set(ok.id, ok); }
    if (!S.meta) await firstRun();
  } catch (e) {
    $("#view").replaceChildren(h("main", { class: "wrap" }, h("div", { class: "note err", text: "Couldn't set up the app: " + (e.message || e) + ". Check your connection and try again." }), btn("Try again", "red", () => location.reload())));
    return;
  }
  const old = S.meta && ("autoNext" in S.meta || "loopV" in S.meta); S.meta = fixMeta(S.meta); metaBase(S.meta);
  /* the order repaired against the playlists actually here: a change of this tab's, saved with the next save (and now when it differs) */
  const ord = S.meta.order.filter(id => S.pls.has(id)).concat([...S.pls.keys()].filter(id => !S.meta.order.includes(id)));
  if (old || ord.join() !== S.meta.order.join()) { S.meta.order = ord; saveMeta().catch(() => {}); }
  Catalog.SETTINGS.country = S.meta.country; Catalog.SETTINGS.lastfm = S.meta.keys.lastfm || null;
  spotifySetup(); spotifyReturn().catch(() => {});
  S.route = parseRoute(); render(true);
  setTimeout(backfillLanguages, 4000);
  setTimeout(() => upgradeBans().catch(() => {}), 2500);
  if (DB.mode === "ls") toast("This browser blocks the app's database, so it's using simpler storage with less room. Save backups often.", 7000);
  else if (S.damaged) toast(`${plural(S.damaged, "saved playlist")} ${S.damaged === 1 ? "was" : "were"} damaged and couldn't be opened. ${S.damaged === 1 ? "It stays" : "They stay"} stored; the rest work normally.`, 8000);
}
boot();
