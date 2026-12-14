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
// An independent review's fresh requests (13 Dec 2026), each a mechanism, not a case:
{ const tr = t => R.read(t).traits, names = t => { const r = R.read(t); return [...r.referenceArtists, ...r.excludeArtists, ...(r.maybeArtists || []).map(c => c.name)]; };
  eq("a described kind of lyrics or voice isn't \"no lyrics\": no explicit/english/sad lyrics, no female/autotuned vocals are not instrumental",
    ["pop for the office, no explicit lyrics", "rock, no english lyrics", "no sad lyrics, indie pop", "no female vocals, rock", "no autotuned vocals, r&b", "sin letras tristes"].map(t => !!tr(t).instrumental), [false, false, false, false, false, false]);
  eq("…while none at all still is: no lyrics, sin letra, nada con letra, songs without vocals, no singing at all",
    ["no lyrics, lofi", "sin letra", "música para dormir, nada con letra", "songs without vocals for studying", "instrumental only, no singing at all"].map(t => !!tr(t).instrumental), [true, true, true, true, true]);
  eq("a describing word before a ruled-out style keeps the style (said back): no mumble rap; but no more rap, nada de rap, no quiero rap rule rap out",
    [tr("hip hop, no mumble rap").notStyles, tr("no more rap").notStyles, tr("nada de rap").notStyles, tr("no quiero rap").notStyles, tr("No es salsa, es bachata").notStyles], [undefined, ["rap"], ["rap"], ["rap"], ["salsa"]]);
  eq("each ruled-out item with its own \"no\": what follows without one is wanted (no trap, no drill, uk garage and 2-step)",
    [tr("no trap, no drill, uk garage and 2-step").keywords, tr("no metal, no punk, indie and shoegaze").keywords], [["uk garage", "2-step"], ["indie", "shoegaze"]]);
  eq("…while one \"no\" over a list still covers it (no metal, punk, or emo)", tr("no metal, punk, or emo").notStyles.slice().sort(), ["emo", "metal", "punk"]);
  eq("\"no es para fiesta\": the party is not wanted", [tr("no es para fiesta, es para estudiar").moods, tr("no es para bailar, es para dormir").moods], [["Focus"], []]);
  eq("songs for kids ruled out: no children's music, and no clean-only rule either", ["no songs for kids please, hip hop", "no music for kids, just trap", "sin musica para niños, reggaeton"].map(t => [R.mentions(t, /\b(kids|niños)\b/i), tr(t).explicit]),
    [["no", "any"], ["no", "any"], ["no", "any"]]);
  eq("…while music for kids still asks for clean versions", [tr("music for kids").explicit, tr("canciones para niños").explicit], ["clean", "clean"]);
  eq("a style word naming something else isn't the style: house party, house cleaning, rock climbing", [tr("playlist for a house party, mostly hip hop").keywords, tr("hip hop for house cleaning").keywords, tr("rock climbing playlist, punk").keywords], [["hip hop"], ["hip hop"], ["punk"]]);
  eq("a name a cue placed keeps its style words to itself: like Daft Punk and Justice; no Soul Asylum, 90s rock", [tr("like Daft Punk and Justice").keywords, tr("no Soul Asylum, 90s rock").keywords], [[], ["rock"]]);
  eq("descriptions after nothing or a degree word aren't names: nothing too harsh, nothing distracting", [R.read("hyperpop and glitchcore, nothing too harsh").excludeArtists, R.read("focus music, nothing distracting").excludeArtists, R.read("no drake, no future").excludeArtists], [[], [], ["drake", "future"]]);
  eq("a name typed capitalized can hold a word MIXER knows (like Green Day, Clean Bandit); a phrase it reads whole can't (like Old School)",
    [R.read("punk like Green Day").referenceArtists, R.read("like Clean Bandit").referenceArtists, R.read("something like Old School").referenceArtists], [["Green Day"], ["Clean Bandit"], []]);
  eq("a list that ends \"and more\" or \"or similar\" ends there", [names("Ryan Castro, Blessd y Mas"), names("Adele, Sam Smith and Stuff Like That"), names("Drake, Future or Similar")], [["Ryan Castro", "Blessd"], ["Adele", "Sam Smith"], ["Drake", "Future"]]); }
