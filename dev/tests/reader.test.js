// Classic description reader: offline checks (names are only candidates; the app verifies them in the catalog).
const APP = __dirname + "/../../app", DATA = __dirname + "/../../data";
const R = require(__dirname + "/../../app/reader.js");
let pass = 0, fail = 0; const eq = (name, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); ok ? pass++ : fail++; console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `→ got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`); };
let r = R.read("reggaeton y trap latino para el gym, tipo Bad Bunny, Feid y Young Miko, sin Daddy Yankee, desde 2019, en español");
eq("es genres", r.traits.genres, ["Reggaeton", "Latin Music", "Rap/Hip Hop"]); eq("es mood", r.traits.moods, ["Workout"]); eq("es era", r.traits.era, [2019, new Date().getFullYear()]);
eq("es language", r.traits.languages, ["es"]); eq("es references", r.referenceArtists, ["Bad Bunny", "Feid", "Young Miko"]); eq("es exclusion", r.excludeArtists, ["Daddy Yankee"]);
r = R.read("chill lofi beats to study, nothing in english, around 80 bpm");
eq("lofi moods", r.traits.moods, ["Chill", "Focus"]); eq("lofi bpm", r.traits.bpm, [74, 86]); eq("not english", r.traits.notLanguages, ["en"]); eq("lofi keyword", r.traits.keywords, ["lofi"]);
r = R.read('Sunny Brazilian funk for the beach. Must have "Envolver" by Anitta. Something like Bola Rebola by Tropkillaz. Remixes are welcome.');
eq("must include", r.include, [{ title: "Envolver", artist: "Anitta" }]); eq("reference song", r.references, [{ title: "Bola Rebola", artist: "Tropkillaz" }]); eq("brazilian not soul", r.traits.genres, ["Brazilian Music"]); eq("versions ok", r.traits.versions, true);
r = R.read("Feel-good songs for a road trip, any language. Mellow is fine. No overplayed hits, joke songs or throwback anthems. 2015–2024. No Drake.");
eq("any language", r.traits.languages, []); eq("avoid hits", r.traits.avoidHits, true); eq("era range", r.traits.era, [2015, 2024]); eq("only Drake excluded", r.excludeArtists, ["Drake"]);
r = R.read("90s and early 2000s R&B slow jams, clean versions, like Aaliyah and Brandy");
eq("decades", r.traits.era, [1990, 2004]); eq("clean", r.traits.explicit, "clean"); eq("r&b refs", r.referenceArtists, ["Aaliyah", "Brandy"]);
// any genre from the bundled MusicBrainz list, plural or hyphenated, plus styles to leave out
r = R.read("80s synthpop and new wave for a retro night"); eq("synthpop + new wave", r.traits.keywords, ["new wave", "synth-pop"]); eq("80s", r.traits.era, [1980, 1989]);
r = R.read("corridos tumbados y regional mexicano como Peso Pluma y Natanael Cano"); eq("corridos tumbados", r.traits.keywords, ["regional mexicano", "corrido tumbado"]);
r = R.read("UK drill and grime, aggressive, like Central Cee and Skepta"); eq("uk drill", r.traits.keywords, ["grime", "uk drill"]);
r = R.read("shoegaze and dream pop, no metal"); eq("shoegaze", r.traits.keywords, ["shoegaze", "dream pop"]); eq("not metal", r.traits.notStyles, ["metal"]);
r = R.read("house party songs, no edm"); eq("not edm", r.traits.notStyles, ["edm"]); eq("summary no EDM", /No EDM\./.test(r.summary), true);
r = R.read("sad indie folk for a rainy day, like Phoebe Bridgers and Bon Iver"); eq("indie folk", r.traits.keywords, ["indie folk"]);
r = R.read("90s and early 2000s R&B slow jams, clean versions, like Aaliyah and Brandy"); eq("slow jams romantic", r.traits.moods, ["Romantic"]); eq("slow jams tempo", r.traits.tempo, "slow");
r = R.read("K-pop dance songs, high energy, hidden gems only"); eq("hidden gems", [r.traits.gems, r.traits.avoidHits], [true, true]);
r = R.read("no Reggaeton, more Dembow like El Alfa"); eq("ruled-out genre dropped", r.traits.genres, []); eq("genre not an artist", r.excludeArtists, []);
r = R.read("funk brasileiro para la previa, bien perreo"); eq("perreo is the vibe here", [r.traits.genres, r.traits.keywords], [["Brazilian Music"], ["funk brasileiro"]]);
r = R.read("perreo intenso para la disco"); eq("la disco is the club", r.traits.keywords, ["perreo"]);
/* pasted song lists (25 Nov 2026): "Title - Artist, Artist", one per line or inline; their words aren't styles */
r = R.read("ULTIMATE RAGE - HUSSVRX • 222.222t\n\nand WGSU 8deucee7, BigWan, Illwill\n\nand Pégale Papá - Los Plebeyos, Celso Piña");
eq("line list: every song, the dash-less line kept for a free search", r.references.map(x => [x.title, x.artist, !!x.free]), [["ULTIMATE RAGE", "HUSSVRX", false], ["WGSU 8deucee7, BigWan, Illwill", "", true], ["Pégale Papá", "Los Plebeyos", false]]);
eq("a song title's words aren't styles", r.traits.keywords, []);
r = R.read("ULTIMATE RAGE - HUSSVRX, 222.222t, WGSU - 8deuceee7, BigWan, Illwill and Pégale Papá - Los Plebeyos, Celso Piña");
eq("inline list", r.references.map(x => x.title + " | " + x.artist), ["ULTIMATE RAGE | HUSSVRX", "WGSU | 8deuceee7", "Pégale Papá | Los Plebeyos"]);
r = R.read("Blinding Lights - The Weeknd but no Drake"); eq("a clause after the artist stays a clause", [r.references.map(x => x.artist), r.excludeArtists], [["The Weeknd"], ["Drake"]]);
eq("a year range isn't a song", R.read("songs from 2010 - 2015").references, []); eq("a dash in plain words isn't a song", R.read("chill - relaxing music for studying").references, []);
eq("“genre - mood” isn't a song", R.read("reggaeton - perreo duro para el gym").references, []);
r = R.read("aggressive phonk, Michigan street rap and Monterrey cumbia"); eq("regional styles keep their region", r.traits.keywords.slice().sort(), ["aggressive phonk", "michigan street rap", "monterrey cumbia"]);
/* other scripts and negated year limits (25 Nov 2026) */
{ const r1 = R.read("日本のシティポップ"), r2 = R.read("케이팝 발라드"), r3 = R.read("русский рэп");
  eq("genre words in Japanese, Korean and Russian script are read", [r1.traits.keywords.includes("city pop"), r1.traits.languages.includes("ja"), r2.traits.keywords.includes("k-pop"), r3.traits.keywords.includes("hip hop"), r3.traits.languages.includes("ru")], [true, true, true, true, true]); }
{ const e = s0 => JSON.stringify(R.read(s0).traits.era);
  eq("“nothing after 2010” is up to 2010; “nothing older than 2015” is 2015 on", [e("hip hop, nothing after 2010"), e("nada después de 2010"), e("nothing older than 2015"), e("pre-2010 rap"), e("2005 or earlier")], ["[1900,2010]", "[1900,2010]", "[2015," + new Date().getFullYear() + "]", "[1900,2010]", "[1900,2005]"]); }
