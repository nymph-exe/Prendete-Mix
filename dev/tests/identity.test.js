// Recording identity across scripts and catalogs: names in any script stay distinct, Latin accents fold, clean and explicit edits and
// other versions stay separate songs, and a ban on one artist can't spread to others. (Each case failed before the Nov 2026 fix.)
const APP = __dirname + "/../../app";
const C = require(APP + "/core.js"); globalThis.Core = C; const Cat = require(APP + "/catalog.js"); globalThis.Catalog = Cat; const Ar = require(APP + "/artists.js");
let pass = 0, fail = 0; const ok = (n, c, got) => { c ? pass++ : fail++; console.log(c ? "ok  " : "FAIL", n, c ? "" : JSON.stringify(got)); };
/* names */
for (const s of ["夜に駆ける", "사랑해", "Москва", "حبيبي", "नमस्ते", "ลูกทุ่ง"]) ok(`"${s}" keeps its letters`, C.norm(s).length > 0, C.norm(s));
ok("Latin accents fold: Despechá = Despecha", C.norm("Despechá") === C.norm("Despecha"));
ok("letters with no accent mark fold too: Bjørk = Bjork, Straße = Strasse, MØ = Mo", C.norm("Bjørk") === "bjork" && C.norm("Straße") === "strasse" && C.norm("MØ") === "mo");
ok("Japanese voiced kana stay distinct (がけ ≠ かけ)", C.norm("がけ") !== C.norm("かけ"));
ok("Cyrillic case folds", C.norm("МОСКВА") === C.norm("москва"));
ok("punctuation and spacing don't matter", C.norm("Ain't  It—Fun!") === C.norm("aint it fun") || C.norm("Ain't  It—Fun!") === "ain t it fun", C.norm("Ain't  It—Fun!"));
/* titles */
ok("a bare 'with' is part of the title (Stay With Me ≠ Stay)", C.baseTitle("Stay With Me") !== C.baseTitle("Stay"));
ok("a credit in brackets or after feat. is set aside", C.baseTitle("Mayores (feat. Bad Bunny)") === "mayores" && C.baseTitle("Mayores feat. Bad Bunny") === "mayores" && C.baseTitle("Mayores (with Bad Bunny)") === "mayores");
/* recordings */
const yo1 = { t: "夜に駆ける", a: "YOASOBI", dur: 261 }, yo2 = { t: "群青", a: "YOASOBI", dur: 249 };
ok("two different Japanese-titled songs by one artist are different songs", !C.sameRecording(yo1, yo2) && Cat.songKey(yo1) !== Cat.songKey(yo2), [Cat.songKey(yo1), Cat.songKey(yo2)]);
ok("the same Japanese-titled song from two catalogs is one song", C.sameRecording(yo1, { t: "夜に駆ける", a: "YOASOBI", dur: 260 }));
ok("an explicit and a clean edit are different songs", !C.sameRecording({ t: "Mayores", a: "Becky G", exp: "explicit" }, { t: "Mayores", a: "Becky G", exp: "clean" }));
ok("a remix is a different song", !C.sameRecording({ t: "34+35", a: "Ariana Grande" }, { t: "34+35 (Remix)", a: "Ariana Grande" }));
/* the merged search keeps clean and explicit apart, and a clean edit's links never land on the explicit song */
ok("search merge: explicit vs clean clash", Cat.clash({ exp: "explicit" }, { exp: "clean" }) && Cat.clash({ exp: "clean" }, { spx: 1 }));
ok("search merge: unknown label and close lengths merge", !Cat.clash({ exp: "", dur: 200 }, { exp: "explicit", dur: 203 }));
ok("search merge: cuts minutes apart stay apart", Cat.clash({ dur: 200 }, { dur: 260 }));
(async () => {
  Cat.Deezer.search = async () => [{ id: "dz:1", dz: 1, t: "Mayores", a: "Becky G; Bad Bunny", aid: [1], exp: "explicit", dur: 202 }, { id: "dz:2", dz: 2, t: "Mayores", a: "Becky G; Bad Bunny", aid: [1], exp: "clean", dur: 202 },
    { id: "dz:3", dz: 3, t: "夜に駆ける", a: "YOASOBI", aid: [5], exp: "", dur: 261 }, { id: "dz:4", dz: 4, t: "群青", a: "YOASOBI", aid: [5], exp: "", dur: 249 }];
  Cat.ITunes.search = async () => [{ id: "it:9", it: 9, t: "Mayores", a: "Becky G & Bad Bunny", aid: [], exp: "clean", isrc: "CLEAN1", link: "https://music.apple.com/clean", dur: 202 }];
  const r = await Cat.searchAll("x"); const ex = r.tracks.find(t => t.id === "dz:1"), cl = r.tracks.find(t => t.id === "dz:2");
  ok("search keeps both the explicit and the clean edit", !!ex && !!cl, r.tracks.map(t => t.id));
  ok("Apple's clean edit merges into the clean song, not the explicit one", cl && cl.isrc === "CLEAN1" && ex && !ex.isrc && !ex.it, { ex, cl });
  ok("search keeps two different Japanese-titled songs", r.tracks.some(t => t.id === "dz:3") && r.tracks.some(t => t.id === "dz:4"));
  /* bans: a plain-name ban on one artist doesn't match an artist written in another script */
  ok("a ban on 米津玄師 doesn't ban 방탄소년단", !Ar.same("米津玄師", "방탄소년단"));
  ok("a ban on 米津玄師 matches 米津玄師", Ar.same("米津玄師", "米津玄師"));
  ok("a plain-name ban still folds accents (Beyoncé = Beyonce)", Ar.same("Beyoncé", "Beyonce"));
  /* version words that are also title words (Dec 2026): "Live Forever" (Oasis) and "Cover Me Up" (Jason Isbell) are songs, not versions */
  const vt = t => C.versionTags(t).join();
  ok("ordinary title words aren't versions: Live Forever, Cover Me Up, Under Cover of Darkness, Instrumental",
    ["Live Forever", "Cover Me Up", "Under Cover of Darkness", "Instrumental", "Live Your Life"].every(t => vt(t) === ""), ["Live Forever", "Cover Me Up", "Instrumental"].map(vt));
  ok("versions are still read where they're written: brackets and a \" - \" tail",
    vt("Live Forever (Live)") === "live" && vt("Wonderwall - Live at Knebworth") === "live" && vt("Cover Me Up [Acoustic Version]") === "acoustic" && vt("Song (Cover)") === "cover" && vt("Song - Instrumental") === "instrumental" && vt("Song (Demo)") === "demo" && vt("Song (Extended Mix)") === "extended",
    [vt("Live Forever (Live)"), vt("Wonderwall - Live at Knebworth"), vt("Cover Me Up [Acoustic Version]"), vt("Song (Extended Mix)")]);
  ok("words that only mean a version count anywhere: remix, sped up, slowed, nightcore",
    vt("Song Remix") === "remix" && vt("Song sped up") === "sped up" && vt("slowed Song") === "slowed" && vt("Nightcore Song") === "nightcore", [vt("Song Remix"), vt("Song sped up")]);
  ok("versions in full-width brackets and after en or em dashes: Song （Live）, Wonderwall – Live at Knebworth, Song — Acoustic",
    vt("Song （Live）") === "live" && vt("Song【Live】") === "live" && vt("Wonderwall – Live at Knebworth") === "live" && vt("Song — Acoustic") === "acoustic", [vt("Song （Live）"), vt("Wonderwall – Live at Knebworth"), vt("Song — Acoustic")]);
  ok("Japanese-style and open-ended version tails: Song -Live-, Song ～Acoustic Ver.～, Song (Live; but not A-Punk",
    vt("Song -Live-") === "live" && vt("Song ～Acoustic Ver.～") === "acoustic" && vt("Song (Live") === "live" && vt("A-Punk") === "", [vt("Song -Live-"), vt("Song ～Acoustic Ver.～"), vt("Song (Live")]);
  ok("the same recording written with full-width brackets or an en dash: 151 Rum (Live) / （Live）, Wonderwall - / – Live at Knebworth",
    C.sameRecording({ t: "151 Rum (Live)", a: "JID" }, { t: "151 Rum （Live）", a: "JID" }) && C.sameRecording({ t: "Wonderwall - Live at Knebworth", a: "Oasis" }, { t: "Wonderwall – Live at Knebworth", a: "Oasis" }));
  ok("ASCII ~Live~ and an open (Live tail are the same recording as (Live)", C.sameRecording({ t: "Song ~Live~", a: "Artist 1" }, { t: "Song (Live)", a: "Artist 1" }) && C.sameRecording({ t: "Song (Live", a: "Artist 1" }, { t: "Song (Live)", a: "Artist 1" }));
  ok("songs that differ only after an en dash are different songs: Of Matter – Proxy / Of Matter – Retrospect (TesseracT), a sonata's movements",
    !C.sameRecording({ t: "Of Matter – Proxy", a: "TesseracT" }, { t: "Of Matter – Retrospect", a: "TesseracT" })
    && !C.sameRecording({ t: "Piano Sonata No. 14 – I. Adagio sostenuto", a: "Ludwig van Beethoven" }, { t: "Piano Sonata No. 14 – III. Presto agitato", a: "Ludwig van Beethoven" })
    && !C.sameRecording({ t: "Undone – The Sweater Song", a: "Weezer" }, { t: "Undone", a: "Weezer" }));
  ok("…while a version or edition after an en or em dash is still the same song: Wonderwall – Live at Knebworth, Song — 2011 Remaster",
    C.sameRecording({ t: "Wonderwall – Live at Knebworth", a: "Oasis" }, { t: "Wonderwall - Live at Knebworth", a: "Oasis" }) && C.sameRecording({ t: "Song — 2011 Remaster", a: "Artist 1" }, { t: "Song", a: "Artist 1" }));
  ok("a typed search names versions anywhere: \"bohemian rhapsody instrumental\", \"wonderwall live\"",
    C.versionTags("bohemian rhapsody instrumental", true).join() === "instrumental" && C.versionTags("wonderwall live", true).join() === "live" && vt("wonderwall live") === "",
    [C.versionTags("bohemian rhapsody instrumental", true), C.versionTags("wonderwall live", true)]);
  ok("the studio song and its live version are still different songs", !C.sameRecording({ t: "Live Forever", a: "Oasis" }, { t: "Live Forever (Live)", a: "Oasis" }) && C.sameRecording({ t: "Live Forever", a: "Oasis" }, { t: "Live Forever - Remastered", a: "Oasis" }));
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
})();