// A fourth blind set (fresh author, 13 Dec 2026), after its one scoring: the causes, each as a mechanism
{ const tr = t => R.read(t).traits, ex = t => R.read(t).excludeArtists, refs = t => R.read(t).referenceArtists;
  eq("Portuguese and French \"no\": sem rap, pas de drill, mais pas de rap, sans paroles (instrumental)", [tr("músicas relaxantes pra dormir, MPB, sem rap").notStyles, tr("du rap français chill pour réviser, pas de drill").notStyles, tr("Stromae pour danser mais pas de rap").notStyles, !!tr("playlist pour courir, électro et house, sans paroles").instrumental], [["rap"], ["drill"], ["rap"], true]);
  eq("…and their languages and moods: chansons françaises, pas de chansons en anglais, pour courir, pra treinar, une soirée",
    [tr("chansons françaises romantiques").languages, tr("musique pour une soirée, pas de chansons en anglais").notLanguages, tr("playlist pour courir").moods, tr("funk pra treinar").moods, tr("musique pour une soirée").moods], [["fr"], ["en"], ["Workout"], ["Workout"], ["Party"]]);
  eq("decades joined or written out: los 80 y 90, los 60 y 70, anos 90, années 80, los dosmiles, del 2024 pa' acá, de los 2000:",
    ["rock en español de los 80 y 90", "música de los 60 y 70", "pagode dos anos 90", "années 80", "música de los dosmiles", "del 2024 pa' acá", "pop de los 2000: Shakira"].map(t => tr(t).era),
    [[1980, 1999], [1960, 1979], [1990, 1999], [1980, 1989], [2000, 2009], [2024, new Date().getFullYear()], [2000, 2009]]);
  eq("\"a little drill is fine\": some of it, neither the focus nor ruled out", [tr("gym hype mix, mostly trap, a little drill is fine").keywords, tr("gym hype mix, mostly trap, a little drill is fine").notStyles], [["trap"], undefined]);
  eq("no uk drill rules out uk drill, not drill", tr("brooklyn drill, not uk drill").notStyles, ["uk drill"]);
  eq("no Drake songs excludes Drake; nada de canciones de Bad Bunny excludes Bad Bunny", [ex("no Drake songs"), ex("nada de canciones de Bad Bunny"), ex("nada de Bad Bunny que ya me tiene harto")], [["Drake"], ["Bad Bunny"], ["Bad Bunny"]]);
  eq("names with a period or an exclamation mark: Dr. Dre, Panic! at the Disco, St. Vincent", [refs("with Eminem, Dr. Dre"), refs("like My Chemical Romance, Panic! at the Disco"), R.read("St. Vincent and Bon Iver").maybeArtists.map(c => c.name)],
    [["Eminem", "Dr. Dre"], ["My Chemical Romance", "Panic! at the Disco"], ["St. Vincent", "Bon Iver"]]);
  eq("a capitalized stop word starts a name (tipo Sin Bandera); a purpose ends one (Camila pa' llorar)", refs("baladas tipo Sin Bandera, Reik y Camila pa' llorar"), ["Sin Bandera", "Reik", "Camila"]);
  eq("…while a lowercase cue there is a cue: rap with no curse words isn't a reference", refs("rap with no curse words for the car"), []);
  eq("a lowercase word joined by ni to a ruled-out style isn't a name (guaracha ni aleteo); a name still is (salsa ni marc anthony)", [ex("que no sea guaracha ni aleteo"), ex("sin salsa ni marc anthony")], [[], ["marc anthony"]]);
  eq("descriptions aren't names: not the big singles, the cheesy ones; a side of a dash that is all description isn't an artist",
    [ex("deep cuts, not the big singles"), ex("christmas music but not the cheesy ones"), R.read("Metallica, Iron Maiden, Black Sabbath - classic heavy metal only").references], [[], [], []]);
  eq("a style typed one letter off is that style (no balads, no reggeton, no bachatta); names stay names", [tr("no balads").notStyles, tr("no bachatta").notStyles, ex("no drake")], [["ballad"], ["bachata"], ["drake"]]); }
// The second review's findings (13 Dec 2026)
{ const tr = t => R.read(t).traits, ex = t => R.read(t).excludeArtists, names = t => { const r = R.read(t); return [...r.referenceArtists, ...r.excludeArtists, ...(r.maybeArtists || []).map(c => c.name)]; };
  eq("a list after \"without lyrics\" is wanted, not ruled out: study music without lyrics, lofi or piano; música sin letra, lofi o jazz",
    [[tr("study music without lyrics, lofi or piano").keywords.slice().sort(), tr("study music without lyrics, lofi or piano").notStyles], [tr("música sin letra, lofi o jazz").keywords.slice().sort(), tr("música sin letra, lofi o jazz").notStyles]],
    [[["lofi", "piano"], undefined], [["jazz", "lofi"], undefined]]);
  eq("\"más que nada\" and \"sobre todo\" mean mostly", [tr("más que nada salsa").keywords, tr("un poco de trap está bien, pero más que nada r&b").keywords, tr("más que nada salsa").notStyles], [["salsa"], ["r&b"], undefined]);
  eq("\"Trap: no! Salsa: yes!\"", [tr("Trap: no! Salsa: yes!").notStyles, tr("Trap: no! Salsa: yes!").keywords, tr("Rock: yes! Pop: no!").notStyles], [["trap"], ["salsa"], ["pop"]]);
  eq("a \"!\" before a new sentence ends the \"no\" (nothing sad! The vibe is a summer party)", tr("nothing sad! The vibe is a summer party").moods, ["Party", "Feel-good"]);
  eq("a word after \"no\" isn't turned into a style it merely resembles (sin chicas, nada de bailar)", [tr("reggaeton sin chicas").notStyles, tr("salsa, nada de bailar").notStyles], [undefined, undefined]);
  eq("descriptions aren't names: lo viejo, tanto bélico, boy groups, fiestas, dancers, bailar mucho",
    ["nada de lo viejo", "sin tanto bélico", "no boy groups", "nada de fiestas", "no dancers please", "sin bailar mucho"].map(ex), [[], [], [], [], [], []]);
  eq("a name doesn't run across a sentence end: Trap? No. Afrobeats? Yes. / Country? No... Jazz? Sure / I love Rosalía! The rest",
    [names("Trap? No. Afrobeats? Yes."), names("Country? No... Jazz? Sure"), names("I love Rosalía! The rest is fine")], [[], [], ["Rosalía"]]);
  eq("a lowercase number name in a list is a name (blink-182)", names("punk rock, Green Day, The Offspring, blink-182"), ["Green Day", "The Offspring", "blink-182"]); }