/* names in other scripts (1 Dec 2026): a pasted "Title - Artist" counts as a song when neither side has Latin capitals */
{ const songs = t => R.read(t).references.map(x => [x.title, x.artist]);
  eq("Cyrillic: Кино - Группа крови is a song (order checked in the catalog)", songs("música como Кино - Группа крови"), [["Кино", "Группа крови"]]);
  eq("Hangul: 좋은 날 - 아이유 is a song", songs("좋은 날 - 아이유 for a rainy day"), [["좋은 날", "아이유"]]);
  eq("Arabic: تملي معاك - عمرو دياب is a song", songs("تملي معاك - عمرو دياب"), [["تملي معاك", "عمرو دياب"]]);
  eq("still no song from plain lowercase words", songs("chill - relaxing music for studying"), []);
  /* a genre and a description in another script is a request, not a song (Dec 2026 review) */
  eq("a genre on either side of the dash isn't a song: 힙합 - 신나는 노래, シティポップ - 夏の夜に聴きたい曲, راب - أغاني حماسية",
    [songs("힙합 - 신나는 노래"), songs("シティポップ - 夏の夜に聴きたい曲"), songs("راب - أغاني حماسية")], [[], [], []]);
  eq("…and those genres are still read as genres", [R.read("힙합 - 신나는 노래").traits.keywords, R.read("シティポップ - 夏の夜に聴きたい曲").traits.keywords], [["hip hop"], ["city pop"]]);
  eq("a title that contains a genre word stays whole: ロックンロール・ウィドウ - 山口百恵", songs("ロックンロール・ウィドウ - 山口百恵"), [["ロックンロール・ウィドウ", "山口百恵"]]);
  eq("capitalised Cyrillic genre and description is a request too: Рэп - Для тренировки, Рок - Для дороги",
    [songs("Рэп - Для тренировки"), R.read("Рэп - Для тренировки").traits.keywords, songs("Рок - Для дороги")], [[], ["hip hop"], []]);
  eq("titles keep their own words: Рок-н-ролл мёртв - Аквариум, Feliz Navidad - José Feliciano, 인디언 인형처럼 - 나미",
    [songs("Рок-н-ролл мёртв - Аквариум"), songs("navidad: Feliz Navidad - José Feliciano"), songs("인디언 인형처럼 - 나미")], [[["Рок-н-ролл мёртв", "Аквариум"]], [["Feliz Navidad", "José Feliciano"]], [["인디언 인형처럼", "나미"]]]);
  eq("a pair with no capitals in a caseless script is only tentative, and a Latin-capital pair isn't",
    [R.read("雨の日 - しっとり").references.map(x => !!x.tentative), R.read("좋은 날 - 아이유").references.map(x => !!x.tentative), R.read("Кино - Группа крови").references.map(x => !!x.tentative)], [[true], [true], [false]]);
  eq("a dash inside quotes belongs to the title, and quotes round a title come off: \"Wonderwall - Remastered\" by Oasis, \"Feliz Navidad\" - José Feliciano",
    [R.read('tipo "Despacito - Remix" de Luis Fonsi').references.map(x => [x.title, x.artist]), songs('"Feliz Navidad" - José Feliciano')], [[["Despacito - Remix", "Luis Fonsi"]], [["Feliz Navidad", "José Feliciano"]]]);
  eq("after Hangul, an exclusion is still read in the right place: 밤편지 - 아이유, sin Daddy Yankee", R.read("밤편지 - 아이유, sin Daddy Yankee").excludeArtists, ["Daddy Yankee"]);
  eq("a private-use character in the text doesn't hide the request after it", R.read("Gasolina - Daddy Yankee \uE000\nsomething with more rock please").traits.keywords, ["rock"]);
  eq("a genre word inside another word isn't that genre (урок, ロックンロール)", [R.read("урок музыки").traits.keywords, R.read("ロックンロール・ウィドウ - 山口百恵").traits.keywords], [[], []]); }
{ const k = t => R.read(t).traits.keywords;
  eq("Vietnamese genres typed with or without marks (đ folds to d)", [k("nhạc đỏ và nhạc vàng").sort(), k("nhac do va nhac vang").sort()], [["nhạc vàng", "nhạc đỏ"], ["nhạc vàng", "nhạc đỏ"]]); }
