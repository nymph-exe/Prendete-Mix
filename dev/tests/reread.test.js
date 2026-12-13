// Reading a changed description again (audit of 12 Dec 2026, §8.1): the new reading used to be merged into the old one, so the form
// kept obsolete languages, years, an instrumental flag and an exclusion the new text no longer has, even while the summary
// described the new text. Now a reading replaces what the previous reading filled in, and keeps what the user set by hand.
// Offline: classic readings of texts with no names to look up.
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); globalThis.Catalog = require(APP + "/catalog.js"); globalThis.Themes = require(APP + "/themes.js");
const R = globalThis.Reader = require(APP + "/reader.js"), E = require(APP + "/engines.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
const empty = () => ({ dir: { text: "", refs: [], artists: [], exclude: { artists: [], songs: [] }, form: { genres: [], keywords: [], notStyles: [], moods: [], energy: "", tempo: "", bpm: null, era: null, langs: [], notLangs: [], explicit: "", instrumental: false } }, must: [], mustLocked: [] });
const read = async (st, text) => { st.dir.text = text; await E.applyReading(R.read(text), st, { genres: [] }); return st; };
const view = st => { const f = st.dir.form, so = a => [...(a || [])].map(x => (typeof x === "string" ? x : x.name)).sort();
  return JSON.stringify({ g: so(f.genres), k: so(f.keywords), n: so(f.notStyles), m: so(f.moods), e: f.energy || "", t: f.tempo || "", b: f.bpm || null, y: f.era || null, l: so(f.langs), nl: so(f.notLangs), x: f.explicit || "", i: !!f.instrumental }); };
(async () => {
  for (const [a, b] of [["Jazz in English from 1995", "Techno in German"], ["Latin trap, no reggaeton", "Reggaeton"], ["English songs", "Songs in Spanish, no English"], ["Instrumental jazz", "Spanish pop"]]) {
    const reused = await read(await read(empty(), a), b), fresh = await read(empty(), b);
    ok(`“${a}” then “${b}” gives the same form as “${b}” alone`, view(reused) === view(fresh), { reused: view(reused), fresh: view(fresh) });
  }
  { const st = await read(empty(), "English songs"); await read(st, "Songs in Spanish, no English");
    ok("…in particular English is ruled out, not still allowed", JSON.stringify(st.dir.form.notLangs) === '["en"]' && !st.dir.form.langs.includes("en"), st.dir.form); }
  { const st = await read(empty(), "Jazz in English from 1995");
    st.dir.form.genres.push({ id: null, name: "Soul" }); st.dir.form.explicit = "clean"; /* set by hand after the first reading */
    await read(st, "Techno in German");
    ok("what the user set by hand stays (a genre added and Clean only)", st.dir.form.genres.some(g => g.name === "Soul") && st.dir.form.explicit === "clean", st.dir.form);
    ok("…while the old reading's jazz, English and 1995 are gone", !st.dir.form.genres.some(g => /jazz/i.test(g.name)) && !st.dir.form.langs.includes("en") && !st.dir.form.era, st.dir.form); }
  { const st = await read(empty(), "Instrumental jazz"); st.dir.form.instrumental = false; st.dir.form.instrumental = true; /* the user ticked it again by hand: same value */
    const v1 = view(await read(st, "Instrumental jazz")), v2 = view(await read(st, "Instrumental jazz"));
    ok("reading the same text again changes nothing", v1 === v2, [v1, v2]); }
  { const st = await read(empty(), "Jazz from 1995"); st.dir.form.era = [1980, 1989]; /* the user changed the years by hand */
    await read(st, "Techno");
    ok("a field the user changed by hand after the reading isn't reset by the next one", JSON.stringify(st.dir.form.era) === "[1980,1989]", st.dir.form.era); }
  { const st = await read(empty(), "Jazz in English"), keep = R.isInstrumental; let threw = false, mid = null;
    /* a reading that stops part-way, after it changed the form (here a late step throws): what it added is still the reading's */
    R.isInstrumental = () => { throw new Error("boom"); };
    try { st.dir.text = "Techno in German"; await E.applyReading(R.read("Techno in German"), st, { genres: [] }); } catch { threw = true; } finally { R.isInstrumental = keep; }
    mid = st.dir.form.langs.slice(); await read(st, "Soul");
    ok("(the injected failure came after German was added)", threw && mid.includes("de"), { threw, mid });
    ok("a reading that failed part-way doesn't leave its additions behind as if typed by hand", !st.dir.form.langs.includes("de") && !st.dir.form.genres.some(g => /electro/i.test(g.name)), { threw, form: st.dir.form }); }
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
})().catch(e => { console.log("FAIL crashed", e && e.stack); process.exitCode = 1; });