// Genre names read whole (13 Dec 2026, from the genre-vocabulary sweep: five templates over the bundled genre list)
{ const tr = t => R.read(t).traits, names = t => { const r = R.read(t); return [...r.referenceArtists, ...r.excludeArtists, ...(r.maybeArtists || []).map(c => c.name)]; };
  eq("a decimal point doesn't end a sentence: trance 2.0 is one genre", [tr("trance 2.0").keywords, tr("Only trance 2.0").keywords], [["trance 2.0"], ["trance 2.0"]]);
  eq("a genre starting with a number after a capitalized No/Sin is ruled out, not read as a name like Zero 7",
    [tr("No 2 tone").notStyles, tr("No 2-step").notStyles, tr("Sin 3-step").notStyles, R.read("Zero 7 and Air").maybeArtists.map(c => c.name)], [["2 tone"], ["2-step"], ["3-step"], ["Zero 7", "Air"]]);
  eq("a cue word inside a genre's name isn't a cue (pon in pon-chak disco); pon before a style still asks for it",
    [tr("No pon-chak disco").notStyles, tr("without pon-chak disco").notStyles, names("without pon-chak disco"), tr("pon salsa").keywords], [["pon-chak disco"], ["pon-chak disco"], [], ["salsa"]]);
  eq("a cue running into a genre's name reads only the part before it (no tan…: no tân cổ giao duyên); no tan reggaeton stays softened",
    [tr("no tân cổ giao duyên").notStyles, tr("No tân cổ giao duyên").notStyles, tr("no tan reggaeton").notStyles, tr("no tan reggaeton").keywords], [["tân cổ giao duyên"], ["tân cổ giao duyên"], undefined, []]);
  eq("a sentence's first word isn't a typed capital: No neoclassical dark wave rules the genre out and names no one",
    [tr("No neoclassical dark wave").notStyles, names("No neoclassical dark wave"), names("no neoclassical dark wave")], [["neoclassical dark wave"], [], []]);
  eq("prog inside a genre's name stays that genre (avant-prog, symphonic prog); prog alone is progressive rock",
    [tr("avant-prog").keywords, tr("symphonic prog").keywords, tr("prog").keywords, tr("Sin avant-prog").notStyles], [["avant-prog"], ["symphonic prog"], ["progressive rock"], ["avant-prog"]]); }
// A genre named for a country's pop (k-pop, j-pop, c-pop, Bollywood) names a style, not a required lyrics language: the style check
// already asks for it, and lyrics often mix languages (14 Dec 2026: "kpop workout" ran 6 minutes, 313 candidates dropped by the
// language check). A language said in words still counts ("solo en coreano", "Japanese city pop", "日本の").
{ const L = t => R.read(t).traits.languages;
  eq("k-pop, j-pop and Bollywood name styles, not languages; a language said in words still counts",
    [L("kpop workout"), L("j-pop like Perfume"), L("bollywood hits"), L("solo en coreano, k-pop de grupos de chicas"), L("Japanese city pop"), L("日本のシティポップ")], [[], [], [], ["ko"], ["ja"], ["ja"]]); }
// Idioms with a style word in them don't name the style ("soul crushing gym session" read as the genre soul made the final style check
// refuse every song for a playlist of Radiohead-like songs, 14 Dec 2026); the style itself still counts ("soul gym", "funk workout").
{ const G = t => { const x = R.read(t).traits; return [...x.genres, ...(x.keywords || [])].join(","); };
  eq("soul-crushing, soul searching, in a funk, rock bottom and rock solid aren't styles; soul, funk and rock still are",
    [G("soul crushing gym session"), G("Soul-crushing"), G("soul searching"), G("in a funk"), G("rock bottom"), G("rock solid workout"), G("soul gym"), G("funk workout"), G("rock road trip"), G("northern soul")],
    ["", "", "", "", "", "", "Soul & Funk,soul", "Soul & Funk,funk", "Rock,rock", "Soul & Funk,northern soul"]); }
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
