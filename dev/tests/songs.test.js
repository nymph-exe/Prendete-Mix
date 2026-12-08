// The built-in song table (data/songs/, from dev/tools/lbsongs.py): keys match the tool's, lookups return named songs by other artists.
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); const C = require(APP + "/catalog.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
(async () => {
  const T = C.SongTable;
  ok("one key for the single, the feat. credit and the bracketed version", T.key("Mayores (feat. Bad Bunny)", "Becky G; Bad Bunny") === T.key("Mayores", "Becky G") && T.key("Mayores", "Becky G") === "mayores|beckyg");
  /* the keys the builder (dev/tools/lbsongs.py: song_key(base(title), lead(artist))) wrote for these, Nov 2026; the app must make the
     same ones. Marks are kept, so がっこう and かっこう, दिल and दल stay apart (the old rule merged them) */
  { const PY = [["がっこう", "Artist", "がっこう|artist"], ["かっこう", "Artist", "かっこう|artist"], ["दिल", "Singer", "दिल|singer"], ["दल", "Singer", "दल|singer"], ["สวัสดี", "ศิลปิน", "สวัสดี|ศิลปิน"], ["Canción (feat. Otro)", "Beyoncé", "cancion|beyonce"], ["Mötley Song - Remastered 2011", "Mötley Crüe", "motleysong|motleycrue"], ["Straße", "Ørjan Nilsen", "strasse|orjannilsen"], ["Stay With Me", "Sam Smith", "staywithme|samsmith"], ["Stay", "Sam Smith", "stay|samsmith"], ["Highway to Hell", "AC/DC", "highwaytohell|acdc"], ["Song [Live]", "$uicideboy$", "song|$uicideboy$"], ["夜に駆ける", "YOASOBI", "夜に駆ける|yoasobi"], ["Ελλάδα", "Σόλο", "ελλαδα|σολο"], ["Прощай", "Кино", "прощаи|кино"], ["தமிழ் பாடல்", "இசை", "தமிழ்பாடல்|இசை"]];
    const bad = PY.filter(([t, a, k]) => T.key(t, a) !== k.normalize("NFKD")); /* keys are stored decomposed (NFKD), as the builder writes them */ ok("the app's keys equal the builder's, marks kept", !bad.length, bad.map(([t, a, k]) => [t, T.key(t, a), k])); }
  ok("accents and other scripts are kept as letters", T.key("Tití Me Preguntó", "Bad Bunny") === "titimepregunto|badbunny" && T.key("夜に駆ける", "YOASOBI") === "夜に駆ける|yoasobi");
  const hits = { "Someone Like You": "Adele", "HUMBLE.": "Kendrick Lamar", "Fast Car": "Tracy Chapman", "Lose Yourself": "Eminem", "7 rings": "Ariana Grande" };
  for (const [t, a] of Object.entries(hits)) {
    const r = await T.of(t, a);
    ok(`“${t}” has songs its listeners love`, r && r.listeners >= 10 && r.similar.length >= 5 && r.similar.every(x => x.t && x.a && x.score > 0), r);
    ok(`“${t}”: none by ${a} (the app finds those anyway)`, r && r.similar.every(x => C.SongTable.key("x", x.a) !== C.SongTable.key("x", a)), r && r.similar.map(x => x.a));
    ok(`“${t}”: best first`, r && r.similar.every((x, i, l) => !i || l[i - 1].score >= x.score));
  }
  ok("a remix isn't looked up", (await T.of("Someone Like You (Remix)", "Adele")) === null);
  ok("a song nobody listed gives nothing", (await T.of("Zzz Not A Real Song Qq", "Nobody At All")) === null);
  /* a title with a word that is also a version word is looked up, not refused as a version (Dec 2026) */
  { const hit = await T.of("Cover Me Up", "Jason Isbell"), live = await T.of("Cover Me Up (Live)", "Jason Isbell");
    ok("“Cover Me Up” by Jason Isbell is found; its live version isn't looked up as the song", hit && hit.similar.length > 0 && live === null, { hit: !!hit, live }); }
  /* titles that contain "live", "acoustic", "instrumental"… as ordinary words were left out of tables built before Dec 2026 */
  { const got = await Promise.all([["Live Forever", "Oasis"], ["Who Wants to Live Forever", "Queen"], ["Long Live", "Taylor Swift"], ["Live and Let Die", "Wings"]].map(([t, a]) => T.of(t, a)));
    ok("songs with “live” in the title are in the table: Live Forever, Who Wants to Live Forever, Long Live, Live and Let Die", got.every(r => r && r.similar.length >= 5), got.map(r => (r ? r.similar.length : null))); }
  /* a subtitle after an en dash is part of the title; a version after one isn't looked up as the song */
  { const a = await T.of("Of Matter – Proxy", "TesseracT"), b = await T.of("Undone – The Sweater Song", "Weezer"), v = await T.of("Wonderwall – Live at Knebworth", "Oasis");
    ok("en-dash titles are found whole (Of Matter – Proxy, Undone – The Sweater Song); a live version after an en dash isn't the song", !!a && !!b && v === null, { a: !!a, b: !!b, v }); }
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
})().catch(e => { console.log("FAIL crashed", e && e.stack); process.exitCode = 1; });
