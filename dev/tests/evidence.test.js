// What counts as evidence: a failed request is never stored as "this song has no data", a song removed without a reason isn't a verdict
// on its sound (ruleset FB-007), and random picks are fair. (Each case failed before the Nov 2026 fix.)
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); globalThis.Catalog = require(APP + "/catalog.js"); globalThis.Themes = require(APP + "/themes.js");
const E = require(APP + "/engines.js"), Cat = globalThis.Catalog;
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
(async () => {
  /* the real ReccoBeats client says which songs were actually asked about: 45 songs = two requests; the second one fails */
  const realFetch = globalThis.fetch; let n = 0;
  globalThis.fetch = async url => { const u = String(url); const first = /ids=I0,/.test(u); if (!first) throw new Error("network down"); n++;
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ content: /audio-features/.test(u) ? [{ isrc: "I0", energy: .7 }] : [] }) }; };
  const isrcs = Array.from({ length: 45 }, (_, i) => "I" + i); const rb = await Cat.ReccoBeats.features(isrcs); globalThis.fetch = realFetch;
  ok("ReccoBeats: songs in the answered request are 'checked', the failed request's aren't", rb.checked.has("I0") && rb.checked.has("I39") && !rb.checked.has("I40") && rb.get("I0").e === .7, [...rb.checked].length);
  /* the song-level sources (song table, ListenBrainz and Last.fm song similarity) start from every starting song, then the approvals.
     The Nov 2026 shuffle fix wrote shuffle(...list): with no approvals it threw (and the error was swallowed, so those sources gave
     nothing), with approvals it used only the first one */
  { const r = i => ({ id: "r" + i }), m = i => ({ id: "m" + i }), P = (refs, manual) => ({ refs, ev: { manual } });
    const a = E.seedSongs(P([r(1), r(2)], []), 12); ok("starting songs only: all of them are used", a.map(t => t.id).join() === "r1,r2", a);
    const b = E.seedSongs(P([], [m(1), m(2), m(3)]), 12); ok("approvals only: all of them are used", b.map(t => t.id).sort().join() === "m1,m2,m3", b);
    const c = E.seedSongs(P([r(1)], [m(1), m(2), m(3)]), 12); ok("both: starting songs first, then every approval", c.length === 4 && c[0].id === "r1" && c.slice(1).map(t => t.id).sort().join() === "m1,m2,m3", c);
    const d = E.seedSongs(P([r(1), r(2)], Array.from({ length: 20 }, (_, i) => m(i))), 6); ok("the limit holds", d.length === 6 && d[0].id === "r1" && d[1].id === "r2", d.length);
    const man = [m(1), m(2)], before = man.map(t => t.id).join(); E.seedSongs(P([], man), 12); ok("the playlist's own list isn't reordered", man.map(t => t.id).join() === before, man);
    let firsts = new Map(); for (let i = 0; i < 4000; i++) { const x = E.seedSongs(P([], [m(0), m(1), m(2), m(3)]), 1)[0].id; firsts.set(x, (firsts.get(x) || 0) + 1); }
    ok("with a limit, every approval gets its turn (each first about 25% of the time)", [...firsts.values()].every(v => v > 850 && v < 1150), [...firsts]); }
  /* lyrics: a quick lookup (exact title only) that finds nothing isn't remembered as "no lyrics"; a full search afterwards still reads them */
  { const realLy = Cat.LRCLIB.lyrics; const asked = []; Cat.LRCLIB.lyrics = async (t, deep) => { asked.push(deep); return deep ? { text: "cuerpo cama piel caliente pegados perreo noche ".repeat(8) } : null; };
    const t = { id: "dz:555001", t: "Quick Miss", a: "Someone" }; const q = await Cat.themesOf(t, false); const full = await Cat.themesOf(Object.assign({}, t), true);
    ok("a quick lookup's miss isn't cached as 'no themes'", q === null && full && Object.keys(full).length > 0 && asked.join() === "false,true", { q, full, asked });
    const u = { id: "dz:555002", t: "Lang Miss", a: "Someone" }; Cat.LRCLIB.lyrics = async (t, deep) => (deep ? { text: "cuerpo cama piel caliente pegados perreo noche ".repeat(8) } : null);
    await Cat.languageOf(u, false); const full2 = await Cat.themesOf(Object.assign({}, u, { th: undefined }), true);
    ok("nor is a quick language check's miss", full2 && Object.keys(full2).length > 0, full2);
    Cat.LRCLIB.lyrics = realLy; }
  /* a language guessed from the title after a quick lookup missed is checked again when a full search is asked for */
  { const realLy = Cat.LRCLIB.lyrics; const asked = []; Cat.LRCLIB.lyrics = async (t, deep) => { asked.push(deep); return deep ? { text: "the night is long and we are dancing in the street until the morning light comes and the city sleeps again ".repeat(3) } : null; };
    const t = { id: "dz:555003", t: "Canción del verano", a: "Someone" }; const q = await Cat.languageOf(t, false); const full = await Cat.languageOf(t, true);
    ok("a title guess after a quick miss is re-checked by a full search", q && q.src === "title" && full && full.src === "lyrics" && asked.join() === "false,true", { q, full, asked });
    Cat.LRCLIB.lyrics = realLy; }
  /* audio features */
  let saved = []; const save = l => saved.push(...l.map(t => t.id));
  Cat.ReccoBeats.features = async () => { const m = new Map(); m.checked = new Set(); return m; }; /* every request failed */
  const a = { id: "dz:1", isrc: "AAA" }; await E.featuresFor([a], save);
  ok("a failed ReccoBeats request leaves the song unknown and unsaved", a.f === undefined && !saved.length, { f: a.f, saved });
  Cat.ReccoBeats.features = async isrcs => { const m = new Map(); m.checked = new Set(isrcs); return m; }; /* answered: it doesn't know the song */
  await E.featuresFor([a], save);
  ok("a song ReccoBeats answered about and doesn't know is 'none', dated", a.f && a.f.none && a.f.at > Date.now() - 5000 && saved.includes("dz:1"), a.f);
  let asked = 0; Cat.ReccoBeats.features = async isrcs => { asked++; const m = new Map([[isrcs[0], { e: .5 }]]); m.checked = new Set(isrcs); return m; };
  await E.featuresFor([a], save); ok("a recent 'none' isn't asked again", asked === 0);
  a.f.at = Date.now() - 31 * 864e5; await E.featuresFor([a], save); ok("a 'none' older than 30 days is asked again", asked === 1 && a.f.e === .5, a.f);
  const legacy = { id: "dz:2", isrc: "BBB", f: { none: 1 } }; await E.featuresFor([legacy], save); ok("an undated 'none' from before the fix is asked again", asked === 2 && legacy.f.e === .5, legacy.f);
  /* listener tags */
  Cat.LB.lookup = async tr => { const m = new Map(); m.failed = new Set(tr.map(t => t.id)); return m; };
  const b = { id: "dz:3", t: "x", a: "y" }; await E.songTagsFor([b]); ok("a failed ListenBrainz lookup leaves tags unknown (asked again later)", b.tg === undefined, b);
  Cat.LB.lookup = async tr => { const m = new Map(tr.map(t => [t.id, { rec: "r-" + t.id }])); m.failed = new Set(); return m; };
  Cat.LB.tags = async recs => { const m = new Map(); m.failed = new Set(recs); return m; };
  await E.songTagsFor([b]); ok("a failed tag request leaves tags unknown", b.tg === undefined, b);
  Cat.LB.tags = async recs => { const m = new Map(recs.map(r => [r, {}])); m.failed = new Set(); return m; };
  await E.songTagsFor([b]); ok("an answered request with no tags means no tags", Array.isArray(b.tg) && b.tg.length === 0, b);
  /* removals */
  ok("removed from the playlist without a reason: neutral", E.neutralRej({ from: "APPROVED" }));
  ok("removed for a neutral reason: neutral", E.neutralRej({ from: "APPROVED", reason: "Prefer another song" }));
  ok("removed for a musical reason: counts", !E.neutralRej({ from: "APPROVED", reason: "Too mellow" }));
  ok("removed with written feedback naming a musical reason: counts", !E.neutralRej({ from: "APPROVED", text: "too slow for this" }));
  /* this used to assert the opposite ("still counts"). The ruleset (FB-006) says an unexplained rejection is a binding exclusion with no
     made-up explanation, so since Nov 2026 a recommendation turned down without a reason stays out of the playlist and says nothing more */
  ok("a recommendation rejected without a reason is an exclusion only", E.neutralRej({ from: "PENDING" }));
  /* fair shuffle: each of 12 items comes first about 1/12 of the time */
  const first = Array(12).fill(0), N = 60000; for (let i = 0; i < N; i++) first[E.shuffle([...Array(12).keys()])[0]]++;
  const dev = Math.max(...first.map(x => Math.abs(x / N - 1 / 12))); ok("shuffle is fair (every item first ≈ 8.3%, within 1 point)", dev < .01, first.map(x => +(x / N).toFixed(3)));
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
})().catch(e => { console.log("FAIL crashed", e && e.stack); process.exitCode = 1; });
