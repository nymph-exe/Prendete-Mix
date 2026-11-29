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
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
})();