// Items of one list are one kind of thing (a third blind set, 13 Dec 2026): a capitalized item listed with a name is a name, unless it
// reads as something else on its own; and a style asked for with one kind of it ruled out rules out only that kind.
{ const names = t => { const r = R.read(t); return [...r.referenceArtists, ...r.excludeArtists, ...(r.maybeArtists || []).map(c => c.name)]; };
  eq("names by their place in a list: Low and Slowdive; Yes, Genesis and Rush; Calle 13 y Orishas; 311, Sublime…",
    [names("Low and Slowdive, slowcore and shoegaze"), names("Yes, Genesis and Rush, prog"), names("Calle 13 y Orishas"), names("311, Sublime and Slightly Stoopid for the beach")],
    [["Low", "Slowdive"], ["Yes", "Genesis", "Rush"], ["Calle 13", "Orishas"], ["311", "Sublime", "Slightly Stoopid"]]);
  eq("a name kept out of the rest of the reading: Japanese Breakfast sets no language, Beach House no house, Grupo Niche no hidden gems",
    [R.read("Japanese Breakfast and Mitski").traits.languages, R.read("songs like Beach House and Cigarettes After Sex, dreamy and slow").traits.keywords, !!R.read("salsa para bailar, Grupo Niche y Joe Arroyo").traits.gems],
    [[], [], false]);
  eq("…but a style, a mood or a year in the list is not a name: Reggaeton, Bad Bunny and Ozuna; Chill, Bon Iver…; UK drill…; Trap Latino 2023",
    [names("Reggaeton, Bad Bunny and Ozuna"), names("Chill, Bon Iver and Sufjan Stevens"), R.read("UK drill and grime, like Central Cee and Skepta").traits.keywords, names("Hip Hop & Trap Latino 2023 🔥 Lo mejor del Rap")],
    [["Bad Bunny", "Ozuna"], ["Bon Iver", "Sufjan Stevens"], ["grime", "uk drill"], []]);
  eq("a lowercase description beside capitalized names isn't a name (…, dreamy and slow)", R.read("songs like Beach House and Cigarettes After Sex, dreamy and slow").referenceArtists, ["Beach House", "Cigarettes After Sex"]);
  eq("one kind of a wanted style ruled out: salsa pero que no sea romántica; jazz but nothing smooth; rock, no metal or punk stays two styles",
    [R.read("salsa pero que no sea romántica, salsa dura").traits.notStyles, R.read("jazz but nothing smooth").traits.notStyles, R.read("rock, no metal or punk").traits.notStyles.slice().sort()],
    [["salsa romántica"], ["smooth jazz"], ["metal", "punk"]]);
  eq("las limpias: the clean versions, not a name", [R.read("las versiones explícitas del trap, no las limpias").excludeArtists, R.read("las versiones explícitas del trap, no las limpias").traits.explicit], [[], "explicit"]); }
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
