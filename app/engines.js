/* MIXER — recommendation engines. Both read only the current playlist's own evidence (Section 16.3),
   never another playlist's. Classic: catalog graph + editorial playlists + audio features + lyrics language.
   AI: Gemini / OpenRouter with catalog verification.
   generate() appends pending candidates through onBatch (the app commits each batch against the latest state).
   fill() returns delegated picks; the app commits them with Core.fillCommit (capacity checked at commit). */
(function (G) {
"use strict";
const Core = G.Core || require("./core.js");
const Cat = G.Catalog || require("./catalog.js");
const Context = G.SongContext || (typeof require === "function" ? require("./context.js") : null);
const Arts = G.Artists || require("./artists.js");
const { Deezer, ReccoBeats, ListenBrainz, MusicBrainz } = Cat;

/* what each rejection reason is about, in this playlist only (FB-005), so it's used only there and never against the song's artist, genre
   or scene as a whole: tempo, energy, rhythm and momentum; mood, genre, atmosphere, vocals and production; "identity" (this recording doesn't
   fit, cause unknown); "pop" (how well known it is); "repeat" (songs per artist); "similar" (too close to songs already here); "version"
   (the wrong recording of a song that may be right). null, a reason that isn't listed ("Other reason") and no reason at all: the song stays
   out of this playlist and nothing else is inferred (FB-006) */
const ROUTE = new Map([["Too slow", "tempo"], ["Too fast", "tempo"], ["Too mellow", "energy"], ["Too energetic", "energy"], ["Incorrect rhythm", "rhythm"], ["Insufficient momentum", "momentum"],
  ["Incorrect mood", "mood"], ["Incorrect genre", "genre"], ["Incorrect atmosphere", "atmosphere"], ["Unsuitable vocals", "vocals"], ["Unsuitable production", "production"],
  ["Doesn't match the playlist's identity", "identity"], ["Excessive artist repetition", "repeat"], ["Too similar to existing songs", "similar"], ["Redundant selection", "similar"],
  ["Overplayed", "pop"], ["Excessively niche", "pop"], ["Incorrect version", "version"], ["Prefer another song", null]]);
/* the musical-compatibility reasons: two or more of one artist's songs rejected here for them, and none approved, rank that artist lower */
const COMPAT = new Set(["mood", "genre", "atmosphere", "vocals", "production", "identity"]);
const MOODS = {
  Party: { d: [.62, 1], e: [.5, 1] }, Hype: { e: [.75, 1] }, Danceable: { d: [.7, 1] }, "Feel-good": { v: [.55, 1] }, Chill: { e: [0, .55] },
  Romantic: { e: [0, .7], v: [.3, .85] }, Sad: { v: [0, .4], e: [0, .62] }, Dark: { v: [0, .38] }, Sensual: { d: [.6, 1], e: [.35, .8] },
  Workout: { e: [.65, 1] }, Focus: { e: [0, .6], ac: [.15, 1] }
};
const ENERGY = { low: [0, .5], medium: [.4, .75], high: [.65, 1] };
const TEMPO = { slow: [0, 96], mid: [90, 125], fast: [118, 250] };
const JUNK = /\b(karaoke|tribute|8[ -]?bit|lullaby|lullabies|cover band|sing along|music box|piano version|made famous|in the style of|tabata|zumba|workout (?:mix|version|music|songs|hits)|fitness|cardio (?:mix|music)|gym (?:music|hits)|running (?:music|songs)|\d{2,3} ?bpm|non-?stop|megamix|medley|dj mix|continuous mix|mixed by|originally performed|as made famous|cover version|bossa nova version|reggae version|acoustic version)\b/i;
/* compilation acts named after a style or a playlist ("Cumbia Sonidera", "Reggaeton Latino Hits", "Lofi Beats Mix"): never real artists */
const PG = "reggaeton|regueton|reggaeton|cumbia|cumbias|salsa|bachata|merengue|dembow|perreo|trap|hip ?hop|rap|lo-?fi|chillhop|chill|chillout|jazz|blues|rock|pop|house|techno|trance|edm|dubstep|phonk|drill|reggae|dancehall|soca|funk|disco|soul|r&b|rnb|gospel|country|metal|punk|ska|bossa ?nova|samba|tango|bolero|boleros|ranchera|rancheras|banda|corridos?|tumbados?|belicos?|alterados?|mariachi|vallenato|flamenco|k-?pop|j-?pop|afrobeats?|amapiano|synthwave|vaporwave|ambient|lounge|piano|classical|opera|christmas|navidad|villera|sonidera|tropical|urbano|latino|latina|latin|romantica|romantico|romanticas|viejo|vieja|clasico|clasicos|old ?school|deep|sad|gym|workout|party|fiesta|dance|baile|perreo|norteñ[oa]s?|nortena|grupera|duranguense|kizomba|zouk|forro|sertanejo|axe|pagode|mpb|emo|grunge|indie|electro|electronica|electronic|90s|80s|70s|2000s|rockabilly|psychobilly|surf|doo ?wop|swing|big band|bluegrass|polka|merengue|reggae|disco|motown|oldies";
const PS = "hits|hit|mix|mixes|all ?stars|masters|music|musica|beats|mania|lovers|exitos|éxitos|clasicos|nation|total|factory|collective|channel|radio|vibes|essentials|playlist|collection|coleccion|del momento|de oro|de siempre|para bailar|mix \\d+|\\d{4}";
const PSEUDO = new RegExp(`^(?:the |los |las |la |el |lo mejor de(?: la)? |top |best of |dj |exitos (?:de(?:l| la)? )?|grandes exitos (?:de(?:l| la)? )?|hits (?:de(?:l| la)? )?)?(?:(?:${PG})(?: y | and | & | )?)+(?:(?:${PS}) ?)*$`, "i");
const PSEUDO1 = new RegExp(`^(?:the |los |las |la |el )?(?:${PG})$`, "i");
function pseudoArtist(name) { const n = String(name || "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[!.,]+/g, "").replace(/\s+/g, " ");
  if (!n || (SC && SC.of(n).length)) return false; if (/^(various( artists)?|varios( artistas)?|va|v\/a|artistas varios|multi-?interpretes)$/.test(n)) return true;
  if (!PSEUDO.test(n)) return false; const words = n.split(" ").filter(w => !/^(the|los|las|la|el|y|and|&|dj|top)$/.test(w));
  return words.length >= 2 || PSEUDO1.test(n); }
/* seasonal songs only when the direction asks for them */
/* the request asks for what re matches: "no joke songs" and "no christmas songs" rule them out, they don't ask for them (the reader
   knows negation; without it, a plain match) */
const asks = (text, re) => { const t = String(text || ""); return G.Reader && G.Reader.mentions ? G.Reader.mentions(t, re) === "yes" : saysIt(re, t); };
const SLOWJAM = /\bslow[- ]?jams?\b|\blentos?\b|\bslow dance\b|\bbaladas? lentas?\b/i;
const NOVELTY = /\b(parody|parodies|meme|memes|novelty|joke songs?|funny songs?|kids|children|niños|infantil)\b/i;
const OCCASION = /\b(wedding|boda|road ?trip|karaoke|sing-?along|bbq|barbecue|carne asada|graduation|graduaci[oó]n|quincea[nñ]era|birthday|cumplea[nñ]os|baby shower|pool party|beach party|house party|family party|fiesta familiar)\b/i;
const CROWD = /\b(wedding|boda|road ?trip|karaoke|sing-?along|family|familia|graduation|graduaci[oó]n|quincea[nñ]era|bbq|barbecue|carne asada|reunion|reuni[oó]n)\b/i;
const HOLIDAY = /\b(christmas|xmas|navidad(?:es)?|navideñ[oa]s?|holiday|santa claus|jingle bells?|noël|noel|feliz navidad|año nuevo|new year'?s eve|halloween)\b/i;
const nn = Core.nameKey;
const fitRange = (x, r, soft = .12) => { if (x == null || !r) return null; if (x >= r[0] && x <= r[1]) return 1; const d = x < r[0] ? r[0] - x : x - r[1]; return Math.exp(-((d / soft) ** 2)); };
const bpmOf = b => (b == null ? null : b > 165 ? b / 2 : b < 68 ? b * 2 : b);
/* a tempo range asked for, and no tempo measured gives no answer (null), not a miss.
   Written as numbers ("170-180 BPM"): the measured tempo fits fully, and half or double of it fits a little less (.75). Tempo
   estimates are often half or double the felt tempo, and the filter (bpmOk) lets those through, so the fit mustn't then score them
   as far off; a song measured at 85-90 BPM can thus pass for 170-180.
   Written as a word ("slow", "mid", "fast"): as before, the tempo folded into 68-165 BPM (a slow song can read 140, half time), half of
   that for a low-energy song on a slow request, and, new, the measured tempo itself for a high-energy song above 165 BPM, so a 200 BPM
   punk song is fast rather than "100" */
const tempoFit = (b, r, word, e) => { if (!b || !r) return null;
  if (!word) return Math.max(fitRange(b, r, 8), .75 * Math.max(fitRange(b / 2, r, 8), fitRange(b * 2, r, 8)));
  const fb = bpmOf(b); return Math.max(fitRange(fb, r, 8), r[1] <= 100 && e != null && e < .6 ? fitRange(fb / 2, r, 8) : 0, b > 165 && e != null && e >= .7 ? fitRange(b, r, 8) : 0); };
const avg = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
/* a fair shuffle (Fisher–Yates), in place. Sorting with a random comparator isn't one: the first of 12 items came first 17% of the time, not 8% */
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
/* Give recent choices and the older catalog separate places in each source's request budget.
   The same artist gets a second turn only after other leads have had their first. */
function balanced(tracks) {
  const counts = new Map(), layers = [];
  for (const t of tracks) {
    const a = primary(t) || t.id, n = counts.get(a) || 0;
    (layers[n] ||= []).push(t); counts.set(a, n + 1);
  }
  return layers.flat();
}
function windowOf(rows, n, round) {
  if (rows.length <= n) return rows;
  const start = Math.max(0, round - 1) * n % rows.length;
  return rows.slice(start, start + n).concat(rows.slice(0, Math.max(0, start + n - rows.length)));
}
function seedSongs(P, n) {
  const seen = new Set(), unique = t => t && !seen.has(t.id) && seen.add(t.id);
  const refs = P.refs.filter(unique), manual = P.ev.manual.filter(unique);
  if (manual.length + refs.length < 24) return refs.concat(shuffle(manual)).slice(0, n);
  const round = P.pl?.round || 1;
  const nr = Math.min(refs.length, Math.max(n - manual.length, Math.ceil(n / 3)));
  const remaining = n - nr, recent = manual.slice(-12).reverse();
  const now = balanced(recent).slice(0, Math.ceil(remaining / 3));
  const chosen = new Set(now.map(t => t.id));
  const older = balanced(manual.filter(t => !chosen.has(t.id)));
  return windowOf(balanced(refs), nr, round).concat(now, windowOf(older, remaining - now.length, round));
}
/* a step that fails says so in the console instead of vanishing (the run carries on without it) */
const stepFailed = name => e => { try { console.warn("MIXER: the " + name + " step failed:", (e && e.message) || e); } catch {} };
const primary = t => Core.norm(Core.firstArtist(t.a));
/* written rejection feedback counts like the matching preset reason (REC-004) */
const TEXT_REASONS = [[/\b(mellow|boring|slow burn|sleepy|no energy|low energy|needs? more (?:energy|punch)|punch|aburrid|suave|tranquil|apagad)/i, "Too mellow"], [/\b(too slow|slow|lent[oa])\b/i, "Too slow"],
  [/\b(too (?:hard|loud|aggressive|intense)|too much energy|too energetic|agresiv|pesad)/i, "Too energetic"], [/\b(too fast|rapid[oa])\b/i, "Too fast"], [/\b(overplayed|overdone|heard (?:it )?too much|quemad|trillad|tiktok|viral)/i, "Overplayed"],
  [/\b(too niche|obscure|nobody knows|desconocid)/i, "Excessively niche"], [/\b(same artist|too many .* (?:songs|tracks)|(?:artist|artista)s? repe|repeat(?:ed|ing)? artist|mismo artista|mucho de (?:el|la) mism[oa])/i, "Excessive artist repetition"],
  [/\b(too similar|redundant|duplicate|muy parecid[oa]s?|redundante|repetid[oa]s?)\b/i, "Too similar to existing songs"],
  /* the wrong version, like the preset "Incorrect version": only text that names one (live, remix, sped up, a clean or explicit edit, karaoke, a cover…) */
  /* only text that names a version: "another one" or "a different take" asks for another song, "not the original feel" is about mood */
  [/\b(wrong|other|another|different|original|album|studio|radio) (version|edit|recording|mix)\b|\b(clean|explicit|censored|uncensored|live|acoustic|remix(ed)?|sped[ -]?up|slowed|karaoke|instrumental|extended|cover) (version|edit|recording|one|mix|take)\b|\bre-?mix(e[sd])?\b|\bnightcore\b|\bkaraoke\b|\bslowed (\+|and|&) reverb\b|\b(un)?censored\b|\b(a|an|un|es un) cover\b|\b(not|isn'?t|want|prefer|rather( have)?) the original( (version|recording|song|one))?(?=\s*([.,;:!?)]|$))|\botra versi[oó]n\b|\bversi[oó]n (equivocada|incorrecta|distinta|original|en vivo|ac[uú]stica|acelerada|lenta|limpia|expl[ií]cita|censurada|de estudio|del [aá]lbum|instrumental|karaoke|remix)\b|\b(la|una) (versi[oó]n|grabaci[oó]n) (en|ao) vivo\b|\bcensurad[oa]\b|\bsin censura\b|\b(no es|quiero|prefiero) (la|el) original( (versi[oó]n|grabaci[oó]n|canci[oó]n))?(?=\s*([.,;:!?)]|$))|\b(la|el) de estudio\b|^\s*(sped[ -]?up|slowed|live|acoustic|remix|en vivo|ac[uú]stica|acelerada)\s*[.!]?\s*$/i, "Incorrect version"]];
/* a description written in Spanish ("canciones para el gym", "tipo Bad Bunny") */
const inSpanish = text => /\b(canciones|musica|música|de los|para|del|años|que|con|sin|como|tipo|pa)\b/i.test(text || "");
/* a rejection's reasons: its preset one and the ones its written feedback names. A song removed to lower the capacity gives none */
/* a written reason counts only where it isn't negated: "not too slow", "no es lento", "nothing wrong with the tempo, just overplayed" */
const NEG_BEFORE = /\b(not|no|isn'?t|wasn'?t|aren'?t|don'?t|doesn'?t|didn'?t|never|nothing|nada|ni|tampoco|sin)\b(?:\s+\S+){0,2}\s*$/i;
const saysIt = (re, text) => { const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g"); let m;
  while ((m = g.exec(text))) { const before = text.slice(0, m.index).split(/[.,;:!?]|\b(?:but|pero|just|only|solo|sino)\b/i).pop();
    if (!NEG_BEFORE.test(before)) return true; if (!m[0].length) g.lastIndex++; } return false; };
const reasonsOf = r => { if (r.cut) return []; const out = r.reason ? [r.reason] : []; if (r.text) for (const [re, k] of TEXT_REASONS) if (saysIt(re, r.text) && !out.includes(k)) out.push(k); return out; };
/* what a rejection is evidence about (see ROUTE); empty: nothing but the exclusion */
const routesOf = r => new Set((r.reasons || reasonsOf(r)).filter(k => ROUTE.has(k)).map(k => ROUTE.get(k)).filter(Boolean));
/* a complaint about the version: the song and its artist may be right, so nothing else is read from it. A preset reason picked with it
   (written text naming the version beside "Unsuitable vocals") still counts for what it names */
const versionOnly = r => routesOf(r).has("version") && !(r.reason && ROUTE.get(r.reason) && ROUTE.get(r.reason) !== "version");
/* a rejection for musical compatibility, toward the artist pattern above */
const compatRej = r => [...routesOf(r)].some(k => COMPAT.has(k)) && !versionOnly(r);
/* a rejection that says nothing (no reason, "Prefer another song", "Other reason" alone, a capacity cut): the song stays out, nothing is inferred */
const neutralRej = r => !routesOf(r).size;

/* ---------- shared eligibility (hard requirements) ---------- */
function rules(pl, never) {
  const dir = pl.direction || {}, form = dir.form || {}, ex = dir.exclude || {};
  const block = Arts.banSet([...(never || []), ...(ex.artists || [])]);
  return { dir, form, block, exSongs: (ex.songs || []).filter(Boolean), versions: !!form.versions, era: form.era && form.era[0] ? form.era : null, explicit: form.explicit || "any",
    avoidHits: !!form.avoidHits || !!form.gems, gems: !!form.gems, preferHits: !!form.preferHits, langs: form.langs || [], notLangs: form.notLangs || [],
    instrumental: !!form.instrumental, holiday: asks(dir.text, HOLIDAY) || HOLIDAY.test([...(form.keywords || []), ...(form.moods || [])].join(" ")), crowd: !!form.crowd,
    novelty: asks(dir.text, NOVELTY) };
}
/* "Never suggest": IDs decide; exact full names only where there's no ID to compare (see artists.js) */
function blocked(t, R) { return Arts.banned(t, R.block); }
/* checked again when a run's results are saved: an artist banned or a song excluded while the run was going is left out */
/* The last check before a song is written to a playlist, the same on every route (audit 12 Dec 2026, §14.1): the direct bans, and
   everything eligible() checks against the playlist's current direction. A song waiting from an earlier direction and picked by
   Random fill (either engine) used to be committed even when it broke the new one. Returns the reason, or null when it may go in. */
function finalCheck(t, pl, never, getTrack) {
  if (!t) return "missing";
  if (Core.cooling(pl, t)) return "temporarily skipped";
  const R = rules(pl, never);
  if (blocked(t, R)) return "blocked";
  if (R.exSongs.some(id => { const x = getTrack(id); return id === t.id || (x && Core.sameRecording(x, t)); })) return "excluded";
  return eligible(t, R, getTrack) || styleCheck(t, R) || null;
}
const finalOk = (t, pl, never, getTrack) => !finalCheck(t, pl, never, getTrack);
function allowedNow(t, pl, never, getTrack) { const R = rules(pl, never); return !!t && !blocked(t, R) && !R.exSongs.some(id => { const x = getTrack(id); return id === t.id || (x && Core.sameRecording(x, t)); }); }
/* language: decided from the lyrics when LRCLIB has them; instrumentals pass; unknown songs are kept but ranked lower */
/* where an artist comes from (MusicBrainz area, via ListenBrainz) hints at the language they sing in: used only when a
   song's lyrics aren't on file. A hint alone ranks a song lower; a hint that agrees with the title's language rules it out. */
const AREA_LANG = (() => { const m = new Map(); const add = (l, s) => s.split("|").forEach(n => m.set(n, l));
  add("en", "united states|united kingdom|england|scotland|wales|northern ireland|ireland|canada|australia|new zealand|jamaica|trinidad and tobago|barbados|los angeles|new york|atlanta|chicago|houston|detroit|london|manchester|toronto|nashville|memphis|philadelphia|compton|brooklyn|seattle");
  add("es", "mexico|spain|argentina|colombia|chile|peru|venezuela|puerto rico|cuba|dominican republic|panama|ecuador|uruguay|paraguay|bolivia|costa rica|guatemala|honduras|el salvador|nicaragua|medellín|bogotá|cali|barranquilla|san juan|carolina|buenos aires|madrid|barcelona|santiago|lima|mexico city|ciudad de méxico|monterrey|guadalajara|caracas|panama city|santo domingo|culiacán|tijuana");
  add("pt", "brazil|portugal|angola|mozambique|cape verde|são paulo|rio de janeiro|belo horizonte|salvador|recife|lisbon");
  add("fr", "france|monaco|senegal|haiti|paris|marseille"); add("ko", "south korea|korea|seoul|busan"); add("ja", "japan|tokyo|osaka"); add("de", "germany|austria|berlin|hamburg"); add("it", "italy|rome|milan");
  add("zh", "china|taiwan|hong kong"); add("ru", "russia|moscow"); add("tr", "turkey|istanbul"); return m; })();
/* regional scenes say an artist's language when their country isn't on file (hand-written tiers only, and only when they agree) */
const SCENE_LANG = { kpop: "ko", khiphop: "ko", jpop_now: "ja", jrock: "ja", anime: "ja", city_pop: "ja", cpop: "zh", turkish_pop: "tr", arabic_pop: "ar", rai: "ar",
  french_rap: "fr", french_pop: "fr", german_rap: "de", schlager: "de", italian_pop: "it", italian_rap: "it", bollywood: "hi", punjabi: "hi", opm: "tl",
  funk_brasileiro: "pt", brazil_mpb: "pt", bossa_nova: "pt", samba_pagode: "pt", sertanejo: "pt", forro: "pt", axe: "pt", brazil_rap: "pt", fado: "pt",
  reggaeton_new: "es", reggaeton_classic: "es", trap_latino: "es", argentina_urbano: "es", chile_urbano: "es", spain_urbano: "es", dembow: "es", bachata: "es", salsa: "es", merengue: "es",
  cumbia: "es", vallenato: "es", corridos_tumbados: "es", regional_mexicano: "es", ranchera: "es", mexico_rap: "es", rock_es: "es", bolero: "es", banda: "es", norteno: "es", tango: "es",
  cuarteto: "es", champeta: "es", plena_panama: "es", tipico_panama: "es", pop_es: "es", ccm_es: "es", cantautor: "es", folklore_latam: "es",
  cumbia_regia: "es", cumbia_nortena: "es", cumbia_rap: "es", grupera: "es", michigan_rap: "en" };
const sceneLang = id => { const ls = new Set(kbOf(id).filter(handM).map(m => SCENE_LANG[m.key] || "?")); return ls.size === 1 && !ls.has("?") ? [...ls][0] : null; };
const areaLang = t => { const id = (t.aid || [])[0], a = ART.get(id); const ar = a && a.area ? AREA_LANG.get(String(a.area).toLowerCase()) : null, sl = id ? sceneLang(id) : null, tl = id ? ATL.get(id) : null;
  /* an English-speaking country with an artist whose scene or song titles are in another language (Becky G, Romeo Santos): that language */
  if (ar === "en" && (sl || tl) && (sl || tl) !== "en") return sl || tl; return ar || sl || tl || null; };
/* no country on file: the language most of an artist's own song titles are written in (3+ readable titles, 70% agreeing) */
const ATL = new Map();
function titleLang(id, tracks) { if (!id || ATL.has(id)) return; const g = (tracks || []).filter(t => (t.aid || [])[0] === id).map(t => Cat.guessLang(t.t)).filter(Boolean); if (g.length < 3) return;
  const c = new Map(); g.forEach(l => c.set(l, (c.get(l) || 0) + 1)); const [l, n] = [...c].sort((a, b) => b[1] - a[1])[0]; if (n / g.length >= .7) ATL.set(id, l); }
/* A language request ("en español", "nothing in English") is a requirement, so a song gets in on evidence (owner's decision, 13 Dec 2026):
   its own lyrics; else the lyrics of the artist's other songs (artistLangs looks them up); else its title, read together with the
   artist's country and scenes. The country alone never says what a song is in, but when it is the only clue and it points to another
   language, the song isn't admitted: an English song by a US artist can't reach a Spanish playlist for want of lyrics on file.
   "check": not looked up yet with only a contrary clue, so not admitted until looked up. */
function langVerdict(t, R) {
  if (!R.langs.length && !R.notLangs.length) return "ok";
  const L = t.lang, al = areaLang(t), other = l => !!l && ((R.langs.length > 0 && !R.langs.includes(l)) || R.notLangs.includes(l));
  if (!L || !L.src) return other(al) ? "check" : "unknown";
  if (L.src === "unknown") return other(al) ? "no" : "unknown"; /* looked up (lyrics, the artist's lyrics): nothing but a contrary clue */
  if (L.src === "instrumental") return R.langs.length ? "no" : "ok";
  if (L.src === "title" && other(L.main) && other(al)) return "no";
  if (L.src === "title" && other(L.main) && al && !other(al)) return "unknown"; /* a one-word title ("Baby") against the artist's own language */
  const sure = L.src === "lyrics" || L.src === "artist"; /* "artist": the lyrics of two or more of their songs agree */
  if (R.notLangs.length && L.main && R.notLangs.includes(L.main)) return sure ? "no" : "doubt";
  /* a song in the language asked for is mainly in it: an English song with a Spanish verse isn't "en español"; a Spanish one with an
     English hook is ("spanglish"/"bilingual" asks for both) */
  if (R.langs.length && !(L.main ? R.langs.includes(L.main) : L.langs.some(l => R.langs.includes(l)))) return sure ? "no" : "doubt";
  return "ok";
}
/* an explicit BPM range is a requirement; tempo words (slow/mid/fast) only rank */
function bpmOk(t, R) { const r = R.form.bpm; if (!Array.isArray(r) || !r[0] || !t.f || t.f.none || !t.f.bpm) return true; const b = t.f.bpm; return [b, b / 2, b * 2].some(x => x >= r[0] - 6 && x <= r[1] + 6); }
function eligible(t, R, getTrack, opts = {}) {
  if (!t || !t.t) return "missing";
  if (blocked(t, R)) return "blocked";
  if (R.exSongs.some(id => { const x = getTrack(id); return id === t.id || (x && Core.sameRecording(x, t)); })) return "excluded";
  if (R.instrumental && t.lang && t.lang.src === "lyrics") return "vocals"; /* lyrics on file: the song has vocals */
  if (!R.versions && Core.versionTags(t.t).length && !opts.allowVersions && !(R.instrumental && Core.versionTags(t.t).join() === "instrumental")) {
    /* a version in the language the playlist asks for is fine ("Korean Ver." on a Korean playlist) */
    const LV = { japanese: "ja", korean: "ko", english: "en", chinese: "zh", mandarin: "zh", cantonese: "zh", spanish: "es", portuguese: "pt", french: "fr", german: "de" };
    const m = /\b(japanese|korean|english|chinese|mandarin|cantonese|spanish|portuguese|french|german) ?ver/i.exec(t.t);
    if (!(m && Core.versionTags(t.t).join() === "language version" && R.langs.includes(LV[m[1].toLowerCase()]))) return "version";
  }
  if (JUNK.test(t.a) || JUNK.test(t.t)) return "junk";
  if (String(t.a || "").split(/;\s*/).some(pseudoArtist)) return "compilation";
  if (SC && !R.novelty && String(t.a || "").split(/;\s*/).some(SC.novelty)) return "novelty";
  if (!R.holiday && (HOLIDAY.test(t.t) || HOLIDAY.test(t.al || ""))) return "seasonal";
  if (R.explicit === "clean" && xp(t) === "explicit") return "explicit";
  if (R.explicit === "explicit" && t.exp === "clean") return "clean";
  { const y = t.firstY || t.y; if (R.era && y && (y < R.era[0] || y > R.era[1])) return "era"; } /* the first release decides, as in eraVerdict */
  if (R.avoidHits && ((t.rank || 0) > (R.gems ? 560000 : 750000) || (popOf(t) || 0) >= (R.gems ? 75 : 85))) return "hit";
  { const lv = langVerdict(t, R); if (lv === "no" || (lv === "check" && !opts.beforeLookup)) return "language"; } /* beforeLookup: an early pass; the language check comes after the lookup */
  if (!bpmOk(t, R)) return "tempo";
  return null;
}

/* ---------- catalog look-ups shared by both engines ---------- */
/* audio features: ReccoBeats when it knows the song; otherwise Listen estimates them from the 30-second preview */
const lsLimit = (() => { let n = 0; const q = []; const next = () => { if (n >= 3 || !q.length) return; n++; const [fn, res] = q.shift(); fn().then(res, () => res(null)).finally(() => { n--; next(); }); }; return fn => new Promise(res => { q.push([fn, res]); next(); }); })();
async function featuresFor(tracks, save) {
  for (const t of tracks) Core.clearLegacyAudio(t);
  const need = tracks.filter(t => t && t.isrc && (!t.f || (t.f.none && !t.f.tmp && !(t.f.at > Date.now() - 30 * 864e5)) || (!t.f.none && t.f.e == null))); /* (popularity alone isn't sound) */
  if (need.length) {
    let m = new Map(); try { m = await ReccoBeats.features(need.map(t => t.isrc)); } catch { m.checked = new Set(); }
    /* "none" only for a song ReccoBeats was asked about and doesn't know (asked again after 30 days); after a failed request it stays unknown */
    /* sound counts as known only with sound values: a popularity figure alone (the audio request failed, the track request answered)
       is kept, but the song is still "no sound yet", so its preview is analysed and ReccoBeats is asked again later */
    const upd = [];
    for (const t of need) {
      const f = m.forTrack ? m.forTrack(t) : m.get(t.isrc);
      if (f?.e != null) t.f = { ...f };
      else if (m.checked && !m.checked.has(t.isrc)) { t.f = { ...f, none: 1, tmp: 1 }; continue; }
      else t.f = { ...f, none: 1, at: Date.now() };
      upd.push(t);
    }
    const L = G.Listen || (typeof require !== "undefined" ? (() => { try { return require("./listen.js"); } catch { return null; } })() : null);
    const deaf = need.filter(t => t.f.none && t.prev && L); /* previews end about 15 minutes after Deezer hands them out: only links still working */
    await Promise.all(deaf.filter(t => Cat.prevLeft(t) > 60e3).slice(0, 16).map(t => lsLimit(() => L.fromUrl(t.prev)).then(f => { if (f && f.e != null) { if (t.f.tmp) upd.push(t); t.f = Object.assign({ sp: t.f.sp, pop: t.f.pop, rbV: t.f.rbV }, f); } }).catch(() => {})));
    for (const t of need) if (t.f && t.f.tmp) { const p = t.f.pop; delete t.f; if (p != null) t.pop = p; } /* unknown after a failed request: not saved, asked again next time */
    if (save && upd.length) save(upd);
  }
}
/* a song's own listener tags (ListenBrainz recording and release tags, and Last.fm track tags with a key): "sexy", "sad",
   "female rap", "perreo"… kept on the song as t.tg = [[tag, weight 0–1], …] (empty when listeners haven't tagged it) */
async function songTagsFor(tracks, { lastfm = 0 } = {}) {
  const need = tracks.filter(t => t && t.tg === undefined && t.t && t.a); if (!need.length) return;
  try { const m = await Cat.LB.lookup(need); const tg = await Cat.LB.tags([...m.values()].map(v => v.rec), { own: true });
    for (const t of need) { const v = m.get(t.id); if ((m.failed && m.failed.has(t.id)) || (v && tg.failed && tg.failed.has(v.rec))) continue; /* couldn't check: ask again later */
      const T = v && tg.get(v.rec); const tot = T ? Object.values(T).reduce((a, b) => a + b, 0) : 0; t.tg = tot >= 2 ? vecOf(T) || [] : []; } } catch {}
  const LF = Cat.LastFm; if (lastfm && LF && LF.key()) await Promise.all(need.filter(t => !(t.tg || []).length).slice(0, lastfm).map(async t => {
    try { const T = await LF.trackTags(t.t, Core.firstArtist(t.a)); if (T) t.tg = vecOf(T) || []; } catch {} }));
}
/* songs with no lyrics of their own on file and only a clue pointing away from the request: the lyrics of up to three of the artist's
   other songs decide (two agreeing). Cached per artist on the artist record; budget: artists per call and a time limit */
const ALY = new Map();
async function artistLyricLang(aid) {
  if (aid == null) return null; if (ALY.has(aid)) return ALY.get(aid); const a = ART.get(aid);
  if (a && a.lyl && Date.now() - (a.lyl.at || 0) < ART_TTL) { ALY.set(aid, a.lyl.main || null); return a.lyl.main || null; }
  const p = (async () => { const tops = await Deezer.top(aid, 5).catch(() => []); const by = {}; let n = 0;
    for (const x of tops.slice(0, 4)) { if (n >= 3) break; const L = await Cat.languageOf(x, true).catch(() => null); if (L && L.src === "lyrics" && L.main) { by[L.main] = (by[L.main] || 0) + 1; n++; } }
    const top = Object.entries(by).sort((u, v) => v[1] - u[1])[0], main = top && top[1] >= 2 && top[1] / n >= .66 ? top[0] : null;
    ART.set(aid, Object.assign({}, ART.get(aid) || {}, { lyl: { main, n, at: Date.now() } })); artSave(); return main; })();
  ALY.set(aid, p); const v = await p; ALY.set(aid, v); return v;
}
async function artistLangs(tracks, R, budget = { n: 6 }, wait = 6000) {
  if (!R.langs.length && !R.notLangs.length) return;
  const need = tracks.filter(t => t && t.lang && t.lang.src === "unknown" && (t.aid || [])[0] != null && langVerdict(t, R) === "no");
  const aids = [...new Set(need.map(t => t.aid[0]))].filter(a => ALY.has(a) || (ART.get(a) || {}).lyl || budget.n-- > 0);
  await Promise.race([Promise.all(aids.map(a => artistLyricLang(a).catch(() => null))), Core.sleep(wait)]);
  for (const t of need) { const m = ALY.get(t.aid[0]); if (typeof m === "string") t.lang = { main: m, langs: [m], src: "artist" }; }
}
async function langsFor(tracks, save, deep = false) {
  const need = tracks.filter(t => t && (!t.lang || (deep && !t.lang.deep && (t.lang.src === "unknown" || t.lang.src === "title"))));
  if (!need.length) return;
  await Promise.all(need.map(t => Cat.languageOf(t, deep).catch(() => null)));
  if (save) save(need.filter(t => t.lang));
}
const vibe = f => { if (!f || f.none) return ""; const p = [];
  if (f.e != null) p.push(f.e >= .75 ? "high energy" : f.e <= .4 ? "mellow" : ""); if (f.d != null && f.d >= .78) p.push("very danceable");
  const b = bpmOf(f.bpm); if (b) p.push((f.est ? "about " : "") + Math.round(b) + " BPM"); return p.filter(Boolean).slice(0, 2).join(", "); };

/* ---------- evidence → profile ---------- */
async function buildProfile(ctx, say) {
  const pl = ctx.latest(); if (!pl) throw new Core.OpError("GONE", "This playlist was deleted.");
  const R = rules(pl, ctx.never), get = ctx.getTrack, ev = Core.evidence(pl, get);
  const refs = (R.dir.refs || []).map(get).filter(Boolean);
  const W = new Map(); const add = (id, name, w, tag) => { if (!id) return; const c = W.get(id) || { id, name, w: 0, known: false, tags: new Set() }; c.w += w; if (name && !c.name) c.name = name; if (tag) c.tags.add(tag); W.set(id, c); };
  const names = t => String(t.a || "").split(/;\s*/);
  say && say("Reading this playlist's direction and decisions…");
  for (const t of refs) (t.aid || []).forEach((id, i) => add(id, names(t)[i], i ? 1.2 : 3, "ref"));
  for (const a of R.dir.artists || []) add(a.id, a.name, 3, "ref");
  const recent = new Set(ev.manual.length >= 24 ? ev.manual.slice(-12) : []);
  for (const t of ev.manual) (t.aid || []).forEach((id, i) => add(id, names(t)[i], (i ? .4 : 1) * (recent.has(t) ? 1.5 : 1), "pl"));
  for (const t of ev.mandatory) (t.aid || []).slice(0, 1).forEach(id => add(id, names(t)[0], 1, "pl"));
  for (const t of ev.delegated) (t.aid || []).slice(0, 1).forEach(id => add(id, names(t)[0], .3, "pl"));
  for (const c of W.values()) {
    c.known = c.tags.has("pl");
    // Diminishing returns for repeated artists. Preserve explicit references.
    if (recent.size && c.known && !c.tags.has("ref") && c.w > 2) c.w = 1 + Math.sqrt(c.w - 1);
  }
  // rejection patterns (QUAL-007/008): each reason only where it belongs (see ROUTE), as soft ranking evidence weighed against approvals.
  // No rejection removes an artist, a genre or a scene: an artist ranks lower only after 2+ of their songs were rejected here for musical
  // compatibility and none approved. The "Never suggest" list is the only hard artist exclusion
  const rejBy = new Map(), apBy = new Map(), reasons = {};
  for (const t of ev.manual) apBy.set(primary(t), (apBy.get(primary(t)) || 0) + 1);
  for (const r of ev.rejected) { const rs = reasonsOf(r); rs.forEach(k => (reasons[k] = (reasons[k] || 0) + 1)); r.reasons = rs; if (!compatRej(r)) continue; rejBy.set(primary(r.t), (rejBy.get(primary(r.t)) || 0) + 1); }
  const doubt = new Set([...rejBy].filter(([a, k]) => k >= 2 && !apBy.get(a)).map(([a]) => a));
  // seeds from the guided form: genre charts and Deezer's editorial playlists for each genre/mood
  const pool = []; let fails = 0; const f = R.form; const genres = (f.genres || []).filter(g => g.id); const moods = f.moods || [];
  /* a long approval history says more than charts and generic mood playlists: skip those unless genres or styles were named */
  const longHistory = ev.manual.length >= 50 && !genres.length && !(f.keywords || []).length;
  for (const g of longHistory ? [] : genres.slice(0, 4)) {
    if (ctx.stopped && ctx.stopped()) break;
    try { say && say(`Looking at ${g.name}…`); const tr = await Deezer.chart(g.id, 50);
      tr.forEach(t => { (t.aid || []).slice(0, 1).forEach(id => add(id, names(t)[0], .5, "genre")); pool.push(Object.assign(t, { _why: `On the ${g.name} charts` })); }); } catch { fails++; }
  }
  const qs = []; const gn = (f.genres || []).map(g => g.name.replace(/\/.*$/, "")); const kw = (f.keywords || []).slice(0, 3);
  /* a bare mood word finds the wrong playlists ("Romantic" is classical music's Romantic era): search the phrase people use */
  const esText = inSpanish(R.dir.text);
  /* a mood with one language asked for: the phrase in that language ("sad songs in Spanish" → "canciones tristes", not "sad songs latino") */
  const L1 = R.langs.length === 1 ? R.langs[0] : null;
  const PQ = { Sad: "músicas tristes", Romantic: "músicas românticas", Chill: "música relaxante", Party: "festa", "Feel-good": "músicas alegres", Workout: "treino", Focus: "música para estudar", Danceable: "música para dançar", Hype: "músicas animadas" };
  const MQ = m => (L1 === "pt" && PQ[m] ? PQ[m] : null) || ((esText || L1 === "es") ? { Sad: "canciones tristes", Romantic: "canciones de amor", Chill: "música relajante", Party: "fiesta", "Feel-good": "canciones alegres", Workout: "música para entrenar", Focus: "música para concentrarse", Danceable: "música para bailar", Hype: "música con energía", Dark: "música oscura", Sensual: "música sensual" }
    : { Sad: "sad songs", Romantic: "love songs", Chill: "chill vibes", Party: "party hits", "Feel-good": "feel good hits", Workout: "workout hits", Focus: "focus music", Danceable: "dance hits", Hype: "hype songs", Dark: "dark music", Sensual: "sensual songs" })[m] || m;
  kw.forEach(k => qs.push(moods.length ? `${k} ${moods[0]}` : k));
  if (moods.length && gn.length) gn.slice(0, 2).forEach(g => qs.push(`${g} ${moods[0]}`)); else if (moods.length) moods.slice(0, 2).forEach(m => qs.push(MQ(m))); else gn.slice(0, 2).forEach(g => qs.push(g));
  /* an occasion with no genre named ("wedding party hits"): Deezer's playlists for that occasion know the songs everyone knows */
  const occ = !genres.length && !(f.keywords || []).length ? String(R.dir.text || "").match(OCCASION) : null;
  if (occ) qs.unshift(`${occ[1].toLowerCase()} ${R.crowd || R.preferHits ? "hits" : "party"}`);
  /* crowd-pleasers with no style, artist or song named: Deezer's occasion playlists are mostly new dance remixes of old hits,
     so the mainstream scenes (see scenesFor) lead instead */
  const crowdOnly = R.crowd && !genres.length && !(f.keywords || []).length && !refs.length && !(R.dir.artists || []).length && !ev.manual.length;
  if (crowdOnly) qs.length = 0;
  const moodOnly = !kw.length && !gn.length && moods.length && (L1 === "es" || L1 === "pt");
  if (R.langs.length === 1 && qs.length && !moodOnly) qs[0] = qs[0] + " " + ({ es: "latino", pt: "brasil", fr: "français", it: "italiano", de: "deutsch", ko: "k-pop", ja: "j-pop" }[R.langs[0]] || "");
  /* no genre, style or mood named ("songs from 2016", "songs in Korean", "high energy songs"): start from Deezer's
     playlists for the years, the language or the feel that was asked for */
  if (!qs.length && !crowdOnly && !genres.length && !(R.dir.refs || []).length && !(R.dir.artists || []).length && !ev.manual.length) {
    const L = R.langs.length === 1 ? R.langs[0] : null, era = R.era;
    const LQ = { es: "éxitos en español", pt: "sucessos brasileiros", fr: "hits français", it: "hit italiane", de: "deutsche hits", ko: "korean hits", ja: "japanese hits", hi: "bollywood hits", ar: "arabic hits", tr: "türkçe pop", ru: "русские хиты", zh: "chinese pop", en: "hits" };
    const mid = era ? Math.floor((Math.max(era[0], 1950) + Math.min(era[1], new Date().getFullYear())) / 2) : null;
    const when = !era ? "" : era[0] === era[1] ? String(era[0]) : mid < 2000 ? `${String(mid).slice(2, 3)}0s` : `${Math.floor(mid / 10) * 10}s`;
    const feel = f.energy === "high" ? (esText ? "música movida" : "upbeat hits") : f.energy === "low" ? (esText ? "música tranquila" : "chill songs") : f.tempo === "fast" ? (esText ? "música movida" : "upbeat hits") : f.tempo === "slow" ? (esText ? "canciones lentas" : "slow songs") : R.crowd ? "party hits" : R.gems ? "underground" : "";
    const lq = L ? LQ[L] || "" : "";
    [[when, lq || "hits"], [feel, when, L ? lq : ""], [lq]].forEach(parts => { const q = parts.filter(Boolean).join(" ").trim(); if (q && q !== "hits") qs.push(q); });
    if (!qs.length && when) qs.push(when + " hits");
  }
  /* the playlist searches don't depend on each other: all at once; results are added in the original order */
  const found0 = await Promise.all((longHistory ? [] : [...new Set(qs)].slice(0, 3)).map(async q => {
    if (ctx.stopped && ctx.stopped()) return null;
    try { say && say(`Browsing “${q.trim()}” playlists…`); const pls = (await Deezer.playlists(q.trim(), 6)).filter(p => p.n >= 15).sort((a, b) => b.editor - a.editor).slice(0, 2);
      return await Promise.all(pls.map(async p => ({ p, tr: await Deezer.playlistTracks(p.id, 100) })));
    } catch { fails++; return null; }
  }));
  for (const lists of found0) for (const { p, tr } of lists || []) tr.forEach(t => { (t.aid || []).slice(0, 1).forEach(id => add(id, names(t)[0], .25, "list")); pool.push(Object.assign(t, { _why: `From Deezer's “${p.title}” playlist` })); });
  for (const c of [...W.values()]) if (blocked({ a: c.name || "", aid: [c.id], t: "" }, R)) W.delete(c.id);
  /* a starting song by an artist no service knows (a handful of followers, no related artists, not in the map): their own
     other songs, and any artist the map knows who is named in their titles or credits ("Finished shoutout babyfaceray") */
  const hints = []; await Promise.all(seedSongs({ ev, refs, pl }, 8).map(async t => { const id = (t.aid || [])[0], name = names(t)[0]; if (!id || kbOf(id).length) return;
    try { const a = await Deezer.artist(id).catch(() => null); if (!a || a.fans > 300) return;
      /* their co-artists' Deezer pages are often someone else with the same name: not followed */
      (t.aid || []).slice(1).forEach(x => { if (!ev.manual.concat(refs).some(u => (u.aid || [])[0] === x)) W.delete(x); });
      const own = (await Deezer.search(name, 50).catch(() => [])).filter(x => (x.aid || []).includes(id) && x.id !== t.id && !Core.sameRecording(x, t));
      const credits = new Set(own.concat([t]).flatMap(x => x.aid || [])); titleLang(id, own.concat([t]));
      own.slice(0, 8).forEach(x => pool.push(Object.assign(x, { _why: `More from ${name}`, _trust: true })));
      const flat = Core.norm(own.concat([t]).map(x => `${x.t} ${x.a}`).join(" ")).replace(/[^a-z0-9$]+/g, "");
      if (SC) for (const [n0, m] of SC.BY_ARTIST) { if (!m.some(x => x.tier !== "wide")) continue; const k = n0.replace(/[^a-z0-9$]+/g, ""); if (k.length < 7 || !flat.includes(k)) continue;
        const e = sidOf(n0); if (!e || credits.has(e[0]) || hints.some(h => h.id === e[0])) continue;
        hints.push({ id: e[0], name: e[2], via: name }); add(e[0], e[2], .6, "ref"); } } catch {} }));
  const seenPool = new Set(); for (let i = pool.length - 1; i >= 0; i--) { const t = pool[i]; if (seenPool.has(t.id) || blocked(t, R)) pool.splice(i, 1); else seenPool.add(t.id); }
  // audio-feature profile from manual approvals and references (delegated picks excluded: QUAL-012)
  say && say("Measuring energy, tempo and mood…");
  const sample = ev.manual.concat(refs).filter(t => t.isrc); const pick = sample.length > 120 ? seedSongs({ pl, refs: refs.filter(t => t.isrc), ev: { manual: ev.manual.filter(t => t.isrc) } }, 120) : sample;
  /* rejected songs whose own sound a reason is about: the patterns below compare their energy, tempo and the rest */
  const reasoned = ev.rejected.filter(r => [...routesOf(r)].some(k => LEAN.has(k) || DIMS[k])).map(r => r.t);
  await featuresFor(pick.concat(reasoned), ctx.saveTracks);
  const fl = pick.map(t => t.f).filter(x => x && !x.none);
  /* the starting songs themselves are the anchors: every candidate song is compared with the closest one, on sound and on what the
     lyrics are about, so picks follow these songs rather than whatever else their artists made ("sounds like" songs first, then the most recent) */
  const anchorT = ev.manual.length + refs.length > 40 ? seedSongs({ pl, ev, refs }, 40)
    : [...new Map(refs.concat(ev.manual.slice().reverse()).map(t => [t.id, t])).values()];
  if (anchorT.length) { if (Cat.Spotify && Cat.Spotify.ready()) await Promise.race([Cat.Spotify.matchAll(anchorT.slice(0, 12)), Core.sleep(5000)]).catch(() => null);
    await featuresFor(anchorT, ctx.saveTracks);
    if (Cat.themesOf) { say && say("Reading what your songs are about…"); await Promise.race([Promise.all(anchorT.slice(0, 8).map(t => Cat.themesOf(t, true).catch(() => null))), Core.sleep(7000)]); } }
  /* listener tags of the starting songs, and of songs rejected for a part of them that tags describe (genre, atmosphere, identity) */
  const tagRej = ev.rejected.filter(r => [...routesOf(r)].some(k => (DIMS[k] || []).includes("tg"))).map(r => r.t).slice(-8);
  if (anchorT.length || tagRej.length) await Promise.race([songTagsFor(anchorT.slice(0, 12).concat(tagRej), { lastfm: 6 }), Core.sleep(6000)]);
  const anchors = anchorT.map(t => ({ id: t.id, f: t.f && !t.f.none ? t.f : null, th: t.th && strongTh(t.th) ? t.th : null, exp: xp(t) || null, tg: (t.tg || []).length ? t.tg : null }));
  /* References retain 70% of the direction when present. Split the rest between
     recent choices and longer-term evidence, independent of playback ordering. */
  const nRef = anchorT.filter(t => refs.includes(t)).length, nAp = anchorT.length - nRef;
  const strength = t => recent.has(t) ? 2 : 1;
  const total = anchorT.reduce((w, t) => w + (refs.includes(t) ? 0 : strength(t)), 0);
  const dir = anchorT.length ? directionOf(anchorT.map(t => ({ t, w: refs.includes(t) ? (nAp ? .7 : 1) / nRef : (nRef ? .3 : 1) * strength(t) / total }))) : null;
  /* a starting song's sharpest lyric theme, searched as Deezer playlists in its language and style ("sensual latin pop", "desamor pop",
     "bélicos corridos tumbados"): songs in the same vibe, beyond the artists the song's own artist is linked to */
  if (anchorT.length && anchorT.length <= 12 && !longHistory) {
    const qs2 = []; for (const t of anchorT.slice(0, 8)) { const th = t.th; if (!th || !strongTh(th)) continue; const L = (t.lang && t.lang.main) || null;
      const k = Object.keys(THEME_Q).filter(k => (th[k] || 0) >= .45).sort((a, b) => th[b] - th[a])[0]; const phrase = k && L && THEME_Q[k][L]; if (!phrase) continue;
      const sc = kbOf((t.aid || [])[0]).find(m => m.tier !== "wide"), g = sc && SC && SC.SCENES[sc.key] ? SC.SCENES[sc.key].name.replace(/\s*\(.*?\)\s*/g, " ").trim().toLowerCase() : "";
      const q = (phrase + (g && !phrase.includes(g) ? " " + g : "")).trim(); if (!qs2.includes(q)) qs2.push(q); }
    const got = await Promise.all(qs2.slice(0, 2).map(async q => { if (ctx.stopped && ctx.stopped()) return null;
      try { say && say(`Browsing “${q}” playlists…`); const pls = (await Deezer.playlists(q, 6)).filter(p => p.n >= 15).sort((a, b) => b.editor - a.editor).slice(0, 1);
        return await Promise.all(pls.map(async p => ({ p, tr: (await Deezer.playlistTracks(p.id, 40)).slice(0, 24) }))); } catch { fails++; return null; } }));
    for (const lists of got) for (const { p, tr } of lists || []) tr.forEach(t => { (t.aid || []).slice(0, 1).forEach(id => add(id, names(t)[0], .2, "list")); pool.push(Object.assign(t, { _why: `From Deezer's “${p.title}” playlist`, _lead: true })); }); /* weighed early, with the songs listeners play with yours */
  }
  const prof = {}; if (fl.length >= 5) for (const k of ["e", "d", "v"]) { const xs = fl.map(x => x[k]).filter(x => x != null); const m = avg(xs); const sd = Math.sqrt(avg(xs.map(x => (x - m) ** 2)) || 0); prof[k] = [m, Math.max(sd, .1)]; }
  const fx = (list, k) => list.map(r => r.t.f && !r.t.f.none ? (k === "bpm" ? bpmOf(r.t.f.bpm) : r.t.f[k]) : null).filter(x => x != null);
  const byReason = ks => ev.rejected.filter(r => r.reasons.some(k => ks.includes(k)));
  const kinds = list => { const m = new Map(); list.forEach(t => kindsOf(t).forEach(k => m.set(k, (m.get(k) || 0) + 1))); return m; };
  const pat = {
    mellow: fx(byReason(["Too mellow"]), "e"), hot: fx(byReason(["Too energetic"]), "e"), slow: fx(byReason(["Too slow"]), "bpm"), fast: fx(byReason(["Too fast"]), "bpm"),
    momentum: fx(byReason(["Insufficient momentum"]), "d"), /* the rhythm's drive: danceability */
    /* reasons with no direction (rhythm, the compatibility reasons): the rejected songs themselves, compared on that part only. Not when
       the complaint is the version: the song itself may be right */
    misfit: Object.fromEntries(Object.keys(DIMS).map(k => [k, ev.rejected.filter(r => routesOf(r).has(k) && !versionOnly(r))
      .map(r => ({ f: r.t.f && !r.t.f.none ? r.t.f : null, tg: (r.t.tg || []).length ? r.t.tg : null })).filter(x => x.f || x.tg).slice(-40)])), /* the latest 40 of each */
    overplayed: reasons["Overplayed"] || 0, niche: reasons["Excessively niche"] || 0,
    kinds: kinds(ev.rejected.filter(r => routesOf(r).has("version")).map(r => r.t)), /* the kinds of version rejected as the wrong one */
    repetition: (reasons["Excessive artist repetition"] || 0) > 0, similar: ev.rejected.filter(r => routesOf(r).has("similar")).length /* one per rejected song, however many words said it */
  };
  /* what was approved here (and the starting songs), to weigh each pattern against */
  const apT = ev.manual.concat(refs), ap = { f: fl, hit: apT.filter(t => hitness(t) >= .5).length, obs: apT.filter(t => obscurity(t) >= .5).length, kinds: kinds(apT) };
  const tgt = {};
  if (f.energy && ENERGY[f.energy]) tgt.e = ENERGY[f.energy];
  if (Array.isArray(f.bpm) && f.bpm[0]) tgt.bpm = f.bpm; else if (f.tempo && TEMPO[f.tempo]) { tgt.bpm = TEMPO[f.tempo]; tgt.bpmWord = true; }
  /* "aggressive" UK drill or phonk: the style is the intensity. Their beats measure as mid energy, so "hype" there means the genre's harder end, not 0.75+ */
  const HARD = /drill|grime|phonk|trap|rage|metal|punk|hardcore|hardstyle|gabber|drum ?(and|&|n) ?bass|dnb|dubstep|industrial|crunk|horrorcore|thrash|screamo|mosh|drift/i;
  const hardStyle = (f.keywords || []).some(k => HARD.test(k));
  /* and the other way round: acoustic jazz, bossa or folk all measure as low energy, so "mellow" there means the genre's softer end */
  const SOFT = /jazz|bossa|classical|folk|acoustic|piano|bolero|blues|soul|singer|cantautor|trova/i;
  const softStyle = !hardStyle && (f.keywords || []).some(k => SOFT.test(k));
  const calm = m => { const t = MOODS[m]; return t && t.e && t.e[0] === 0 ? Object.assign({}, t, { e: [0, +(t.e[1] * .75).toFixed(2)] }) : t; };
  const moodOf = m => (hardStyle && (m === "Hype" || m === "Workout") ? { e: [.55, 1] } : softStyle && /^(Chill|Sad|Romantic|Focus)$/.test(m) ? calm(m) : MOODS[m]);
  /* a mood the title asks for that the playlist's own songs don't have (an ironic or idiomatic title: "soul crushing gym session" over
     40 quiet, sad songs): with 10+ measured songs and under a quarter of them in that mood's range, the songs decide and the mood is set
     aside (asking for both let 5 of 445 candidates through). With fewer songs, the title's mood counts as before */
  const moodAside = moodsAside(moods, fl, moodOf);
  const moodT = moods.filter(m => !moodAside.includes(m)).map(moodOf).filter(Boolean); if (R.instrumental) moodT.push({ ins: [.5, 1] }); /* no vocals: ReccoBeats' instrumentalness */
  /* "slow jams": uptempo R&B measures the same energy, but it's far more danceable and upbeat ("Family Affair": 0.93 danceability, 0.97 valence) */
  if (asks(R.dir.text, SLOWJAM)) tgt.slowJam = { d: [0, .8], v: [0, .75] }; /* a requirement like energy, not a mood that others can make up for */
  if (hardStyle && tgt.e && tgt.e[0] >= .65) tgt.e = [.55, 1]; else if (softStyle && tgt.e && tgt.e[0] === 0) tgt.e = [0, +(tgt.e[1] * .75).toFixed(2)];
  /* release years the user tends to approve here (with 15+ approvals): far outside them ranks lower */
  const ys = ev.manual.map(t => t.y).filter(Boolean).sort((a, b) => a - b); const yr = ys.length >= 15 ? { lo: ys[Math.floor(ys.length * .15)], hi: ys[Math.floor(ys.length * .85)] } : null;
  /* a request with no genre, artist, song or language ("songs from 2016"): Deezer's playlists for it lean French, so songs
     in a language other than the request's own (English or Spanish) rank lower. Never a filter. */
  const seedless = !genres.length && !(f.keywords || []).length && !refs.length && !(R.dir.artists || []).length && !ev.manual.length && !R.langs.length;
  const home = seedless ? (inSpanish(R.dir.text) ? ["es", "en"] : ["en", "es"]) : null;
  /* niche starting songs (few plays): picks shouldn't be far more popular than them, unless the request asks for hits */
  const seedRanks = ev.manual.length <= 12 ? ev.manual.concat(refs).map(t => t.rank || 0).filter(r => r > 0).sort((a, b) => a - b) : [];
  const medR = seedRanks.length ? seedRanks[Math.floor(seedRanks.length / 2)] : 0;
  const niche = medR && medR < 300000 && !R.crowd && !R.preferHits && !R.avoidHits ? Math.max(400000, 2 * medR) : 0;
  return { fails, pl, R, ev, refs, W, doubt, hints, niche, pool: shuffle(pool).slice(0, 400), prof, anchors, ap, dir, dirWords: dir ? directionWords(dir) : null, pat, tgt, moodT, moodAside, yr, home, epoch: pl.epoch };
}
/* ---------- song closeness: a candidate against the starting songs ---------- */
/* playlist searches for a lyric theme, by the lyrics' language (no search for swearing alone) */
const THEME_Q = { sex: { en: "sexy", es: "sensual", pt: "sensual" }, flex: { en: "baddie", es: "bichota", pt: "baddie" }, party: { en: "party", es: "perreo", pt: "festa" },
  sad: { en: "sad songs", es: "desamor", pt: "sofrência" }, love: { en: "love songs", es: "canciones de amor", pt: "romântica" }, street: { en: "street rap", es: "bélicos", pt: "trap" },
  drugs: { en: "stoner", es: "420", pt: "420" }, faith: { en: "worship", es: "adoración", pt: "louvor" } };
const THX = () => G.Themes || (typeof require !== "undefined" ? (() => { try { return require("./themes.js"); } catch { return null; } })() : null);
/* a theme profile worth comparing: something stands out (a song that's just a little bit of everything says little) */
const strongTh = th => !!th && Object.values(th).some(x => x >= .45);
const kern = (d, sd) => Math.exp(-.5 * (d / sd) ** 2);
/* explicit or not, from the catalogs' labels, else Spotify's yes/no ("plain": Spotify says not explicit) */
/* closeness to the shared direction: above SS_MID helps, below it hurts; under SS_FAR (with enough measured) the song is out */
const SS_MID = +((typeof process !== "undefined" && process.env && process.env.SS_MID) || .5), SS_FAR = +((typeof process !== "undefined" && process.env && process.env.SS_FAR) || .3);
const xp = t => t.exp || (t.spx === 1 ? "explicit" : t.spx === 0 ? "plain" : "");
/* a key (0 = C … 11 = B) and mode (1 major, 0 minor) as a Camelot position: [1–12, major?]. Relative keys (C major, A minor) share a number */
const camelot = f => { if (f.k == null || f.k < 0 || f.m == null) return null; const n = f.m ? ((f.k * 7) % 12 + 7) % 12 + 1 : (((f.k + 3) * 7) % 12 + 7) % 12 + 1; return [n, !!f.m]; };
/* how alike two songs sound: energy, danceability, mood (valence) and tempo (half or double time counts as the same) */
function featSim(f, g) {
  const xs = []; const add = (w, x) => { if (x != null && !isNaN(x)) xs.push([w, x]); };
  if (f.e != null && g.e != null) add(.33, kern(f.e - g.e, .15)); if (f.d != null && g.d != null) add(.22, kern(f.d - g.d, .15)); if (f.v != null && g.v != null) add(.33, kern(f.v - g.v, .2));
  if (f.ac != null && g.ac != null) add(.12, kern(f.ac - g.ac, .25)); /* acoustic or produced */
  if (f.sc != null && g.sc != null) add(.12, kern(Math.min(f.sc, .6) - Math.min(g.sc, .6), .12)); /* rapped or sung */
  const a = bpmOf(f.bpm), b = bpmOf(g.bpm); if (a && b) add(.08, kern(Math.min(Math.abs(a - b), Math.abs(a - 2 * b), Math.abs(2 * a - b)) / Math.max(a, b), .1));
  /* tonality: major or minor, and how near the keys are on the circle of fifths (neighbours and relative keys mix well) */
  if (f.m != null && g.m != null) add(.06, f.m === g.m ? 1 : .35);
  const c1 = camelot(f), c2 = camelot(g); if (c1 && c2) { const d = Math.min(Math.abs(c1[0] - c2[0]), 12 - Math.abs(c1[0] - c2[0])); add(.06, d === 0 ? 1 : d === 1 ? .8 : d === 2 ? .45 : .2); }
  if (!xs.length) return null; const W = xs.reduce((u, [w]) => u + w, 0); const m = xs.reduce((u, [w, x]) => u + w * x, 0) / W;
  return (f.est || g.est) ? .5 + .7 * (m - .5) : m; /* estimated from a preview: less certain */
}
/* themes that set a song apart (most songs mention love, a party or a heartache; fewer are about sex, money, the street, drugs or God,
   or swear a lot): when a starting song has one, what the lyrics are about counts for more than how it sounds */
const SHARP = ["sex", "flex", "street", "drugs", "faith", "raw"];
const sharpTh = th => !!th && SHARP.some(k => (th[k] || 0) >= .45);
/* → 0–1 closeness to the nearest starting song, or null when nothing can be compared. Sound and lyric themes both count when both are
   known (themes 55% when the starting song's lyrics have a sharp theme, else 35%); a lyric-less or not-yet-read candidate is judged on sound */
/* ---------- tone: how a song treats its subject ----------
   Only from what listeners tagged the song with (1 = yes, null = unknown). Word-list rules on the lyrics were tried and checked against
   ListenBrainz listeners' tags on 160 songs: they caught 8–25% of the songs tagged with a tone and fired on 4–10% of the rest, too
   unreliable to rank by or to name in a reason, so they don't count (useLyrics turns them back on for that check) */
const TONES = ["playful", "confident", "hostile", "tender", "sad"];
const TONE_TAG = { playful: /\b(funny|comedy|humou?r|playful|silly|novelty|parody|fun)\b/, confident: /\b(confident|swagger|braggadocio|boastful|cocky)\b/,
  hostile: /\b(aggressive|angry|hostile|diss|violent|hate)\b/, tender: /\b(romantic|love song|love songs|tender|sweet|lovely)\b/, sad: /\b(sad|melanchol\w*|heartbreak|depress\w*|breakup|lonely|tearjerker)\b/ };
function tonesOf(t, useTags = true, useLyrics = false) {
  const r = t.trt, th = t.th, f = t.f && !t.f.none ? t.f : null, tags = useTags ? (t.tg || []).map(x => String(x[0]).toLowerCase()) : [];
  const out = {}; let any = false;
  for (const k of TONES) { let v = null;
    if (useLyrics && r && th) { const m = r.marks;
      v = k === "playful" ? (((m.laugh >= .3 || m.tease >= .6) && m.insult + m.threat < .6) || ((th.sex || 0) >= .45 && f && f.v >= .55 && f.d >= .6) ? 1 : 0)
        : k === "confident" ? ((m.boast >= .5 || ((th.flex || 0) >= .45 && r.me >= 4)) && (th.sad || 0) < .45 ? 1 : 0)
        : k === "hostile" ? (((m.insult >= .8 || m.threat >= .3) && r.you >= 3) || ((th.street || 0) >= .6 && (th.raw || 0) >= .45) ? 1 : 0)
        : k === "tender" ? (m.tender >= .8 && r.graphic <= 1 && (th.raw || 0) < .3 && (!f || f.e == null || f.e <= .7) ? 1 : 0)
        : (((th.sad || 0) >= .45 || m.vulnerable >= .4) && (!f || f.v == null || f.v <= .45 || f.m === 0) ? 1 : 0); }
    if (tags.some(x => TONE_TAG[k].test(x))) v = 1;
    out[k] = v; if (v != null) any = true; }
  return any ? out : null;
}
/* ---------- the starting songs' shared direction ----------
   Trait by trait (sound, what the lyrics are about, how graphic, tone, explicit): what the starting songs agree on counts most, what
   varies among them is left open. A candidate is scored on the traits it can be measured on (an unknown trait casts no vote) and keeps
   a record of what it continues and where it differs: the explanation is written from that record */
const TH_LABEL = { sex: "about sex", party: "about partying", flex: "about money and status", love: "about love", sad: "about heartbreak", street: "about the street", drugs: "about drugs", faith: "about faith", raw: "raw language" };
/* tempo as a place on a circle one octave round (80, 160 and 320 BPM are the same point): half- and double-time count as the same pulse,
   and 159 sits next to 160 instead of at the far end (audit 12 Dec 2026: 159 → 160 took the fit from 1 to 6e-20) */
const octOf = b => (b > 0 ? (((Math.log2(b / 80)) % 1) + 1) % 1 : null);
const circDist = (x, lo, span) => { const r = (((x - lo) % 1) + 1) % 1; return r <= span ? 0 : Math.min(r - span, 1 - r); };
/* the shortest arc holding every point: [start, length] */
function arcOf(xs) { const v = [...xs].sort((a, b) => a - b); if (v.length < 2) return [v[0], 0]; let gap = 1 - v[v.length - 1] + v[0], at = 0;
  for (let i = 1; i < v.length; i++) if (v[i] - v[i - 1] > gap) { gap = v[i] - v[i - 1]; at = i; } return [v[at], 1 - gap]; }
const FX = k => t => (t.f && !t.f.none && t.f[k] != null && !isNaN(t.f[k]) ? t.f[k] : null);
const DIR_TRAITS = [
  { k: "e", w: .14, tol: .15, hi: "high energy", lo: "low energy", more: "more energy", less: "less energy", get: FX("e") },
  { k: "d", w: .1, tol: .15, hi: "danceable", lo: "not for dancing", more: "more danceable", less: "less danceable", get: FX("d") },
  { k: "v", w: .12, tol: .2, hi: "upbeat", lo: "moody", more: "more upbeat", less: "moodier", get: FX("v") },
  { k: "ac", w: .06, tol: .25, hi: "acoustic", lo: "produced", more: "more acoustic", less: "more produced", get: FX("ac") },
  { k: "sc", w: .06, tol: .15, hi: "rapped", lo: "sung", more: "more rapped", less: "more sung", get: t => { const x = FX("sc")(t); return x == null ? null : Math.min(x, .6) / .6; } },
  { k: "bpm", w: .04, tol: .15, hi: "fast", lo: "slow", more: "faster", less: "slower", circ: true, get: t => octOf(FX("bpm")(t)) },
  { k: "m", w: .03, tol: .5, hi: "major key", lo: "minor key", more: "major key", less: "minor key", get: FX("m") },
  ...Object.keys(TH_LABEL).map(k => ({ k: "th:" + k, w: .05, tol: .25, hi: TH_LABEL[k], lo: null, more: "more " + TH_LABEL[k].replace(/^about /, "about "), less: "less " + TH_LABEL[k], theme: true, get: t => (t.th ? t.th[k] || 0 : null) })),
  { k: "graphic", w: .08, tol: .2, hi: "graphic", lo: "clean-worded", more: "more graphic", less: "less graphic", get: t => (t.trt ? t.trt.graphic / 3 : null) },
  ...TONES.map(k => ({ k: "tone:" + k, w: .05, tol: .4, hi: k, lo: null, more: k, less: "not " + k, tone: true, get: t => { const o = tonesOf(t); return o ? o[k] : null; } })),
  { k: "exp", w: .05, tol: .4, hi: "explicit", lo: "clean", more: "explicit", less: "clean", get: t => { const x = xp(t); return x ? (x === "explicit" ? 1 : 0) : null; } }
];
/* anchors: [{ t, w }] (starting songs weigh more than approvals) → the shared direction: one entry per trait the anchors can be measured on */
/* A trait's range from weighted values (register O07 §8.2): the gaps between neighbouring values count in full once the values below
   (above) them hold RANGE_Q of the weight, and in proportion before that. So a starting song with a negligible weight barely stretches
   the range (its effect goes to nothing with its weight, where [min, max] jumped to include it), and up to 1/RANGE_Q songs of equal
   weight keep [min, max] exactly. */
const RANGE_Q = .05;
function softRange(vals) {
  const v = vals.slice().sort((a, b) => a[0] - b[0]), W = v.reduce((u, x) => u + x[1], 0) || 1; let lo = v[0][0], hi = v[v.length - 1][0], c = 0;
  for (let i = 0; i < v.length - 1; i++) { c += v[i][1] / W; lo += (v[i + 1][0] - v[i][0]) * Math.max(0, Math.min(1, 1 - c / RANGE_Q)); }
  c = 0; for (let i = v.length - 1; i > 0; i--) { c += v[i][1] / W; hi -= (v[i][0] - v[i - 1][0]) * Math.max(0, Math.min(1, 1 - c / RANGE_Q)); }
  return lo <= hi ? [lo, hi] : [(lo + hi) / 2, (lo + hi) / 2];
}
function directionOf(anchors) {
  const tw = anchors.reduce((u, a) => u + a.w, 0) || 1, D = [];
  for (const tr of DIR_TRAITS) { const vals = []; for (const a of anchors) { const x = tr.get(a.t); if (x != null && !isNaN(x)) vals.push([x, a.w]); } if (!vals.length) continue;
    const kw = vals.reduce((u, v) => u + v[1], 0); let mu = vals.reduce((u, [x, w]) => u + x * w, 0) / kw, [lo, hi] = softRange(vals);
    if (tr.circ) { const [a] = arcOf(vals.map(v => v[0])), rel = vals.map(([x, w]) => [(((x - a) % 1) + 1) % 1, w]), [l2, h2] = softRange(rel); lo = a + l2; hi = a + h2; mu = (((rel.reduce((u, [x, w]) => u + x * w, 0) / kw + a) % 1) + 1) % 1; }
    const agree = vals.length === 1 ? .5 : Math.max(0, 1 - (hi - lo) / (2 * tr.tol + .15));
    const d = { tr, mu, lo, hi, cov: kw / tw, agree, n: vals.length }; d.dist = salient(d, mu) || (tr.k === "bpm" ? false : tr.k === "m" ? false : mu >= .66 || mu <= .33);
    /* what sets the starting songs apart (a theme they're about, a tone, an energy level at either end) weighs most; a theme they're all
       silent on still counts a little, so a worship song doesn't pass as a party song */
    d.imp = tr.w * (.25 + .75 * agree) * (kw / tw) * (salient(d, mu) ? 2.5 : 1); D.push(d); }
  /* what the starting songs are about weighs against how they sound as before: a sharp subject (sex, money, the street, drugs, faith,
     swearing, a graphic level) as much as the sound and a bit more (55/45), a common one (love, heartbreak, partying) about half as much */
  const snd = D.filter(d => !lyrRank(d)).reduce((u, d) => u + d.imp, 0);
  const sharp = D.filter(d => ((d.tr.theme && SHARP.includes(d.tr.k.slice(3))) || d.tr.k === "graphic") && salient(d, d.mu)), soft = D.filter(d => d.tr.theme && !SHARP.includes(d.tr.k.slice(3)) && salient(d, d.mu));
  for (const [set, share] of [[sharp, .55 / .45], [soft, .35 / .65]]) { const cur = set.reduce((u, d) => u + d.imp, 0); if (cur > 0 && snd > 0) { const k = Math.max(1, share * snd / cur); set.forEach(d => { d.imp *= k; }); } }
  return D;
}
/* a trait worth naming: themes and tones that are present, sound traits at either end, any graphic level, explicit */
/* tempo figures and keys aren't named (a slow ballad can read 140 BPM); "sung", "produced" and "danceable's" opposite are too common to say */
const salient = (d, x) => (d.tr.theme ? x >= .45 : d.tr.tone ? x >= .5 : d.tr.k === "graphic" ? x >= .3 : d.tr.k === "exp" ? x >= .5
  : d.tr.k === "bpm" || d.tr.k === "m" ? false : d.tr.k === "sc" || d.tr.k === "ac" || d.tr.k === "d" ? x >= .66 : x >= .66 || x <= .33);
const GRAPHIC_WORD = x => (x < .2 ? "clean-worded" : x < .5 ? "suggestive" : x < .8 ? "sexually explicit" : "graphic");
const traitName = (d, x) => (d.tr.k === "graphic" ? GRAPHIC_WORD(x) : d.tr.theme || d.tr.tone || d.tr.k === "exp" ? (x >= .5 ? d.tr.hi : d.tr.lo) : x >= .5 ? d.tr.hi : d.tr.lo);
/* the order traits are named in: what the song is about, then how graphic and its tone, then the explicit label, then sound */
const lyrRank = d => (d.tr.theme ? 3 : d.tr.k === "graphic" || d.tr.tone ? 2 : d.tr.k === "exp" ? 1 : 0);
/* what the anchors share and what varies, in words (for the playlist screen) */
function directionWords(D) {
  const shared = D.filter(d => d.cov >= .5 && (d.agree >= .6 || d.n === 1) && salient(d, d.mu)).sort((a, b) => (lyrRank(b) - lyrRank(a)) || b.imp - a.imp).map(d => traitName(d, d.mu)).filter(Boolean);
  if (shared.some(w => /sexually explicit|graphic/.test(w))) { const i = shared.indexOf("explicit"); if (i >= 0) shared.splice(i, 1); }
  const varies = D.filter(d => d.n >= 2 && d.cov >= .5 && d.agree < .3 && !d.tr.theme && !d.tr.tone).sort((a, b) => b.tr.w - a.tr.w).map(d => d.tr.k === "m" ? "key" : d.tr.k === "sc" ? "rapped or sung" : d.tr.k === "bpm" ? "tempo" : d.tr.k === "exp" ? "explicit or clean" : d.tr.k === "graphic" ? "how graphic" : d.tr.hi === "high energy" ? "energy" : d.tr.hi === "upbeat" ? "mood" : d.tr.hi);
  return { shared: [...new Set(shared)].slice(0, 6), varies: [...new Set(varies)].slice(0, 4) };
}
/* → { fit 0–1, cover (share of the direction the candidate could be measured on), cont: [...], diff: [...] } or null */
function dirFit(t, D) {
  let s = 0, w = 0, all = 0; const cont = [], diff = [];
  for (const d of D) { all += d.imp; const x = d.tr.get(t); if (x == null || isNaN(x)) continue;
    const tol = d.tr.tol * (d.n === 1 ? 1 : .7), dist = d.tr.circ ? circDist(x, d.lo, d.hi - d.lo) : x < d.lo ? d.lo - x : x > d.hi ? x - d.hi : 0, f = Math.exp(-.5 * (dist / tol) ** 2);
    s += d.imp * f; w += d.imp;
    if (d.cov >= .5 && (d.agree >= .6 || d.n === 1)) { const lyr = lyrRank(d);
      if (f >= .8 && salient(d, d.mu) && salient(d, x)) cont.push([d.imp + lyr, traitName(d, x)]); else if (f < .45 && d.tr.k !== "bpm" && d.tr.k !== "m") diff.push([d.imp * (1 - f) + lyr, x > d.hi ? d.tr.more : d.tr.less]); } }
  if (!w || w / all < .2) return null;
  const cw = cont.sort((a, b) => b[0] - a[0]).map(x => x[1]); if (cw.some(w => /sexually explicit|graphic/.test(w))) { const i = cw.indexOf("explicit"); if (i >= 0) cw.splice(i, 1); }
  return { fit: s / w, cover: w / all, cont: cw.slice(0, 3), diff: diff.sort((a, b) => b[0] - a[0]).map(x => x[1]).slice(0, 2) };
}
/* two songs' listener tags: each tag of one finds its closest in the other (tagSim knows "jazz rap" is hip hop), weighted both ways */
function tagVecSim(A, B) { const one = (X, Y) => { let s = 0, w = 0; for (const [t, x] of X.slice(0, 8)) { s += x * Math.max(0, ...Y.slice(0, 8).map(([u, y]) => tagSim(t, u) * Math.min(1, y / Math.max(x, .01)))); w += x; } return w ? s / w : null; };
  const a = one(A, B), b = one(B, A); return a == null || b == null ? null : (a + b) / 2; }
function songSim(t, P) {
  const D = P.dir; if (!D || !D.length) { delete t._dir; return null; } const r = dirFit(t, D); t._dir = r; if (!r) return null; let x = r.fit;
  /* listener tags that disagree with every starting song's: further apart (only a push down; shared broad tags lifted the wrong songs) */
  const A = P.anchors || [];
  if (t.tg && t.tg.length) { let best = null; for (const a of A) if (a.tg && a.tg.length) { const v = tagVecSim(t.tg, a.tg); if (v != null && (best == null || v > best)) best = v; }
    if (best != null && best < .45) x -= .4 * (.45 - best); }
  return x;
}
/* whether a song belongs to the years asked for: "in", "out", or "check" (ask MusicBrainz for its first release; only when canAsk).
   start: when its lead artist's career began (a person's birth year + 20, a group's founding year), or null.
   The first release, when found, decides on its own: a teenage debut and a late-career song are judged by their own year. Otherwise a
   career that began after the era leaves out songs dated outside it; a song dated after the era by an artist active in it, and a
   veteran's song dated inside it, are often reissues: checked when possible, and a veteran's left out when it can't be */
function eraVerdict(t, start, era, canAsk) {
  if (t.firstY) return t.firstY < era[0] || t.firstY > era[1] ? "out" : "in";
  const inEra = t.y && t.y >= era[0] && t.y <= era[1];
  if (start && start > era[1] && !inEra) return "out";
  const reissue = start && start <= era[1] && t.y && t.y > era[1], veteran = start && start < era[0] - 30;
  if (start && (start < era[0] - 10 || reissue)) return canAsk ? "check" : veteran ? "out" : "in";
  return "in";
}
/* how much closeness to the starting songs counts: most with a handful of them (a new playlist), less once a long history sets the taste */
/* how much the evidence that people play or list a song with yours counts in its rank (tuned on the benchmark's development half) */
const CO_W = 1.2;
const ssWeight = (P, broadTaste) => { const nA = (P.anchors || []).length; return !nA ? 0 : nA <= 4 ? 2.2 : nA <= 12 ? 1.6 : broadTaste ? 1.15 : 1; };
/* what the shared direction and the request say about one candidate, the same in a recommendation run and in a random fill:
   closeness to the starting songs (songs far from all of them don't get in; a song nothing can be measured on is taken as a little
   below average, so it can't slip past the ones that were checked), the years asked for, how well known the songs should be, and the
   request's hard limits (no symphonies for "songs" with no style named, "hits everyone knows", the language a request is in) */
function requestFit(t, P, SSW) {
  const ss = songSim(t, P), cover = t._dir ? t._dir.cover : 0;
  // A partial observation can only earn the share it explains. Keep the
  // existing disagreement penalty and the independent hard limits.
  const confidence = ss > SS_MID ? cover : Math.min(1, cover / .5);
  const ssB = ss == null ? (SSW >= 1.5 ? -.1 * SSW : 0) : SSW * (ss - SS_MID) * confidence, far = ss != null && SSW >= 1.5 && ss < SS_FAR && cover >= .35;
  const yd = P.yr && t.y ? (t.y < P.yr.lo ? P.yr.lo - t.y : t.y > P.yr.hi ? t.y - P.yr.hi : 0) : 0;
  /* crowd-pleasers: songs most people know, clean when possible; little-known songs are a poor fit for a wedding */
  const crowdB = P.R.crowd ? .8 * Math.min(1, (t.rank || 0) / 700000) - ((t.rank || 0) < 250000 ? .35 : 0) - (t.exp === "explicit" ? .25 : 0) : 0;
  /* unless hits are unwanted, a scene's well-known songs are the safer picks */
  const hot = P.R.avoidHits ? .6 * Math.max(0, Math.min(1, ((t.rank || 0) - (P.R.gems ? 250000 : 450000)) / 400000)) : P.R.preferHits ? 0
    : P.niche ? .7 * Math.max(0, Math.min(1, ((t.rank || 0) - P.niche) / 300000)) : -.25 * Math.min(1, (t.rank || 0) / 700000);
  const okReq = !far && !(P.R.avoidHits && (popOf(t) || 0) >= 85) && !homeOut(t, P) && !(P.R.crowd && t.rank && t.rank < (P.home ? 450000 : 250000)) && !(P.home && CLASSICAL.test(t.t));
  return { ss, cover, ssB, far, yearP: .12 * Math.min(4, yd), crowdB, hot, okReq };
}
/* below this sound fit a song whose sound is known doesn't get in (a little lower for a reference artist, and when the sound was estimated) */
/* the moods (of those asked) that the playlist's own songs don't have: with 10+ measured songs, fewer than a quarter in the mood's range */
function moodsAside(moods, fl, moodOf) {
  if ((fl || []).length < 10) return [];
  const inMood = (x, m) => Object.entries(m).every(([k, r]) => { const v = k === "bpm" ? bpmOf(x.bpm) : x[k]; return v == null || fitRange(v, r, k === "bpm" ? 10 : .12) >= .5; });
  return (moods || []).filter(m => { const t = moodOf(m); return !!t && fl.filter(x => inMood(x, t)).length < .25 * fl.length; });
}
const fitFloor = (P, asked, est, ref) => (ref && !P.moodT.length ? .3 : asked ? (P.home && P.moodT.length ? .55 : .42) : .35) - (est ? .05 : 0);
function fitOf(t, P) {
  const f = t.f; if (!f || f.none) return { fit: .5, known: false };
  const parts = [];
  if (P.tgt.e) parts.push(fitRange(f.e, P.tgt.e));
  if (P.tgt.slowJam) for (const [k, r] of Object.entries(P.tgt.slowJam)) parts.push(fitRange(f[k], r, .08));
  if (P.tgt.bpm) parts.push(tempoFit(f.bpm, P.tgt.bpm, !!P.tgt.bpmWord, f.e));
  const soft = xs => .4 * avg(xs) + .6 * Math.min(...xs);
  /* each mood's own dimensions must agree; several moods average ("party, feel-good" shouldn't demand both at full strength) */
  /* a dimension the request sets on its own ("sad songs with high energy") is decided by that target, not by the mood's usual range */
  const own = new Set([P.tgt.e ? "e" : null, P.tgt.bpm ? "bpm" : null, ...Object.keys(P.tgt.slowJam || {})]);
  const mf = P.moodT.map(m => { const xs = Object.entries(m).filter(([k]) => !own.has(k)).map(([k, r]) => fitRange(k === "bpm" ? bpmOf(f.bpm) : f[k], r, k === "bpm" ? 10 : .12)).filter(x => x != null); return xs.length ? soft(xs) : null; }).filter(x => x != null);
  if (mf.length) parts.push(.5 * avg(mf) + .5 * Math.max(...mf));
  const pf = Object.entries(P.prof).map(([k, [m, sd]]) => f[k] == null ? null : Math.exp(-(((f[k] - m) / (sd * 1.25)) ** 2) / 2)).filter(x => x != null);
  const pp = parts.filter(x => x != null); const a = pp.length ? soft(pp) : null, b = pf.length ? soft(pf) : null;
  const fit = a != null && b != null ? soft([a, b]) : a != null ? a : b != null ? b : .5;
  /* estimated from the preview (Listen): less certain, so pulled toward neutral */
  return f.est ? { fit: .5 + .7 * (fit - .5), known: a != null || b != null, asked: a != null, est: true } : { fit, known: a != null || b != null, asked: a != null };
}
/* ---------- what rejections say, as soft evidence (QUAL-007/008): proportional, weighed against approvals, never a boundary ---------- */
/* a candidate's penalties: "pen" decides whether it can be picked, "rp" (rejections) only lowers its rank */
const penalties = (t, P) => { const pen = penalty(t, P); return { pen, rp: rejPenalty(t, P), ok: pen < 1.2 }; };
const clamp01 = x => Math.max(0, Math.min(1, x));
/* energy, tempo and momentum: a song as far toward what was rejected (as mellow as a song rejected as too mellow, as slow as one too slow…)
   ranks lower, the more the further it goes and the more such rejections there are, and the less the more songs that far toward it were
   approved here. dir 1: lower is the rejected side; m: the margin. One rejection: at most a third of a full step at its own value */
function lean(xs, y, dir, m, apv) {
  if (!xs || !xs.length || y == null) return 0; let s = 0; for (const x of xs) s += clamp01((dir * (x - y) + m) / (3 * m)); if (!s) return 0;
  const a = apv.filter(z => z != null && dir * (y - z) >= -m).length; return Math.min(3, s) * s / (s + a);
}
/* how much of a hit a song is, and how little known, 0–1 (Deezer's rank; the popularity score when known) */
const popOf = t => (t.f && t.f.pop != null ? t.f.pop : t.pop != null ? t.pop : null); /* popularity is known with or without sound */
const hitness = t => Math.max(clamp01(((t.rank || 0) - 500000) / 400000), popOf(t) != null ? clamp01((popOf(t) - 65) / 20) : 0);
const obscurity = t => clamp01((200000 - (t.rank || 0)) / 140000) * (popOf(t) != null ? clamp01((45 - popOf(t)) / 10) : 1);
/* the kind of version a recording is (live, remix, sped up…; else clean or explicit) */
const kindsOf = t => { const v = Core.versionTags(t.t); return v.length ? v : Core.explicitClass(t) ? [Core.explicitClass(t)] : []; };
/* the part of a song each reason with no direction is about, compared song to song ("tg": listener tags) */
const DIMS = { rhythm: ["bpm", "d"], mood: ["v", "e"], genre: ["tg"], atmosphere: ["ac", "v", "tg"], vocals: ["sc", "ins"], production: ["ac", "e"], identity: ["e", "d", "v", "ac", "sc", "bpm", "tg"] };
/* energy, tempo and momentum have a direction (see lean) */
const LEAN = new Set(["energy", "tempo", "momentum"]);
const DSD = { e: .08, d: .08, v: .1, ac: .12, sc: .08, ins: .15 };
/* how much two songs' listener tags overlap (the same tags, by weight), 0–1: quick, and enough to tell a very close song */
const TGM = new WeakMap();
const tagMap = A => { let m = TGM.get(A); if (!m) { m = new Map(); for (const [t, w] of A.slice(0, 8)) { const k = skey(t); m.set(k, Math.max(m.get(k) || 0, w)); } TGM.set(A, m); } return m; };
function tagOverlap(A, B) { const a = tagMap(A), b = tagMap(B); let s = 0, wa = 0, wb = 0; for (const [k, x] of a) { wa += x; s += Math.min(x, b.get(k) || 0); } for (const y of b.values()) wb += y; return Math.max(wa, wb) ? s / Math.max(wa, wb) : null; }
/* how alike two songs are on those parts, 0–1 (null: nothing to compare) */
function dimSim(a, b, ks) {
  const f = a.f && !a.f.none ? a.f : null, g = b.f && !b.f.none ? b.f : null, xs = [];
  for (const k of ks) {
    if (k === "tg") { if (a.tg && a.tg.length && b.tg && b.tg.length) { const v = tagOverlap(a.tg, b.tg); if (v != null) xs.push(v); } continue; }
    if (!f || !g) continue;
    if (k === "bpm") { const x = bpmOf(f.bpm), y = bpmOf(g.bpm); if (x && y) xs.push(kern(Math.min(Math.abs(x - y), Math.abs(x - 2 * y), Math.abs(2 * x - y)) / Math.max(x, y), .03)); continue; }
    if (f[k] != null && g[k] != null) xs.push(kern(k === "sc" ? Math.min(f[k], .6) - Math.min(g[k], .6) : f[k] - g[k], DSD[k]));
  }
  if (!xs.length) return null; const m = avg(xs); return f && g && (f.est || g.est) ? .5 + .7 * (m - .5) : m;
}
/* the styles the playlist backs: what the direction names (keywords, descriptions, and a picked genre by its main style:
   "Rap/Hip Hop" backs hip hop, "Latin Music" backs latin, not every style under it) and each starting or approved song's
   main style. A song carries one when its listener tags or its artist's main tags say so */
const dirStyles = P => P._dirSt || (P._dirSt = [...new Set(wantStyles(P.R.form || {}).concat(((P.R.form || {}).genres || []).map(g => g && g.name).filter(Boolean))
  .concat(((P.R.form || {}).genres || []).map(g => g && (DZ_TAGS[g.name] || [])[0]).filter(Boolean))
  .concat((P.anchors || []).map(a => (a.tg || []).slice().sort((x, y) => y[1] - x[1])[0]).filter(x => x && x[1] >= .5).map(x => x[0])))]);
/* whether a rejected song's own style (its top listener tag) is one the playlist backs: then its genre, atmosphere or identity
   rejection says nothing about that style, only about the rest of what it is (FB-025 is about the rejected song's style; deciding it
   on the candidate let a broad tag such as "latin" cancel every rejection under it) */
function topBacked(m, P) {
  if (m._bk != null) return m._bk; const top = (m.tg || []).slice().sort((x, y) => y[1] - x[1])[0], want = dirStyles(P);
  return (m._bk = !!(top && top[1] >= .3 && want.some(w => tagSim(w, top[0]) >= .85)));
}
/* a song rejected for its rhythm, mood, genre, atmosphere, vocals, production or for not fitting at all: candidates very close to it on that
   part, and not as close to a song approved here, rank a little lower. A rejected song in a style the playlist backs isn't held
   against that style (FB-025). Nothing about its artist, genre or scene as a whole */
const MIS = .8;
function misfit(t, P) {
  let p = 0; const M = P.pat.misfit || {};
  for (const k in M) { const all = DIMS[k], noTg = all.filter(x => x !== "tg"); let s = 0; const good = {};
    for (const m of M[k]) { const ks = all.includes("tg") && topBacked(m, P) ? noTg : all; if (!ks.length) continue;
      const near = dimSim(t, m, ks); if (near == null || near <= MIS) continue; const key = ks.join();
      if (good[key] == null) good[key] = Math.max(0, ...(P.anchors || []).map(a => dimSim(t, a, ks) || 0)); s += clamp01((near - Math.max(MIS, good[key])) / (1 - MIS)); }
    p += .3 * Math.min(1.5, s); }
  return p;
}
/* language-free requests: a song clearly in another language (its lyrics, or its artist's country and its title agreeing) is left out */
const CLASSICAL = /\b(Op\. ?\d|K\. ?\d{2,3}|BWV|WoO|Hob\.|Sonata|Concerto|Symphony|Symphonie|Quintet|Quartet|Nocturne|Pr[eé]lude|[EÉ]tude|Hungarian Dance|Adagio|Allegr(o|etto)|Andante)\b/i;
function homeOut(t, P) {
  if (!P.home || (t.lang && t.lang.src === "instrumental")) return false; const L = t.lang;
  if (L && L.src === "lyrics" && L.main) return !P.home.includes(L.main);
  /* the artist's country decides unless the title says the song is in the request's language */
  const al = areaLang(t), tg = (L && L.main) || Cat.guessLang(t.t);
  /* country unknown: a title or artist name written in another language's letters ("Sığamıyorum", "Işın Karaca") says enough */
  if (!al && !(tg && P.home.includes(tg))) { const lg = tg || Cat.guessLang(Core.firstArtist(t.a), true); if (lg && !P.home.includes(lg)) return true; }
  return !!(al && !P.home.includes(al) && !(tg && P.home.includes(tg)));
}
/* what this playlist's rejections say about a song: it lowers the song's rank and never decides whether it can be picked (FB-024) */
function rejPenalty(t, P) {
  let p = 0; const f = t.f && !t.f.none ? t.f : null, ap = P.ap;
  if (f) { const apv = k => ap.f.map(g => (k === "bpm" ? bpmOf(g.bpm) : g[k])), b = bpmOf(f.bpm);
    p += .35 * (lean(P.pat.mellow, f.e, 1, .05, apv("e")) + lean(P.pat.hot, f.e, -1, .05, apv("e")));
    p += .3 * (lean(P.pat.slow, b, 1, 5, apv("bpm")) + lean(P.pat.fast, b, -1, 5, apv("bpm"))) + .3 * lean(P.pat.momentum, f.d, 1, .05, apv("d"));
  }
  p += misfit(t, P);
  /* overplayed: lean toward less saturated picks; excessively niche: the other way */
  const R1 = P.pat.overplayed || 0, R2 = P.pat.niche || 0;
  if (R1) p += .4 * Math.min(2, R1) * R1 / (R1 + ap.hit) * hitness(t);
  if (R2) p += .2 * Math.min(2, R2) * R2 / (R2 + ap.obs) * obscurity(t);
  /* the same kind of version rejected as the wrong one twice or more (live, remix…): that kind ranks a little lower */
  for (const k of kindsOf(t)) { const n = (P.pat.kinds && P.pat.kinds.get(k)) || 0; if (n >= 2) p += .35 * n / (n + (ap.kinds.get(k) || 0)); }
  return p;
}
/* the rest: language and what the request asks for. At 1.2 or more a song is left out */
function penalty(t, P) {
  let p = 0; const pop = popOf(t);
  const lv = langVerdict(t, P.R); if (lv === "doubt" || lv === "check") p += .8; else if (lv === "unknown") p += .25;
  /* a soft preference, so it uses what's already known (lyrics language, the artist's country, the title) instead of fetching lyrics */
  if (P.home && !(t.lang && t.lang.src === "instrumental")) { const l = (t.lang && t.lang.main) || areaLang(t) || Cat.guessLang(t.t); if (l && !P.home.includes(l)) p += t.lang && t.lang.src === "lyrics" ? .7 : .4; }
  if (P.R.preferHits) p -= .4 * Math.min(1, (t.rank || 0) / 800000) + (pop != null && pop >= 70 ? .2 : 0);
  return p;
}

/* ---------- style: the genres a playlist asks for, in MusicBrainz genre names, matched against each artist's
   community tags (ListenBrainz / MusicBrainz). This is what keeps Classic from drifting off-genre. ---------- */
const GL = G.GENRES || (typeof require !== "undefined" ? (() => { try { return require("../data/genres.js"); } catch { return []; } })() : []);
const tk = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9 ]+/g, "").replace(/\s+/g, " ").trim();
/* one key per style: spellings of the same name share it ("reguetón" is reggaetón, not a related style), and a label written only in
   another script keeps its own letters instead of becoming nothing (it used to score 0 even against itself) */
const SPELL = { regueton: "reggaeton", reguetton: "reggaeton", reggaton: "reggaeton", regeton: "reggaeton", regaeton: "reggaeton", reggeaton: "reggaeton", regeaton: "reggaeton", regaton: "reggaeton", reggaetton: "reggaeton" };
const skey = s => { const k = tk(s).replace(/ /g, ""); if (k) return SPELL[k] || k; return String(s || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ""); };
const stoks = s => tk(s).replace(/hip hop/g, "hiphop").split(" ").filter(Boolean);
const GMAP = new Map(GL.map(g => [skey(g), g]));
/* the spelling a style's words are compared in: one per style, so "hyper techno" and "hypertechno" (one style, one cache entry) get
   the same answer whichever is asked first (compendium GEN-05); where the list spells a style two ways, the one with more words */
const LEXS = new Map(); for (const g of GL) { const k = skey(g), o = LEXS.get(k); if (!o || stoks(g).length > stoks(o).length) LEXS.set(k, g); }
const FAMILIES = [
  ["lo-fi hip hop", "lofi", "lo-fi beats", "chillhop", "jazz hop", "jazzhop", "chill beats", "study beats", "instrumental hip hop", "lofi hip hop", "beats", "chillwave"],
  ["reggaeton", "trap latino", "latin trap", "urbano latino", "latin urban", "perreo", "dembow", "neoperreo", "latin hip hop", "reguetón", "reggaetón", "música urbana"],
  ["corrido", "corrido tumbado", "corridos tumbados", "corrido bélico", "corridos bélicos", "sierreño", "regional mexicano", "regional mexican", "música mexicana", "norteño", "banda", "norteño-sax", "mexican"],
  ["ranchera", "ranchero", "mariachi", "bolero ranchero", "huapango"],
  ["afrobeats", "afropop", "afro-pop", "afrobeat", "naija", "afro fusion", "afro-fusion", "afroswing", "alté", "amapiano", "afro house", "gqom", "nigerian", "south african", "bongo flava", "afro r&b", "afro-soul", "afro-pop"],
  ["k-pop", "korean", "k-r&b", "korean pop", "k-hip hop", "korean hip hop", "boy group", "girl group", "korean idol", "k-rap"],
  ["uk drill", "drill", "grime", "uk hip hop", "british hip hop", "uk rap", "road rap", "brooklyn drill"],
  ["synth-pop", "synthpop", "new wave", "new romantic", "electropop", "post-punk", "darkwave", "coldwave", "italo disco", "sophisti-pop", "minimal wave", "electronic", "dance-pop"],
  ["techno", "dark techno", "industrial techno", "hard techno", "minimal techno", "acid techno", "peak time techno", "detroit techno", "hypnotic techno", "acid", "dub techno", "schranz", "raw techno", "warehouse techno"],
  ["electro", "electroclash", "french house", "electro house", "nu disco", "fidget house", "bloghouse"],
  ["salsa", "salsa romántica", "salsa dura", "timba", "son cubano", "bachata", "merengue", "tropical", "cumbia", "boogaloo", "latin", "música tropical"],
  ["r&b", "contemporary r&b", "rnb", "neo soul", "new jack swing", "quiet storm", "soul", "alternative r&b", "rhythm and blues", "urban contemporary", "hip hop soul"],
  ["indie folk", "folk", "singer-songwriter", "chamber folk", "contemporary folk", "folk pop", "americana", "sadcore", "slowcore", "indie", "chamber pop", "freak folk", "indie rock", "folk rock", "emo"],
  ["classic rock", "hard rock", "blues rock", "rock", "album rock", "arena rock", "southern rock", "progressive rock", "glam rock", "heartland rock", "psychedelic rock", "boogie rock", "rock and roll", "folk rock"],
  ["hip hop", "rap", "trap", "pop rap", "gangsta rap", "east coast hip hop", "west coast hip hop", "southern hip hop", "conscious hip hop", "drill"],
  ["house", "deep house", "tech house", "afro house", "progressive house", "electro house", "dance", "edm", "uk garage"],
  ["dancehall", "reggae", "soca", "ragga"], ["shoegaze", "dream pop", "noise pop", "ethereal wave"], ["phonk", "drift phonk", "brazilian phonk", "memphis rap"], ["funk brasileiro", "funk carioca", "baile funk", "brazilian funk", "funk paulista", "funk mandelão", "funk ostentação"],
  ["ambient", "downtempo", "chillout", "new age", "neoclassical", "modern classical", "piano"]
].map(f => new Set(f.map(skey)));
const GENERIC = new Set(["pop", "rock", "hiphop", "rap", "electronic", "dance", "indie", "folk", "soul", "latin", "jazz", "house", "music", "alternative"]);
const JUNK_TAG = /^(seen live|male vocalists?|female vocalists?|vocalists?|producers?|composers?|rappers?|singers?|songwriters?|dj|favou?rites?|my music|spotify|awesome|love|beautiful|\d{2,4}s|\d{4}|vampire|meme)$/;
const DZ_TAGS = { "Rap/Hip Hop": ["hip hop", "rap", "trap"], Pop: ["pop"], "R&B": ["r&b", "contemporary r&b", "soul"], Dance: ["dance", "house", "edm"], Electro: ["electronic", "techno", "house"],
  "Latin Music": ["latin", "reggaeton", "latin pop"], Alternative: ["alternative rock", "indie"], Rock: ["rock"], Folk: ["folk"], "African Music": ["afrobeats", "afropop", "amapiano"],
  "Asian Music": ["k-pop", "j-pop", "c-pop"], "Traditional Mexicano": ["regional mexicano", "corrido", "norteño", "banda"], Reggae: ["reggae", "dancehall"], Jazz: ["jazz"], Classical: ["classical"],
  "Soul & Funk": ["soul", "funk"], Metal: ["metal"], Country: ["country"], Blues: ["blues"], "Brazilian Music": ["mpb", "funk carioca", "sertanejo", "bossa nova"], "Films/Games": ["soundtrack"] };
/* MusicBrainz's genre family tree (data/genretree.js, built by dev/tools/genretree.py): which genres are subgenres of which,
   and which began as a fusion of others. It knows "jazz rap" is hip hop and "cubatón" is reggaeton, which the words alone don't say */
const GT = G.GENRE_TREE || (typeof require !== "undefined" ? (() => { try { return require("../data/genretree.js"); } catch { return null; } })() : null);
let GTM = null;
const gtMaps = () => { if (GTM || !GT) return GTM; const up = new Map(), fus = new Map(), alias = new Map(), add = (m, k, v) => { if (!k || !v || k === v) return; if (!m.has(k)) m.set(k, new Set()); m.get(k).add(v); };
  for (const [a, g] of Object.entries(GT.a || {})) if (skey(a) && skey(g) && skey(a) !== skey(g)) alias.set(skey(a), skey(g));
  const canon = k => alias.get(k) || k;
  for (const [c, ps] of Object.entries(GT.p || {})) for (const x of ps) add(up, canon(skey(c)), canon(skey(x)));
  for (const [c, ps] of Object.entries(GT.f || {})) for (const x of ps) add(fus, canon(skey(c)), canon(skey(x)));
  const kids = new Map(); for (const ps of up.values()) for (const x of ps) kids.set(x, (kids.get(x) || 0) + 1);
  return (GTM = { up, fus, canon, kids }); };
/* how many steps up the tree from genre k to genre to (0 when it isn't above it), at most 3 */
const stepsUp = (M, k, to) => { let lvl = new Set([k]); const seen = new Set(lvl); for (let d = 1; d <= 3; d++) { const nx = new Set(); for (const x of lvl) for (const y of M.up.get(x) || []) { if (y === to) return d; if (!seen.has(y)) { seen.add(y); nx.add(y); } } if (!nx.size) break; lvl = nx; } return 0; };
function treeSim(pk, ak) {
  const M = gtMaps(); if (!M) return 0; pk = M.canon(pk); ak = M.canon(ak); if (pk === ak) return .95;
  let d = stepsUp(M, ak, pk); if (d) return [.8, .7, .6][d - 1];                     /* the artist plays a kind of what was asked */
  if ((M.fus.get(ak) || new Set()).has(pk)) return .6;                                 /* began as a mix of what was asked and something else */
  d = stepsUp(M, pk, ak); if (d) return GENERIC.has(ak) ? 0 : [.5, .35, .25][d - 1];   /* broader than what was asked ("pop" alone doesn't make an artist k-pop) */
  for (const x of M.up.get(pk) || []) if (!GENERIC.has(x) && M.kids.get(x) <= 20 && (M.up.get(ak) || new Set()).has(x)) return .45; /* two kinds of the same narrow style ("uk drill", "brooklyn drill") */
  return 0;
}
const SIMC = new Map();
function tagSim(p, a) {
  const pk = skey(p), ak = skey(a); if (!pk || !ak) return 0; if (pk === ak) return 1;
  const ck = pk + "|" + ak; if (SIMC.has(ck)) return SIMC.get(ck);
  const pt = stoks(LEXS.get(pk) || p), at = stoks(LEXS.get(ak) || a); let s = 0;
  if (pt.length && pt.every(x => at.includes(x))) s = at[at.length - 1] === pt[pt.length - 1] ? .9 : .4; /* a narrower kind of what was asked ("drill" → "uk drill"), but "jazz rap" is rap, not jazz */
  else if (at.length && at.every(x => pt.includes(x))) s = at.length === 1 && GENERIC.has(at[0]) ? .3 : .5; /* broader */
  if (FAMILIES.some(f => f.has(pk) && f.has(ak))) s = Math.max(s, .65);
  s = Math.max(s, treeSim(pk, ak));
  SIMC.set(ck, s); return s;
}
/* ---------- the scene map (scenes.js): who defines each scene, by Deezer artist ID ---------- */
const SC = G.Scenes || (typeof require !== "undefined" ? (() => { try { return require("../data/scenes.js"); } catch { return null; } })() : null);
const SIDS = G.SCENE_IDS || (typeof require !== "undefined" ? (() => { try { return require("../data/scenes.ids.js"); } catch { return {}; } })() : {});
/* the map's third tier: artists Deezer relates to several of a scene's core artists (built by tools/kbwide.js) */
const SWIDE = G.SCENE_WIDE || (typeof require !== "undefined" ? (() => { try { return require("../data/scenes.wide.js"); } catch { return {}; } })() : {});
const KBID = new Map(); const NAMES = new Map();
/* artist name → Deezer artist: the genre map already knows thousands of them, so only other names need a Deezer search */
let SIDX = null; const NAMEC = new Map();
const sidx = () => { if (!SIDX) { SIDX = new Map(); for (const [n, v] of Object.entries(SIDS || {})) SIDX.set(SC ? SC.norm(n) : Core.norm(n), [v[0], v[1], n]); } return SIDX; };
const sidOf = k => sidx().get(k) || null;
async function idByName(name, minFans = 0) {
  sidx();
  const k = (SC ? SC.norm(name) : Core.norm(name)) + "|" + minFans; if (NAMEC.has(k)) return NAMEC.get(k);
  const hit = SIDX.get(SC ? SC.norm(name) : Core.norm(name)); if (hit && hit[1] >= minFans) { const a = { id: hit[0], name: hit[2], fans: hit[1] }; NAMEC.set(k, a); return a; }
  /* Deezer unreachable: Apple Music's artist of that exact name (its songs come from Apple too; not remembered, so Deezer's ID is used
     again once Deezer answers) */
  if (Cat.deezerDown && Cat.deezerDown()) { const it = Cat.ITunes ? await Cat.ITunes.artistId(name).catch(() => null) : null; return it ? { id: "it:" + it, name, fans: null } : null; }
  const a = await Deezer.artistByName(name, minFans); NAMEC.set(k, a || null); return a;
}
/* songs from Apple Music stand for themselves: their artist is Apple's artist ID ("it:…"), so style look-ups, caps and the scene map
   (by name) work for them as for Deezer's */
const itSong = t => { if (t && t.itA && !(t.aid || []).length) t.aid = ["it:" + t.itA]; if (t && t.aid && t.aid[0]) noteName(t.aid[0], Core.firstArtist(t.a)); return t; };
/* an artist's best-known songs: Deezer's, or, while Deezer is unreachable, Apple Music's by the artist's name */
const topOf = (c, n) => (Cat.deezerDown && Cat.deezerDown() || String(c.id).startsWith("it:") ? (Cat.ITunes ? Cat.ITunes.topSongs(c.name, n).then(l => l.map(itSong)) : Promise.resolve([])) : Deezer.top(c.id, n));
/* A fuzzy search result is only a candidate. Verify the requested recording
   before attributing a listener vote to it, including after a store fallback. */
function sourceMatch(g, t) {
  if (!t?.t || !t.a || !g.t || !g.a) return false;
  const title = x => Core.baseTitle(x) || Core.norm(x);
  return !!title(g.t) && title(g.t) === title(t.t) && !!primary(g) && primary(g) === primary(t) &&
    Core.versionTags(g.t).join() === Core.versionTags(t.t).join();
}
async function findSong(g, budget, stop) {
  let error;
  const appleOnly = budget.offDZ || Cat.deezerDown?.();
  if (!appleOnly) {
    try {
      const t = await Deezer.find(g.t, g.a);
      if (sourceMatch(g, t)) return t;
    } catch (e) { error = e; }
  }
  if (Cat.ITunes && !stop() && (appleOnly || budget.left > 0)) {
    if (!appleOnly) budget.left--;
    const t = await Cat.ITunes.find(g.t, g.a);
    if (sourceMatch(g, t)) return itSong(t);
  }
  if (error) throw error;
  return null;
}
if (SC) for (const [n, [id]] of Object.entries(SIDS)) { const m = SC.of(n); if (m.length) { KBID.set(id, m); NAMES.set(id, n); } }
if (SC) for (const [key, list] of Object.entries(SWIDE || {})) { const sc = SC.SCENES[key]; if (!sc) continue; sc.wide = list;
  for (const [id, , n] of list) { const m = (KBID.get(id) || []).slice(); if (!m.some(x => x.key === key)) m.push({ key, tier: "wide" }); KBID.set(id, m); if (!NAMES.has(id)) NAMES.set(id, n); } }
/* every scene tag is a style a request can name, even where the bundled genre list doesn't have it ("plena", "deutschrap") */
/* (the bundled genre name wins when it's the same style in the singular: "corrido tumbado" for "corridos tumbados") */
if (SC) for (const sc of Object.values(SC.SCENES)) for (const t of sc.tags) { const k = skey(t), sing = tk(t).split(" ").map(w => (w.length > 4 && /s$/.test(w) && !/ss$/.test(w) ? w.slice(0, -1) : w)).join("");
  if (!GMAP.has(k) && !GMAP.has(sing) && !GMAP.has(k.replace(/s$/, "")) && !GMAP.has(k.replace(/es$/, ""))) GMAP.set(k, t); }
const kbOf = id => KBID.get(id) || (SC && NAMES.has(id) ? SC.of(NAMES.get(id)) : []);
const TIER_W = { core: 1, next: .9, wide: .7, auto: .85 };
/* hand-written memberships (core, next): the ones that say where an artist belongs */
const handM = m => m.tier !== "wide" && m.tier !== "auto";
const noteName = (id, name) => { if (id && name && !NAMES.has(id)) NAMES.set(id, name); };
/* a scene member counts as carrying the scene's genre tags, even where community tags are missing */
const kbVec = id => { const m = kbOf(id); if (!m.length || !SC) return null; const out = new Map(); for (const { key, tier } of m) for (const t of SC.SCENES[key].tags) out.set(t, Math.max(out.get(t) || 0, TIER_W[tier] || .9)); return [...out]; };
const vecOf = tags => { const e = Object.entries(tags || {}).filter(([t]) => !JUNK_TAG.test(t)); if (!e.length) return null; const mx = Math.max(...e.map(x => x[1]));
  return e.map(([t, c]) => [t, Math.sqrt(c / mx)]).sort((a, b) => b[1] - a[1]).slice(0, 12); };
const bestIn = (p, V) => { let b = 0; for (const [a, w] of V) { const s = tagSim(p, a) * w; if (s > b) b = s; } return b; };
/* ---------- membership: is a tag the style asked for, or a kind of it? (compendium GEN-01/02/03/06/07, Dec 2026) ----------
   tagSim puts every relation on one scale (the style itself, a kind of it, a neighbour in its scene, its parent, a place), which is
   right for finding and ranking music. A style a request names, or rules out, is a different question: it is answered only by the
   style itself (its name, a spelling, the same words in another order or language) or a kind of it. When the genre tree knows both,
   the tree decides ("lovers rock" is reggae, not rock; "jazz rap" is hip hop, not jazz); otherwise the words do (a kind ends with the
   style's name: "uk drill" is drill). A genre that began as a fusion of the style and another counts ("blues rock" for blues).
   A place, a language or an instrument is never a style ("latin" isn't salsa, "korean" isn't k-pop, "piano" isn't ambient); a
   parent never proves a kind of it ("r&b" isn't soul, "hip hop" isn't trap); a neighbour never proves its neighbour. */
const LANGW = { latino: "latin", latina: "latin", latinos: "latin", latinas: "latin", espanol: "spanish", espanola: "spanish", brasileiro: "brazilian", brasileira: "brazilian",
  frances: "french", francais: "french", francaise: "french", mexicano: "mexican", mexicana: "mexican", coreano: "korean", argentino: "argentine", argentina: "argentine", italiano: "italian",
  aleman: "german", japones: "japanese", africano: "african", urbano: "urban", urbana: "urban", tropicales: "tropical", romantica: "romantic", romantico: "romantic" };
const ltoks = s => stoks(s).map(w => LANGW[w] || w);
const DESC_TAG = /^(latin|latino|latina|korean|japanese|chinese|african|south african|nigerian|ghanaian|brazilian|mexican|colombian|puerto rican|dominican|cuban|spanish|french|german|italian|english|american|british|uk|us|usa|piano|guitar|instrumental|vocal|vocals|female vocalists?|male vocalists?|acoustic|world|tropical|urbano|urban)$/;
/* a word the tree has no node for, used for several kinds: its kinds stand for it */
const UMBRELLA = { indie: ["indie rock", "indie pop", "indie folk"] };
const knownG = (M, k) => M.up.has(k) || M.kids.has(k) || M.fus.has(k) || [...M.fus.values()].some(x => x.has(k));
const MEMC = new Map();
function memberOf(p, a) {
  const pk0 = skey(p), ak0 = skey(a); if (!pk0 || !ak0) return 0; if (pk0 === ak0) return 1;
  const ck = pk0 + ">" + ak0; if (MEMC.has(ck)) return MEMC.get(ck);
  const M = gtMaps(), pk = M ? M.canon(pk0) : pk0, ak = M ? M.canon(ak0) : ak0; let s = 0;
  if (pk === ak) s = 1;
  else if (!DESC_TAG.test(tk(LEXS.get(ak0) || a))) {
    const pt = ltoks(LEXS.get(pk0) || p), at = ltoks(LEXS.get(ak0) || a);
    if (pt.length > 1 && pt.length === at.length && pt.every(x => at.includes(x))) s = .95; /* "trap latino" is latin trap */
    else if (M && knownG(M, pk) && knownG(M, ak)) { const d = stepsUp(M, ak, pk); if (d) s = [.9, .8, .7][d - 1]; else if ((M.fus.get(ak) || new Set()).has(pk)) s = .7; }
    else if (pt.length && pt.every(x => at.includes(x)) && at[at.length - 1] === pt[pt.length - 1]) s = .9;
    if (!s && UMBRELLA[pk0] && !(M && knownG(M, pk))) s = Math.max(0, ...UMBRELLA[pk0].map(k => memberOf(k, a)));
  }
  MEMC.set(ck, s); return s;
}
/* how strongly an artist's tags show the style itself: the best tag that is the style or a kind of it, times its weight */
const memberIn = (p, V) => { let b = 0; for (const [a, w] of V) { const s = memberOf(p, a) * w; if (s > b) b = s; } return b; };
/* the styles named in the direction, as MusicBrainz genre names */
function wantStyles(f) {
  const out = []; const kw = (f.keywords || []).filter(Boolean); const indie = kw.some(k => /rock|indie|pop/.test(tk(k)));
  for (const k of kw) { const kk = skey(k);
    if (/^(lofi|lofibeats|lofihiphop|chillhop|jazzhop)$/.test(kk) && !indie) { out.push("lo-fi hip hop", "chillhop"); continue; } /* not "jazz hop": the tree has it as jazz rap */
    if (/^(rap|raps|rapmusic)$/.test(kk)) { out.push("hip hop"); continue; } /* plain "rap" is hip hop */
    if (/^(instrumental|instrumentals|instrumentales|instrumentalmusic)$/.test(kk)) { out.push("post-rock", "ambient", "modern classical", "lo-fi hip hop", "film score", "downtempo"); continue; } /* plain "instrumental": the styles that are mostly without vocals */
    const sing = tk(k).split(" ").map(w => (w.length > 4 && /s$/.test(w) && !/ss$/.test(w) ? w.slice(0, -1) : w)).join("");
    const g = GMAP.get(kk) || GMAP.get(sing) || GMAP.get(kk.replace(/s$/, "")) || GMAP.get(kk.replace(/es$/, ""));
    if (g) out.push(g); else if (FAMILIES.some(fm => fm.has(kk))) out.push(k); }
  return [...new Set(out)];
}
/* Deezer artist id → {v: [[tag, weight]], area, type, mb} ; looked up in batches through a recording of theirs */
const ART = new Map(); const MBQ = { n: 0 }; /* per-run allowance of MusicBrainz name look-ups */
/* the tag look-ups are kept in this browser for a month so later runs skip them */
const ART_KEY = "pm.artstyle.v1", ART_TTL = 30 * 864e5; let artLoaded = false, artTimer = null;
function artLoad() { if (artLoaded) return; artLoaded = true; try { const ls = G.localStorage; const j = ls && JSON.parse(ls.getItem(ART_KEY) || "null"); const now = Date.now();
  if (j) for (const [k, v] of j) if (v && now - (v.at || 0) < ART_TTL && !ART.has(+k || k)) ART.set(+k || k, v); } catch {} }
function artSave() { if (!G.localStorage || artTimer) return; artTimer = setTimeout(() => { artTimer = null; try { const all = [...ART].slice(-3000); G.localStorage.setItem(ART_KEY, JSON.stringify(all)); } catch {} }, 1500); }
const nameOk = (a, b) => { const x = Core.norm(a).replace(/\s+/g, ""), y = Core.norm(b).replace(/\s+/g, ""); return !!x && !!y && (x === y || x.includes(y) || y.includes(x)); };
async function stylesFor(tracks, { retry = false } = {}) {
  const need = [], ids = new Set();
  artLoad(); for (const t of tracks) if (t && t.aid && t.aid[0]) noteName(t.aid[0], Core.firstArtist(t.a));
  for (const t of tracks) { const id = t && (t.aid || [])[0]; if (!id || !t.t || ids.has(id)) continue; const a = ART.get(id); if (a && !(retry && !a.v && !a.mbq)) continue; ids.add(id); need.push(t); }
  if (!need.length) return;
  if (retry) need.forEach(t => { const a = ART.get(t.aid[0]); if (a) a.mbq = 1; });
  const tmp = need.map(t => ({ id: t.id, t: t.t, a: Core.firstArtist(t.a), mbid: t.mbid || null, ambids: t.ambids }));
  let m; try { m = await Cat.LB.lookup(tmp); } catch { return; }
  const am = new Map(); tmp.forEach((x, i) => { const v = m.get(x.id); if (v && v.artists && v.artists[0]) am.set(need[i].aid[0], v.artists[0]); });
  /* songs ListenBrainz doesn't know yet (often brand-new ones): try the artist's best-known songs instead */
  const miss = need.filter(t => !am.has(t.aid[0])).slice(0, 10);
  if (miss.length) {
    const alt = []; await Promise.all(miss.map(async t => { try { (await Deezer.top(t.aid[0], 2)).filter(x => (x.aid || [])[0] === t.aid[0] && x.t !== t.t).slice(0, 2).forEach(x => { if (x.id && !alt.some(y => y.id === x.id)) alt.push({ id: x.id, t: x.t, a: Core.firstArtist(x.a), aid: x.aid }); }); } catch {} }));
    if (alt.length) { let m2 = new Map(); try { m2 = await Cat.LB.lookup(alt); } catch {} alt.forEach(x => { const v = m2.get(x.id); if (v && v.artists && v.artists[0] && !am.has(x.aid[0])) am.set(x.aid[0], v.artists[0]); }); }
  }
  /* still unknown: find the artist itself on MusicBrainz (1 request a second, so only a few per run) */
  const left = need.filter(t => !am.has(t.aid[0])).slice(0, Math.max(0, MBQ.n));
  if (left.length) { MBQ.n -= left.length; await Promise.all(left.map(async t => { const mb = await MusicBrainz.artistMbid(Core.firstArtist(t.a)).catch(() => null); if (mb) am.set(t.aid[0], mb); })); }
  if (!am.size) return; /* nothing came back at all: likely offline; try again next time */
  let info = new Map(); if (am.size) { try { info = await Cat.LB.artists([...am.values()]); } catch { return; } }
  /* Wikidata genres fill in artists with few community tags */
  const sparse = [...info.entries()].filter(([, a]) => Object.keys(a.tags).length < 3).map(([mb]) => mb);
  if (sparse.length && Cat.Wikidata) { const wd = await Cat.Wikidata.genres(sparse).catch(() => new Map());
    for (const [mb, gs] of wd) { const a = info.get(mb); if (!a) continue; const top = Math.max(1, ...Object.values(a.tags)); gs.forEach(g => { a.tags[g] = (a.tags[g] || 0) + top * .8; }); } }
  for (const t of need) { const id = t.aid[0], mb = am.get(id), a = mb && info.get(mb);
    ART.set(id, a && nameOk(a.name, Core.firstArtist(t.a)) ? { v: vecOf(a.tags), area: a.area, type: a.type, by: a.by, mb, at: Date.now() } : { v: null, at: Date.now() }); }
  artSave();
}
/* Last.fm listeners' tags for artists the other tag sources don't know (only with the user's Last.fm key); by MusicBrainz ID when
   known, so two artists with the same name aren't mixed up. Fast, so it goes before Discogs and the preview model */
async function lfmFill(list, budget) {
  const LF = Cat.LastFm; if (!LF || !LF.key() || !budget || budget.n <= 0) return;
  const todo = []; for (const x of list) { const a = ART.get(x.id); if (!x.id || !x.name || (a && (a.v || a.lf))) continue; if (todo.length >= budget.n) break; todo.push(x); }
  budget.n -= todo.length; if (!todo.length) return;
  await Promise.all(todo.map(async x => { const prev = ART.get(x.id) || {}; let tags = null; try { tags = await LF.artistTags(x.name, prev.mb || null); } catch { return; }
    ART.set(x.id, Object.assign({}, ART.get(x.id) || {}, { v: tags ? vecOf(tags) : prev.v || null, lf: 1, at: Date.now() })); }));
  artSave();
}
/* Spotify genres for artists the other tag sources don't know (only when the user connected Spotify): by exact name, fast */
async function spFill(list, budget) {
  const sp = Cat.Spotify; if (!sp || !sp.ready() || !budget || budget.n <= 0) return;
  const todo = []; for (const x of list) { const a = ART.get(x.id); if (!x.id || !x.name || (a && (a.v || a.spg))) continue; if (todo.length >= budget.n) break; todo.push(x); }
  budget.n -= todo.length; if (!todo.length) return;
  await Promise.all(todo.map(async x => { let g = null; try { g = await sp.artistGenres(x.name); } catch { return; }
    const prev = ART.get(x.id) || {}; ART.set(x.id, Object.assign({}, prev, { v: g ? vecOf(Object.fromEntries(g.map((n, i) => [n, 10 - Math.min(i, 6)]))) : prev.v || null, spg: 1, at: Date.now() })); }));
  artSave();
}
/* Discogs styles for artists the tag sources don't know (new or niche artists); limited to a few per run, remembered afterwards */
async function discogsFill(list, budget) {
  const todo = []; for (const x of list) { const a = ART.get(x.id); if (!x.id || !x.name || (a && (a.v || a.dg))) continue; if (todo.length >= budget.n) break; todo.push(x); }
  budget.n -= todo.length; if (!todo.length || !Cat.Discogs) return;
  await Promise.all(todo.map(async x => { let st = null; try { st = await Cat.Discogs.styles(x.name); } catch { return; }
    const prev = ART.get(x.id) || {}; ART.set(x.id, Object.assign({}, prev, { v: st ? vecOf(st) : null, dg: 1, at: Date.now() })); }));
  artSave();
}
/* Sound (app/sound.js): for artists no tag source knows at all, the Discogs styles their preview sounds like. Runs in the
   browser only, a few songs per run (about a second each once the model is loaded). Language-dependent labels ("Latin",
   "Electronic---Latin") aren't taken from sound alone: the song's language is checked from its lyrics as usual. */
const SOUND_SKIP = /^(latin|electronic---latin|pop---ballad|non-music|children's|stage & screen|brass & military|folk, world, & country)$/i;
function soundTags(top) { const tags = {};
  for (const { genre, style, p } of top || []) { if (p < .08) continue; const full = `${genre}---${style}`;
    if (SOUND_SKIP.test(full)) continue; const st = style.toLowerCase().replace("rnb/swing", "r&b").replace(/\s*\/\s*/g, " ");
    tags[st] = Math.max(tags[st] || 0, p); const g = genre.toLowerCase(); if (!SOUND_SKIP.test(g) && !/^(folk, world, & country|funk \/ soul)$/.test(g)) tags[g] = Math.max(tags[g] || 0, p * .5);
    if (g === "funk / soul") tags.soul = Math.max(tags.soul || 0, p * .5); }
  return Object.keys(tags).length ? tags : null; }
async function soundFill(list, budget) {
  const S2 = G.Sound; if (!S2 || !budget || budget.n <= 0) return;
  const todo = []; for (const x of list) { const a = ART.get(x.id); if (!x.id || !x.prev || (a && (a.v || a.snd))) continue; if (todo.length >= budget.n) break; todo.push(x); }
  budget.n -= todo.length; if (!todo.length) return;
  if (S2.ready) try { await S2.ready(); } catch { budget.n = 0; return; } /* the model didn't load: no more tries this run */
  for (const x of todo) { let top = null;
    /* preview links stop working after a while: a starting song saved earlier gets a fresh one */
    await Cat.freshPrev(x);
    try { top = await S2.fromUrl(x.prev, 8); } catch { continue; }
    const tags = soundTags(top); const prev = ART.get(x.id) || {}; ART.set(x.id, Object.assign({}, prev, { v: tags ? vecOf(tags) : prev.v || null, snd: 1, at: Date.now() })); }
  artSave();
}
/* which scenes this playlist is about: named styles, reference artists, and (for long histories) where its approvals live */
const REGION = [[/\b(chilean|chileno|spanish|espa(n|ñ)ol|mexican[oa]?|argentin[eao]|latin[oa]?|colombian[oa]?|puerto ?rican|dominican[oa]?|cuban[oa]?)\b/, "es"], [/\b(brazilian|brasileir[oa]|portugu[eê]s)\b/, "pt"], [/\b(french|fran(c|ç)ais[e]?|chanson|vari(e|é)t(e|é))\b/, "fr"], [/\b(korean|k-|khh)/, "ko"], [/\b(japanese|j-|anime|anisong|vocaloid|visual kei)/, "ja"], [/\b(german|deutsch\w*|schlager|austropop|ndw)\b/, "de"], [/\b(italian[oa]?|cantautori|canzone)\b/, "it"], [/\b(uk|british|london)\b/, "uk"],
  [/\b(arab(ic)?|khaleeji|egyptian|levantine|mahraganat|maghreb\w*|algerian|moroccan)\b/, "ar"], [/\b(turkish|t(u|ü)rk\w*|anadolu)\b/, "tr"], [/\b(c-pop|mandopop|cantopop|chinese|taiwanese|hong kong)\b/, "zh"],
  [/\b(bollywood|hindi|indian|filmi|tollywood|kollywood|punjabi|desi|bhangra)\b/, "hi"], [/\b(opm|pinoy|filipino|p-pop|pilipino)\b/, "tl"], [/\b(panam(a|á|eñ)\w*|tanzanian|kenyan|ugandan|east african|swahili|haitian|angolan[oa]?)\b/, "xx"]];
const NICHE = new Set(["emo", "post_hardcore", "nu_metal", "extreme_metal", "doom_metal", "power_metal", "industrial", "ska", "prog_rock", "psych_rock", "krautrock", "hard_rock_modern", "britpop", "post_rock",
  "soft_rock", "art_pop", "indietronica", "electroclash", "idm", "vaporwave", "trip_hop", "dubstep", "hardstyle", "eurodance", "italo_disco", "french_touch", "electro_swing", "swing_bigband", "crooners",
  "smooth_jazz", "latin_jazz", "gypsy_jazz", "southern_rap", "emo_rap", "boombap_now", "jersey_club", "island_reggae", "classic_country", "bluegrass", "modern_classical", "rock_and_roll", "celtic",
  "neoperreo", "latin_electronic", "desert_blues", "new_age", "female_rap", "michigan_rap", "aggressive_phonk", "jazz_rap", "country_rap", "cumbia_rap"]);
/* the map's auto tier (built by tools/kbauto.js): one small scene per genre the hand-written map doesn't cover; used only when a request names it */
const SAUTO = G.SCENE_AUTO || (typeof require !== "undefined" ? (() => { try { return require("../data/scenes.auto.js"); } catch { return {}; } })() : {});
if (SC) for (const [key, a] of Object.entries(SAUTO || {})) { if (SC.SCENES[key]) continue;
  SC.SCENES[key] = { key, name: a.name, tags: a.tags, era: a.era || null, core: a.core, next: a.next || [], near: a.near || [], auto: true }; NICHE.add(key);
  for (const [id, , n] of a.core.concat(a.next || [])) { const m = (KBID.get(id) || []).slice(); if (!m.some(x => x.key === key)) m.push({ key, tier: "auto" }); KBID.set(id, m); if (!NAMES.has(id)) NAMES.set(id, n); } }
/* scenes tied to a place, and the MusicBrainz areas (cities, states, countries) that are that place */
const LOCAL = { michigan_rap: /detroit|flint|michigan|grand rapids|lansing|saginaw|pontiac|ann arbor|kalamazoo|muskegon|benton harbor|dearborn|highland park|inkster|southfield|warren/i,
  cumbia_regia: /monterrey|nuevo le[oó]n|guadalupe|apodaca|escobedo|san nicol[aá]s|santa catarina/i, cumbia_nortena: /monterrey|nuevo le[oó]n|tamaulipas|coahuila|reynosa|matamoros|saltillo|nuevo laredo|texas|san antonio|corpus christi|houston|mexico/i,
  plena_panama: /panam/i, tipico_panama: /panam/i, jersey_club: /new jersey|newark|jersey city|paterson|trenton|east orange/i, uk_drill: /london|england|united kingdom|birmingham|manchester|brixton|croydon|tottenham|peckham/i,
  grime: /london|england|united kingdom|birmingham|manchester|bow|east london/i, chile_urbano: /chile|santiago|valpara[ií]so/i, argentina_urbano: /argentin|buenos aires|rosario|c[oó]rdoba|la plata|mar del plata/i,
  spain_urbano: /spain|espa|madrid|barcelona|sevilla|valencia|m[aá]laga|canarias|tenerife|gran canaria/i, funk_brasileiro: /brazil|brasil|rio de janeiro|s[aã]o paulo|belo horizonte|recife|baixada/i,
  gqom: /south africa|durban|kwazulu/i, amapiano: /south africa|pretoria|johannesburg|soweto|gauteng|tshwane/i };
function offRegion(tag, want, R) { for (const [re, l] of REGION) if (re.test(tag)) return !re.test(want) && !(R.langs || []).includes(l) && !(l === "uk" && /\b(uk|british|london|grime|drill)\b/i.test(String(R.dir && R.dir.text || ""))); return false; }
function scenesFor(P, S) {
  const W = new Map(); if (!SC) return W; const add = (k, w) => W.set(k, (W.get(k) || 0) + w);
  const era = P.R.era, overlap = sc => !era || !sc.era || (sc.era[0] <= era[1] && sc.era[1] >= era[0]);
  for (const sc of Object.values(SC.SCENES)) {
    /* a scene's first tag is what it is; a looser match on one of its other tags ("electro house" in EDM for "house") counts less */
    /* a regional scene ("chilean trap", "uk hip hop") answers a plain "trap" or "hip hop" only when the request points there */
    /* a subgenre scene ("prog rock", "death metal", "gypsy jazz") answers a plain "rock", "metal" or "jazz" only weakly: it has to be named */
    let m = 0; for (const p of S.want) sc.tags.forEach((t, i) => { let v = tagSim(p, t); if (NICHE.has(sc.key) && nn(p) !== nn(t)) v *= .85; else if (v < 1 && (i > 0 || offRegion(t, p, P.R))) v *= .85; m = Math.max(m, v); });
    if (sc.auto && !S.want.length) continue; /* auto scenes answer only a named genre */
    if (!S.want.length) for (const p of S.broad) for (const t of sc.tags.slice(0, 2)) m = Math.max(m, .6 * tagSim(p, t));
    if (m >= .85 || (!S.want.length && m >= .5)) add(sc.key, m * (overlap(sc) ? 1 : .15));
  }
  /* crowd-pleasers with no style named ("wedding hits everyone knows"): the mainstream scenes everyone knows */
  if (!S.want.length && P.R.crowd && !P.refs.length && !(P.R.dir.artists || []).length && !P.ev.manual.length) for (const k of ["pop_2010s", "pop_2000s", "funk_disco", "latin_pop", "rnb_2000s", "pop_now"]) if (SC.SCENES[k]) add(k, .8);
  /* the artists the user named say the most: their scenes */
  const named = [...P.refs.map(t => (t.aid || [])[0]), ...(P.R.dir.artists || []).map(a => a.id), ...(P.hints || []).map(h => h.id)].filter(Boolean);
  /* (an artist found in a starting artist's titles is a weaker clue: only the scenes they define) */
  const hintIds = new Set((P.hints || []).map(h => h.id));
  const nm = new Map(); for (const id of named) for (const { key, tier } of kbOf(id)) if (tier !== "wide" && tier !== "auto" && (tier === "core" || !hintIds.has(id))) nm.set(key, (nm.get(key) || 0) + (tier === "core" ? 1 : .8));
  const nmax = Math.max(0, ...nm.values()); for (const [k, v] of nm) if (!S.want.length || W.has(k) || v >= nmax * .99) add(k, 1.2 * v / Math.max(1, nmax));
  /* approvals (not auto-filled): a playlist's history places it in scenes; songs rejected for their genre pull their scenes down a little */
  if (!S.want.length) { const ap = new Map(), rj = new Map(); let n = 0;
    for (const t of P.ev.manual) { const m = kbOf((t.aid || [])[0]); if (!m.length) continue; n++; m.forEach(({ key, tier }) => ap.set(key, (ap.get(key) || 0) + (tier === "wide" || tier === "auto" ? .4 : 1) / m.length)); }
    for (const r of P.ev.rejected) if (routesOf(r).has("genre") && !versionOnly(r)) kbOf((r.t.aid || [])[0]).forEach(({ key, tier }) => rj.set(key, (rj.get(key) || 0) + (tier === "wide" || tier === "auto" ? .4 : 1)));
    if (n >= 8) for (const [k, v] of ap) { const share = v / n; if (share >= .05 && v >= 2) add(k, Math.min(1, share * 4) * (v + 1) / (v + 1 + .5 * (rj.get(k) || 0))); }
    /* a few hand-picked songs are like named songs: their artists' scenes */
    else if (n >= 1) { const mx2 = Math.max(...ap.values()); for (const [k, v] of ap) if (v >= mx2 * .5) add(k, 1.1 * v / mx2 / (1 + .5 * (rj.get(k) || 0))); } }
  const top = [...W].sort((a, b) => b[1] - a[1]).slice(0, 6); const mx = top.length ? top[0][1] : 1;
  return new Map(top.filter(([, v]) => v >= mx * .2).map(([k, v]) => [k, v / mx]));
}
/* the style part of a direction, read with no look-ups: what every route checks songs against (styleProfile adds the playlist's taste) */
function styleBase(R) {
  const f = R.form; const want = wantStyles(f);
  const fusion = want.length >= 2 && isFusion(R.dir.text); const parts = want.slice();
  if (fusion) { /* a genre that already names the mix ("jazz rap", "country rap", "jazz house") leads the search */
    const alt = g => [g, g === "hip hop" ? "rap" : g === "rap" ? "hip hop" : null].filter(Boolean); const combo = [];
    for (let i = 0; i < want.length; i++) for (let j = 0; j < want.length; j++) if (i !== j) for (const a of alt(want[i])) for (const b of alt(want[j])) { const g = GMAP.get(skey(a + " " + b)); if (g && !want.includes(g) && !combo.includes(g)) combo.push(g); }
    /* when one exists, the search is for that genre alone; the parts still decide which songs carry both sounds */
    if (combo.length) want.splice(0, want.length, ...combo.slice(0, 2)); }
  const broad = [...new Set((f.genres || []).flatMap(g => DZ_TAGS[g.name] || []))];
  const notS = [...new Set((f.notStyles || []).map(x => GMAP.get(skey(x)) || x).filter(Boolean))];
  return { want, broad, notS, taste: [], ref: .3, strict: want.length > 0, fusion, parts };
}
async function styleProfile(P, ctx, say) {
  const f = P.R.form, S = styleBase(P.R), { want, broad, fusion } = S;
  // taste: the tags of reference artists and of artists the user approved here (delegated picks excluded: QUAL-012)
  const seeds = []; const seenA = new Set(); const push = (t, w) => { const id = (t.aid || [])[0]; if (!id || seenA.has(id)) return; seenA.add(id); seeds.push([t, w]); };
  if (P.ev.manual.length + P.refs.length >= 24) {
    const recent = new Set(P.ev.manual.slice(-12));
    const take = t => push(t, P.refs.includes(t) ? 2 : recent.has(t) ? 1.5 : 1);
    seedSongs(P, 50).forEach(take);
    // Several seed recordings can have one lead artist. Fill the remaining artist slots.
    balanced(P.refs.concat(P.ev.manual.slice().reverse())).forEach(take);
  } else {
    P.refs.forEach(t => push(t, 2)); shuffle(P.ev.manual.slice()).forEach(t => push(t, 1));
  }
  P.ev.mandatory.forEach(t => push(t, 1));
  const dirA = (P.R.dir.artists || []).filter(a => a.id && !seenA.has(a.id)).slice(0, 6);
  const tops = await Promise.all(dirA.map(a => Deezer.top(a.id, 1).then(r => r[0]).catch(() => null)));
  tops.forEach(t => t && push(t, 2));
  const sample = seeds.slice(0, 50);
  const poolS = P.pool.slice(0, 160);
  if (sample.length || want.length || broad.length) { say && say("Reading genre tags…"); await stylesFor(sample.map(x => x[0]).concat(poolS)); }
  P.dgBudget = { n: 4 }; /* Discogs allows one request every 2.5 s without a key: a few per run */
  /* starting songs whose artists no source knows: what they sound like (Sound), before the playlist's taste is set */
  P.lfBudget = { n: 12 }; /* Last.fm (with a key) is fast and generous: it goes first for starting artists no tag source knows */
  if (Cat.LastFm && Cat.LastFm.key()) { const bare = sample.map(x => x[0]).filter(t => (t.aid || [])[0] && !((ART.get(t.aid[0]) || {}).v)).slice(0, 6);
    if (bare.length) await lfmFill(bare.map(t => ({ id: t.aid[0], name: Core.firstArtist(t.a) })), P.lfBudget).catch(() => {}); }
  P.spBudget = { n: 10 }; if (Cat.Spotify && Cat.Spotify.ready()) { const bare = sample.map(x => x[0]).filter(t => (t.aid || [])[0] && !((ART.get(t.aid[0]) || {}).v)).slice(0, 6);
    if (bare.length) await spFill(bare.map(t => ({ id: t.aid[0], name: Core.firstArtist(t.a) })), P.spBudget).catch(() => {}); }
  P.alyBudget = { n: 8 }; P.sndBudget = { n: 4 }; const thinSeeds = sample.map(x => x[0]).filter(t => (t.aid || [])[0] && t.prev && !((ART.get(t.aid[0]) || {}).v)).slice(0, 3);
  if (thinSeeds.length && G.Sound) { say && say("Listening to songs no database knows yet…"); await soundFill(thinSeeds.map(t => ({ id: t.aid[0], name: Core.firstArtist(t.a), prev: t.prev, dz: t.dz, prevAt: t.prevAt })), P.sndBudget).catch(() => {}); }
  if (want.length) { const unk = [...P.W.values()].filter(c => { const a = ART.get(c.id); return a && !a.v; }).sort((a, b) => b.w - a.w).slice(0, 4).map(c => ({ id: c.id, name: c.name }));
    discogsFill(unk, P.dgBudget).catch(() => {}); /* not awaited: later checks pick the answers up */ }
  const T = new Map(); let tw = 0;
  for (const [t, w] of sample) { const a = ART.get(t.aid[0]); if (!a || !a.v) continue; tw += w; for (const [tag, x] of a.v.slice(0, 6)) T.set(tag, (T.get(tag) || 0) + w * x); }
  if (tw) { const top = [...T].sort((a, b) => b[1] - a[1]).slice(0, 12); const sum = top.reduce((s, x) => s + x[1], 0); S.taste = top.map(([t, w]) => [t, w / sum]);
    const self = sample.map(([t]) => ART.get(t.aid[0])).filter(a => a && a.v).map(a => S.taste.reduce((s, [t, w]) => s + w * bestIn(t, a.v), 0));
    S.ref = Math.max(.15, avg(self) || .3); S.tasteN = self.length; }
  S.info = !!(want.length || broad.length || S.taste.length);
  S.scenes = scenesFor(P, S);
  if (S.scenes.size) S.info = true;
  /* several named styles ("afrobeats and amapiano"): keep a mix of them */
  S.balance = !fusion && want.length >= 2 && (f.keywords || []).length >= 2 && !want.includes("lo-fi hip hop");
  for (const c of P.W.values()) c.sf = styleFit(c.id, S);
  return S;
}
/* → {fit 0..1 or null, known, wf: fit to the named styles, no: hits a style the user ruled out} */
/* an artist's style reading: its tags merged with the scene map's, strongest first (null when nothing is known) */
/* (the scene map's tags come at full weight for a core member; at an equal weight the artist's own tags rank first, so the scene
   can't push the artist's own main tag out of its main styles: Television is post-punk to its listeners, punk to the scene map) */
function styleVec(id) { const a = ART.get(id), kv = kbVec(id); if ((!a || !a.v) && !kv) return null; if (!kv) return a.v;
  const own = new Map(a && a.v ? a.v : []), m = new Map(own); for (const [t, w] of kv) m.set(t, Math.max(m.get(t) || 0, w));
  return [...m].sort((x, y) => y[1] - x[1] || (own.get(y[0]) || 0) - (own.get(x[0]) || 0)); }
function styleFit(id, S) {
  const V = styleVec(id); if (!V) return { fit: null, known: false }; if (!S.info && !(S.notS || []).length) return { fit: null, known: false };
  /* a ruled-out style: one of the artist's three main tags is that style or a kind of it ("no hip hop" rules out an artist known for trap) */
  if (S.notS.length && V.slice(0, 3).some(([t, w]) => w >= .6 && S.notS.some(n => memberOf(n, t) >= .8))) return { fit: 0, known: true, wf: 0, wm: 0, no: true };
  /* a ruled-out style is checked even when nothing else in the direction describes a style ("something to dance to, no reggaetón") */
  if (!S.info) return { fit: null, known: false, clear: true };
  const wf = S.want.length ? Math.max(...S.want.map(p => bestIn(p, V))) : null, wm = S.want.length ? Math.max(...S.want.map(p => memberIn(p, V))) : null;
  const bf = S.broad.length ? Math.max(...S.broad.map(p => bestIn(p, V))) : null;
  const tf = S.taste.length ? Math.min(1, S.taste.reduce((s, [t, w]) => s + w * bestIn(t, V), 0) / S.ref) : null;
  const tw = S.tasteN >= 3 ? .4 : .25;
  const fit = wf != null ? (tf != null ? (1 - tw) * wf + tw * tf : wf) : bf != null && tf != null ? .4 * bf + .6 * tf : bf != null ? bf : tf;
  return { fit, known: true, wf, wm, top: V[0][0], n: V.length };
}
/* the last word on style at the checks, whatever path the song came by: a lead artist of a ruled-out style is out in every mode (its tags
   may only have arrived after the song was picked: era checks, the next group's look-ups, another part of the run); with named styles,
   an off-style lead artist is out too */
function styleOkAt(t, S) { const sf = styleFit((t.aid || [])[0], S); if (sf.no) return false; if (!S.strict) return true; return !sf.known || styleGate(sf, S, true); }
/* What is known about one recording and a ruled-out style, kept apart from what is done about it.
   state:  "present"       the recording's own evidence shows the style (its listener tags carry it, or it sounds like it)
           "absent"        the recording's own sound shows it isn't that style (only for styles whose sound check passed a test)
           "conflict"      the recording's evidence and its artist's disagree
           "indeterminate" only the artist's reading speaks, as a prior about the artist, not proof about this song
           "not-checked"   nothing is known about the recording or its artist
   source: "recording-audio" | "recording-tags" | "artist-prior" | "none"; prior: what the artist's reading says ("present" | "absent" | null).
   Listener tags can show a style is there; their silence can't show it's absent, because tags are an open vocabulary: a song tagged
   jazz and not reggaetón hasn't been checked for reggaetón. So recording tags never give "absent". The decision itself is
   exclusionOut(). rec: Map of recording id -> { present, silent } from the song-tag check, or { present, audio: true } from
   listening to the song (earListen), which outranks the artist's reading both ways, for the styles its check was tested on.
   Each ruled-out style is its own clause with its own evidence (audit 12 Dec 2026, GEN-03): adding "no salsa" can't switch off
   the tested sound check for "no reggaetón". The song is out if any clause puts it out. The returned state/source/prior describe
   the deciding clause (the first one out, or else the least-known one); clauses holds them all. */
function clauseEvidence(t, S, n, r) {
  const sf = styleFit((t.aid || [])[0], Object.assign({}, S, { notS: [n] })), prior = sf.no ? "present" : sf.known || sf.clear ? "absent" : null;
  if (r && r.audio && earCovers(n)) return { style: n, state: r.present ? (prior === "absent" ? "conflict" : "present") : "absent", source: r.via === "artist" ? "artist-audio" : "recording-audio", prior };
  /* tags that showed another ruled-out style say nothing about this one: read, but silent on it */
  const tagsSilent = r && r.present && !r.audio && Array.isArray(r.styles) && !r.styles.includes(n);
  if (r && r.present && !r.audio && !tagsSilent) return { style: n, state: prior === "absent" ? "conflict" : "present", source: "recording-tags", prior };
  if (prior) return { style: n, state: "indeterminate", source: "artist-prior", prior };
  /* the song's own tags were read and don't name the style: looked at, but silence isn't absence */
  if (r && (r.silent || tagsSilent)) return { style: n, state: "indeterminate", source: "recording-tags", prior: null };
  return { style: n, state: "not-checked", source: "none", prior: null };
}
const clauseOut = c => c.state === "present" || c.state === "conflict" || (c.prior === "present" && c.state !== "absent");
const KNOWN = c => (c.state === "not-checked" ? 0 : c.source === "recording-tags" ? 1 : c.source === "artist-prior" ? 2 : c.source === "artist-audio" ? 3 : 4);
function styleEvidence(t, S, rec) {
  if (!(S.notS || []).length) return null;
  const r = rec && rec.get && rec.get(t.id), clauses = [...S.notS].sort().map(n => clauseEvidence(t, S, n, r));
  const out = clauses.some(clauseOut), lead = out ? clauses.find(clauseOut) : clauses.reduce((a, c) => (KNOWN(c) < KNOWN(a) ? c : a));
  return { state: lead.state, source: lead.source, prior: lead.prior, out, clauses };
}
/* the decision, today's policy made explicit: out if any clause's recording evidence shows its style, or (failing that) its artist's reading does */
const exclusionOut = ev => !!ev && (ev.clauses ? ev.out : clauseOut(ev));
/* What has been observed about recordings this session, kept as observations so a later instruction is judged afresh on them (register
   O05): a song's own listener tags (RTAG, by recording id) and, in EARV, what it sounded like for the styles the sound decides. */
const RTAG = new Map();
const tagsOf = t => (RTAG.has(t.id) ? RTAG.get(t.id) : Array.isArray(t.tg) && t.tg.length ? t.tg : null); /* RTAG null: read, nothing usable */
/* every ruled-out style judged on what is known now, clause by clause: the song's sound for the styles it decides, else its own tags
   when they name the style, else its artist's reading */
function evidenceNow(t, S) {
  if (!(S.notS || []).length) return null;
  const sk = earClauses(S).map(skey).sort().join("+"), heard = t.id != null && EARV.get(sk + "|" + t.id), via = heard ? EARVIA.get(sk + "|" + t.id) : null, V = tagsOf(t);
  const clauses = [...S.notS].sort().map(n => clauseEvidence(t, S, n,
    heard && earCovers(n) ? { present: heard === "present", audio: true, via: via === "artist" ? "artist" : "song" }
      : V ? (V.slice(0, 3).some(([g, w]) => w >= .6 && memberOf(n, g) >= .8) ? { present: true } : { present: false, silent: true }) : null));
  const out = clauses.some(clauseOut), lead = out ? clauses.find(clauseOut) : clauses.reduce((a, c) => (KNOWN(c) < KNOWN(a) ? c : a));
  return { state: lead.state, source: lead.source, prior: lead.prior, out, clauses };
}
/* The style requirements of the current direction, on what is already known (no look-ups here: each route gathers the evidence first,
   see gatherFor). The same rule as Classic's new songs: a ruled-out style puts a song out when its recording's evidence or, failing
   that, its artist's reading shows it; with named styles, a lead artist whose known styles are far from all of them is out. A song
   nothing is known about passes, as it does there (it is marked unchecked). Every automatic addition goes through this (finalCheck). */
function styleCheck(t, R) {
  const S = styleBase(R); if (!S.notS.length && !S.strict) return null; S.info = S.strict || S.broad.length > 0;
  if (S.notS.length && exclusionOut(evidenceNow(t, S))) return "ruled-out style";
  if (S.strict) { const SW = Object.assign({}, S, { notS: [] }), sf = styleFit((t.aid || [])[0], SW); if (sf.known && !styleGate(sf, SW, true)) return "style"; } /* ruled-out styles were decided above, on the song's evidence */
  return null;
}
/* which checks the song's own listener tags can run: a ruled-out style can always be looked for (it was skipped when no style was named,
   audit R2); whether the song fits a named style or the playlist's taste needs something to compare with */
const recTagChecks = (S, broadTaste) => ({ exclude: !!(S.notS || []).length, fit: !!(S.strict || (broadTaste && S.taste.length)) });
/* Membership vs relation (audit R1; the gate since Dec 2026): which kind of evidence an artist has for a named style. "member": a tag
   that is the style or a kind of it (memberOf), which is what the gate asks for; "relation": only a neighbour, a parent, a scene or a
   place scores as high, which still helps find and rank music but no longer lets it through; "none"; "unknown": no tags. */
const isMember = (p, a) => memberOf(p, a) > 0;
function styleRelation(id, S) {
  if (!S.strict || !(S.want || []).length) return null;
  const V = styleVec(id); if (!V) return { kind: "unknown" };
  const fit = Math.max(...S.want.map(p => bestIn(p, V))), member = Math.max(...S.want.map(p => memberIn(p, V)));
  const passes = member >= .45;
  return { kind: passes ? "member" : fit >= .45 ? "relation" : "none", fit, member, passes, top: V.slice(0, 3).map(([t]) => t) };
}
/* The song's own sound decides a ruled-out style (Dec 2026). Only for styles whose sound check passed tests of its own, written down
   before each sample was drawn, with labels from other people's public playlists: reggaetón (against Latin trap, songs' own sound
   read right far more often than their artists; then, over all songs, balanced accuracy 0.79 vs 0.60, while leaving out at most
   15% of latin pop, afrobeats, bachata, salsa, cumbia and merengue). A request with any other ruled-out style keeps the artist's reading for all of
   them. Heard: the sound decides, both ways (a Latin trap song by an artist who also makes reggaetón gets in; a reggaetón song by
   a pop artist doesn't). Not heard (no preview, failed, over budget): the artist's reading decides, as before. */
const EAR_STYLES = ["reggaeton"];
/* Apple previews and the artist's other songs for songs with no Deezer preview (see earListen). Off: on a fresh sample of 700 songs
   scored by a protocol written before collection it gained 0.017 balanced accuracy (interval −0.005 to 0.048, short of the 0.02 with an
   interval above 0 it needed) and left out more bachata and dembow. Kept for the next test, not used. */
const EAR_MORE = false;
const earCovers = n => EAR_STYLES.some(v => tagSim(n, v) >= .9);
/* the ruled-out styles the sound decides in this request; the others keep the artist's reading (clauseEvidence) */
const earClauses = S => (S.notS || []).filter(earCovers);
const earDecides = S => earClauses(S).length > 0;
/* the rule: the ruled-out style is the song's top style, at a score of at least 0.25. An earlier rule
   (any of the top 3 at relative weight >= .6) caught a little more reggaetón but flagged about a third of bachata, dancehall and
   moombahton: for styles the model has no class for, reggaetón is often the nearest one at a low score */
const EAR_MIN = .25;
const topFlag = (top, S) => !!(top && top[0] && top[0].p >= EAR_MIN && S.notS.some(n => tagSim(n, top[0].style) >= .9)); /* styles only: genres include umbrellas like "Folk, World, & Country" */
/* a weak top style (silence, a vague excerpt: the bundled model gives silence about .035) says nothing either way, so it isn't a "clear"
   (register O04, GEN-NEW-03): the song falls back to its other evidence. On sample 5 this touched 6 of 700 songs, balanced accuracy
   .7771 → .7786. A strong runner-up stays as it was: abstaining on it measured worse */
const EAR_FLOOR = .10;
const earVerdict = (top, S) => (top && top.length && top[0].p >= EAR_FLOOR ? (topFlag(top, { notS: earClauses(S) }) ? "present" : "clear") : null);
/* one verdict per song ("present" | "clear" | null = not heard), in the songs' order; budget { n, rescue, stop } is shared by the
   whole run. Songs that would get in unheard come first; songs whose artist is read as the style (rescue: true) only get what's left,
   and at most budget.rescue of them, since most of them do sound like it and the artist's reading already leaves them out */
/* verdicts heard this session, by ruled-out style and song: other parts of a run and later runs reuse them (a song heard as
   reggaetón can't get in later just because it goes unheard there) */
const EARV = new Map();
/* A song with no Deezer preview (more, when given): Apple's preview of the same song; failing that, the artist's own sound, from up
   to 3 of their top songs, reggaetón when most of those heard say so (at least 2 heard). Kept per artist for the session. */
const EARA = new Map(), EARVIA = new Map();
function artistEar(aid, k, S, snd, budget, more) {
  const ak = k + "|a" + aid; if (EARA.has(ak)) return EARA.get(ak);
  const p = (async () => { const tops = await Promise.resolve(more.tops(aid)).catch(() => []), vs = [];
    for (const s of (tops || []).filter(s => s && s.prev).slice(0, 3)) { if (budget.n <= 0 || (budget.stop && budget.stop())) break; budget.n--;
      try { const v = earVerdict(await snd.fromUrl(await Cat.freshPrev(s), 8), S); if (v) vs.push(v); } catch {} }
    return vs.length >= 2 ? (vs.filter(v => v === "present").length > vs.length / 2 ? "present" : "clear") : null; })();
  EARA.set(ak, p); return p;
}
async function earListen(songs, S, TR, snd, budget, more) {
  const t0 = Date.now(), out = songs.map(() => null), add = k => TR.add("ear: " + k), sk = earClauses(S).map(skey).sort().join("+"), key = t => sk + "|" + t.id;
  out.via = songs.map(() => null);
  songs.forEach((t, i) => { const v = t.id != null && EARV.get(key(t)); if (v) { out[i] = v; out.via[i] = EARVIA.get(key(t)) || "song"; add("known"); } });
  if (out.every(Boolean)) return out;
  if (!snd || !snd.fromUrl || budget.dead) { add("no model"); return out; }
  /* a model that can't load (offline, blocked) is tried once per run, not once per song */
  if (snd.ready) try { await snd.ready(); } catch { budget.dead = true; add("no model"); return out; }
  const order = songs.map((t, i) => i).filter(i => !out[i]).sort((a, b) => !!songs[a].rescue - !!songs[b].rescue);
  for (const i of order) { const t = songs[i];
    if (budget.stop && budget.stop()) break;
    if (budget.n <= 0 || (t.rescue && !(budget.rescue > 0))) { add(t.rescue ? "rescue over budget" : "over budget"); continue; }
    let url = t.prev ? await Cat.freshPrev(t) : null, via = "song";
    if (!url && more && more.apple && t.t) { try { url = await more.apple(t.t, t.a); } catch {} if (url) via = "apple"; }
    if (!url) { const v = more && more.tops && t.aid != null ? await artistEar(t.aid, sk, S, snd, budget, more) : null;
      if (v) { out[i] = v; out.via[i] = "artist"; add("heard the artist's other songs"); if (t.id != null) { EARV.set(key(t), v); EARVIA.set(key(t), "artist"); } } else add("no preview"); continue; }
    budget.n--; if (t.rescue) budget.rescue--;
    try { const top = await snd.fromUrl(url, 8); out[i] = earVerdict(top, S); if (out[i]) out.via[i] = via; add(out[i] ? (via === "apple" ? "heard on Apple" : "heard") : top && top.length ? "heard, too weak to tell" : "failed"); if (out[i] && t.id != null) { EARV.set(key(t), out[i]); EARVIA.set(key(t), via); } } catch { add("failed"); } }
  TR.add("ear ms", Date.now() - t0); return out;
}
/* The evidence the final check reads, gathered first on the routes that don't run Classic's new-song checks (Random fill on either
   engine, AI's own songs): sound values when a BPM range is asked, the lyrics' language when there are language rules, the artists'
   styles when there are style rules, and for the styles the sound decides, the songs themselves. tracks: in the order they should be
   heard; budget { n, rescue }: listens, as on Classic's route (songs that would get in unheard first; songs whose artist is read as the
   style only with budget.rescue). A song not heard is judged on the rest, as there. */
async function gatherFor(tracks, R, ctx, budget = { n: 24, rescue: 0 }) {
  tracks = tracks.filter(t => t && t.t); if (!tracks.length) return;
  const S = styleBase(R);
  await Promise.all([Array.isArray(R.form.bpm) && R.form.bpm[0] ? featuresFor(tracks, ctx.saveTracks).catch(() => {}) : null,
    R.langs.length || R.notLangs.length ? langsFor(tracks.slice(0, 120), ctx.saveTracks, true).then(() => artistLangs(tracks, R)).catch(() => {})
      : R.instrumental ? langsFor(tracks.slice(0, 120), ctx.saveTracks, false).catch(() => {}) : null, /* lyrics on file: the song has vocals */
    S.notS.length || S.strict ? stylesFor(tracks).catch(() => {}) : null]);
  if (earDecides(S) && G.Sound && budget.n > 0) await hearSongs(tracks, S, budget, ctx.stopped);
}
async function hearSongs(tracks, S, budget, stop) {
  const sk = earClauses(S).map(skey).sort().join("+"), SE = Object.assign({}, S, { notS: earClauses(S) });
  const todo = tracks.filter(t => t.id != null && !EARV.has(sk + "|" + t.id)).map(t => ({ t, rescue: !!styleFit((t.aid || [])[0], SE).no }));
  const pick = todo.filter(x => !x.rescue).slice(0, budget.n).concat(todo.filter(x => x.rescue).slice(0, budget.rescue || 0));
  if (!pick.length) return;
  /* a preview link ends about 15 minutes after Deezer hands it out: links ending soon are asked for again first (Cat.freshPrev) */
  await Promise.all(pick.map(x => Cat.freshPrev(x.t)));
  /* earListen counts every listen against n and rescue listens also against rescue */
  await earListen(pick.map(({ t, rescue }) => ({ id: t.id, prev: t.prev, t: t.t, a: t.a, aid: (t.aid || [])[0], rescue })), S, { add() {} }, G.Sound, { n: pick.length, rescue: pick.filter(x => x.rescue).length, stop }, null);
}
/* Shadow mode (audit PR 4): for a ruled-out style the sound doesn't decide yet (earDecides), the song's own audio reading by the same
   rule as earVerdict, computed next to today's decision and written to the run's trace. It decides nothing: a style acts on it only
   after passing a test of its own. Off unless a run asks for it (opt.shadow, or "mixer.shadow" = "1" in this browser's storage),
   because each song costs a preview download and a second of model time. */
function shadowOn(opt) { if (opt && opt.shadow) return true; try { return !!(G.localStorage && G.localStorage.getItem("mixer.shadow") === "1"); } catch { return false; } }
/* sets: { kept: songs added, out: songs the artist reading left out }; budget: { n } songs to listen to, shared by the run */
async function shadowAudio(sets, S, TR, snd, budget) {
  if (!(S.notS || []).length) return null;
  const t0 = Date.now(), add = k => TR.add("shadow audio: " + k);
  if (!snd || !snd.fromUrl) { add("no model"); return null; }
  if (snd.ready) try { await snd.ready(); } catch { add("no model"); return null; }
  /* added and left-out songs taken in turn, so a small budget hears both kinds of disagreement */
  const K = (sets.kept || []).map(t => [t, "in"]), O = (sets.out || []).map(t => [t, "out"]), all = [];
  for (let i = 0; i < Math.max(K.length, O.length); i++) { if (K[i]) all.push(K[i]); if (O[i]) all.push(O[i]); }
  let n = 0;
  for (const [t, now] of all) {
    if (budget.stop && budget.stop()) { add("stopped"); break; } /* the run was stopped: stop listening too */
    if (!t.prev) { add("no preview"); continue; }
    if (budget.n <= 0) { add("over budget"); continue; } budget.n--; n++;
    let top = null; try { top = await snd.fromUrl(t.prev, 8); } catch { add("failed"); continue; }
    if (!top || !top.length) { add("failed"); continue; }
    const audio = topFlag(top, S) ? "present" : "not flagged", agree = (now === "in") === (audio === "not flagged");
    add(agree ? "agrees" : now === "in" ? "would leave out" : "would keep");
    TR.note("shadow", { id: t.id, now, audio, top: top.slice(0, 3).map(x => `${x.style} ${(+x.p).toFixed(2)}`) });
  }
  const ms = Date.now() - t0; TR.add("shadow audio ms", ms); return { ms, listened: n };
}
/* Look up items in parallel against a deadline (audit 12 Dec 2026, REL-01). Whatever has finished when `wait` settles is kept, in
   the items' order; answers that arrive later change nothing. The old code copied results only after every lookup had finished,
   so one slow answer at the cutoff lost all of them. Returns { got: [{ i, t }], absent, failed, late, stopped }. */
async function lookupWithin(items, find, wait, stop) {
  const found = new Array(items.length).fill(null), state = items.map(() => "out"); let frozen = false;
  const all = Promise.all(items.map(async (g, i) => {
    if (stop && stop()) { state[i] = "stopped"; return; }
    try { const t = await find(g, i); if (frozen) return; found[i] = t || null; state[i] = t ? "found" : "absent"; } catch { if (!frozen) state[i] = "failed"; } }));
  await Promise.race([all, wait]); frozen = true;
  const n = k => state.filter(x => x === k).length;
  return { got: found.map((t, i) => (t ? { i, t } : null)).filter(Boolean), absent: n("absent"), failed: n("failed"), late: n("out"), stopped: n("stopped") };
}
/* hard style gate: off-genre artists are skipped; artists with no tags pass only when they came in through a source we trust */
function styleGate(sf, S, trusted) {
  if (!S.info) return !sf.no;
  /* no style to compare with (a crowd-pleaser request with only scenes): known tags can't rule anyone out */
  if (sf.known) { if (sf.no) return false; if (S.strict) return (sf.wm != null ? sf.wm : sf.wf) >= .45; return sf.fit == null || !(sf.fit < .1 && sf.n >= 3); }
  return S.strict ? !!trusted : true;
}
const styleScore = (sf, S) => (!S.info ? .5 : sf.known && sf.fit != null ? sf.fit : S.strict ? .4 : .5);

/* ---------- Classic engine ---------- */
/* Starting points far apart ("ULTIMATE RAGE", "WGSU", "Pégale Papá"; or "phonk, Detroit rap and Monterrey cumbia") make one
   playlist for several moods rather than one blend: each part gets its share of the songs, searched from its own starting
   points, so one world can't crowd out the others or be judged by another's style. Starting points that share a scene, a
   neighbouring scene or an artist stay together. */
/* one sound made of several ("jazz-influenced hip hop", "a fusion of cumbia and rap"): one playlist of songs that carry both, not a split */
const FUSION = /\b(fusion|fusi[oó]n|fused|fusing|fusionad[oa]s?|meets|crossover|infused|influenced|influences?|inspired|tinged|flavou?red|hybrid|h[ií]brid[oa]s?|mash-?ups?|con toques? de|con influencias? de|influenciad[oa]s? por|mezclad[oa]s? con|mixed with|with (?:a )?touch(?:es)? of|que mezcle[n]?|que combine[n]?|combin(?:ing|ed|ando|ad[oa]s?))\b|\w-(?:influenced|infused|tinged|inspired|flavou?red)\b/i;
const isFusion = text => FUSION.test(String(text || ""));
/* two starting songs that sound alike (and, when their lyrics are on file, are about the same things) stay one playlist whatever
   scenes their artists sit in: two heartbreak ballads are one direction even if their artists never share a scene */
/* (swearing and the explicit label don't decide this: a clean and an explicit heartbreak ballad are still one direction) */
const songsAlike = (a, b) => { const D = directionOf([{ t: a, w: 1 }]).filter(d => d.tr.k !== "exp" && d.tr.k !== "th:raw"), r = D.length ? dirFit(b, D) : null; return !!(r && r.cover >= .45 && r.fit >= .75); };
async function partsOf(ctx) {
  const pl0 = ctx.latest(), d0 = pl0.direction || {}, ev0 = Core.evidence(pl0, ctx.getTrack);
  const songs0 = [...new Map(ev0.manual.concat((d0.refs || []).map(ctx.getTrack).filter(Boolean)).map(t => [t.id, t])).values()];
  if (songs0.length >= 2 && songs0.length <= 7) { await Promise.race([featuresFor(songs0, ctx.saveTracks).catch(() => null), Core.sleep(6000)]);
    if (Cat.themesOf) await Promise.race([Promise.all(songs0.map(t => Cat.themesOf(t, true).catch(() => null))), Core.sleep(5000)]); }
  return partsOf0(ctx);
}
function partsOf0(ctx) {
  const pl = ctx.latest(), get = ctx.getTrack, d = pl.direction || {}, f = d.form || {};
  if (isFusion(d.text)) return null;
  const ev = Core.evidence(pl, get); if (ev.manual.length > 8 || ev.rejected.length > 12) return null;
  const songs = [...new Map(ev.manual.concat((d.refs || []).map(get).filter(Boolean)).map(t => [t.id, t])).values()];
  const P1 = { R: { era: f.era || null, dir: { text: d.text || "" }, langs: f.langs || [], crowd: false }, refs: [], ev: { manual: [], rejected: [] } };
  const scOfStyle = st => new Set(st.length ? [...scenesFor(P1, { want: st, broad: [], notS: [], taste: [], strict: true }).keys()] : []);
  const src = [];
  for (const t of songs) src.push({ kind: "song", t, ids: new Set((t.aid || []).slice(0, 3)), sc: new Set((t.aid || []).slice(0, 2).flatMap(id => kbOf(id).filter(handM).map(m => m.key))) });
  for (const a of d.artists || []) src.push({ kind: "artist", a, ids: new Set([a.id]), sc: new Set(kbOf(a.id).filter(handM).map(m => m.key)) });
  for (const k of f.keywords || []) { const st = wantStyles({ keywords: [k] }); src.push({ kind: "style", k, sc: scOfStyle(st), st }); }
  for (const g of (f.genres || []).filter(g => g && g.name)) { const st = wantStyles({ genres: [g] }); src.push({ kind: "genre", g, sc: scOfStyle(st), st }); }
  if (src.length < 2 || src.length > 7 || !src.some(x => x.kind === "song" || x.kind === "style" || x.kind === "artist")) return null;
  const near = (a, b) => { for (const x of a) { if (b.has(x)) return true; const n = (SC && SC.SCENES[x] && SC.SCENES[x].near) || []; if (n.some(y => b.has(y))) return true; } return false; };
  const same = (x, y) => (x.ids && y.ids && [...x.ids].some(i => y.ids.has(i))) || (x.sc.size && y.sc.size && (near(x.sc, y.sc) || near(y.sc, x.sc)))
    || (x.kind === "song" && y.kind === "song" && songsAlike(x.t, y.t) && songsAlike(y.t, x.t))
    || ((x.st || y.st) && (x.st || []).concat(y.st || []).length && (x.st || []).some(a => (y.st || []).some(b => tagSim(a, b) >= .85)));
  const up = src.map((_, i) => i), find = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let i = 0; i < src.length; i++) for (let j = i + 1; j < src.length; j++) if (same(src[i], src[j])) up[find(i)] = find(j);
  /* a genre the reader added alongside a named style ("cumbia" → Cumbia) belongs with that style, not in a part of its own */
  src.forEach((x, i) => { if (x.kind !== "genre") return; const j = src.findIndex((y, k) => k !== i && y.kind === "style" && (y.st || []).some(a => (x.st || []).some(b => tagSim(a, b) >= .7) || tagSim(a, x.g.name) >= .7)); if (j >= 0) up[find(i)] = find(j); });
  const groups = new Map(); src.forEach((x, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(x); });
  const parts = [...groups.values()].filter(g => g.some(x => x.kind !== "genre"));
  if (parts.length < 2 || parts.length > 4) return null;
  return parts.map(g => {
    const scName = (() => { const k = g.flatMap(x => [...x.sc])[0]; return k && SC && SC.SCENES[k] ? SC.SCENES[k].name : null; })();
    const st = g.find(x => x.kind === "style"), so = g.find(x => x.kind === "song"), ar = g.find(x => x.kind === "artist");
    const label = st ? st.k : scName || (so ? `songs like “${so.t.t}”` : ar ? ar.a.name : "");
    return { label, songs: g.filter(x => x.kind === "song").map(x => x.t), artists: g.filter(x => x.kind === "artist").map(x => x.a),
      keywords: g.filter(x => x.kind === "style").map(x => x.k), genres: g.filter(x => x.kind === "genre").map(x => x.g) }; });
}
/* what one part sees: its own starting points; the other parts' songs stay on the playlist (no duplicates) but don't steer it */
function viewOf(pl, w, parts) {
  const mine = new Set(w.songs.map(t => t.id)), theirs = new Set(parts.filter(x => x !== w).flatMap(x => x.songs.map(t => t.id)));
  const rels = {}; for (const k in pl.rels) { const r = pl.rels[k]; rels[k] = theirs.has(k) && !mine.has(k) ? Object.assign({}, r, { origin: "OTHER_PART" }) : r; }
  const d = pl.direction || {}, form = Object.assign({}, d.form || {}, { keywords: w.keywords, genres: w.genres });
  return Object.assign({}, pl, { rels, direction: Object.assign({}, d, { refs: (d.refs || []).filter(id => mine.has(id)), artists: w.artists, form, text: w.keywords.join(", ") }) });
}
async function blendParts(ctx, opt, parts) {
  const say = opt.onProgress || (() => {}), target = opt.target, n = parts.length;
  const share = parts.map((_, i) => Math.floor(target / n) + (i < target % n ? 1 : 0)), got = parts.map(() => 0); let found = 0, checked = 0, errs = [];
  const trace = runTrace(ctx.latest && ctx.latest() ? ctx.latest().id : null, opt.traceKind); let styleCheck = null;
  const ear = { n: 100, rescue: 30 }; /* one listening budget for all parts: they share one audio model */
  say(`${n} different starting points (${parts.map(w => w.label).join(" · ")}): finding songs for each…`);
  const run = (w, i, k) => classicRun(Object.assign({}, ctx, { latest: () => viewOf(ctx.latest(), w, parts) }),
    Object.assign({}, opt, { target: k, part: w.label, trace, ear, onProgress: m => { if (!found) say(m.startsWith("Finding songs") ? m.replace(/\d+\/\d+/, `0/${target}`) : m); },
      onBatch: async l => { const r = await opt.onBatch(l); found += r.added; got[i] += r.added; say(`Finding songs… ${found}/${target} found`); return r; } }))
    .then(r => { checked += (r && r.checked) || 0; if (r && r.reading) readings[i] = r.reading; for (const m of (r && r.moodAside) || []) if (!aside.includes(m)) aside.push(m);
      if (r && r.styleCheck) { const c = styleCheck = styleCheck || { names: r.styleCheck.names, sound: 0, artistSound: 0, artist: 0, none: 0, tags: 0 }; for (const k of ["sound", "artistSound", "artist", "none", "tags"]) c[k] += r.styleCheck[k] || 0; } }, e => { errs.push(e); });
  const readings = parts.map(() => null), aside = [];
  await Promise.all(parts.map((w, i) => run(w, i, share[i])));
  /* a part that couldn't fill its share leaves the room to the parts that could */
  const short = target - found, full = parts.map((w, i) => [w, i]).filter(([, i]) => got[i] >= share[i]);
  if (short > 0 && full.length && !(opt.stopped && opt.stopped())) await Promise.all(full.map(([w, i], j) => run(w, i, Math.floor(short / full.length) + (j < short % full.length ? 1 : 0))));
  if (!found && errs.length === parts.length) throw errs[0];
  trace.done(found, target);
  return { found, checked, styleCheck, moodAside: aside.length ? aside : null, offDeezer: !!(Cat.deezerDown && Cat.deezerDown()), parts: parts.map((w, i) => ({ label: w.label, found: got[i], reading: readings[i] })) };
}
// The public-playlist source often has dozens of equal votes. On a long mix,
// rotate *within* each tie and give each lead one turn before reusing a lead.
// Never promote a weaker vote. See dev/eval/continuation.md.
function crowdOrder(rows, approvals, round = 1) {
  rows.sort((a, b) => b.s - a.s);
  if (approvals <= 40 || round <= 3) return rows.slice(0, 40);
  const picks = [];
  for (let i = 0; i < rows.length && picks.length < 40;) {
    let end = i + 1;
    while (end < rows.length && rows[end].s === rows[i].s) end++;
    if (end === i + 1) picks.push(rows[i]);
    else {
      const counts = new Map(), tiers = [], size = end - i;
      const offset = (round - 3) * 20 % size;
      for (let j = 0; j < size; j++) {
        const row = rows[i + (offset + j) % size];
        const a = primary(row.t) || row.t.id, n = counts.get(a) || 0;
        (tiers[n] ||= []).push(row); counts.set(a, n + 1);
      }
      for (const tier of tiers) {
        for (const row of tier) { picks.push(row); if (picks.length === 40) return picks; }
      }
    }
    i = end;
  }
  return picks;
}
/* one song per title per credited artist: "Corcovado" by Jobim and the Getz/Gilberto recording that credits Jobim are the same song twice */
const songKeys = t => { const b = Core.norm(Core.baseTitle(t.t) || t.t); return String(t.a || "").split(/;\s*/).map(a => Core.norm(a)).filter(Boolean).map(a => b + "|" + a); };
/* the songs this playlist already holds, as songKeys: none of their recordings is suggested again, except a song rejected as the wrong
   version, whose other versions stay possible (the rejected recording itself stays out: Core.findDuplicate) */
function takenKeys(pl, getTrack) { const cut = Core.cutIds(pl);
  return new Set(Object.keys(pl.rels).filter(k => pl.rels[k].state !== "REJECTED" || cut.has(k) || !routesOf(pl.rels[k]).has("version")).map(getTrack).filter(Boolean).flatMap(songKeys)); }
/* one Classic run: from the playlist's starting points to the songs it adds. Classic.generate decides whether the playlist is one run or several parts */
async function classicRun(ctx, opt) {
  const say = opt.onProgress || (() => {}), stop = () => opt.stopped && opt.stopped();
  const TR = opt.trace || runTrace(ctx.latest && ctx.latest() ? ctx.latest().id : null, opt.traceKind);
  /* a ruled-out style ("trap, no reggaetón"): how each added song was checked against it. On the song's own listener tags; only on what's
     known about its artist (its tags, the scene map, or the sound of one of its songs); or not at all. Songs found to be that style aren't added */
  const SE = { sound: 0, artistSound: 0, artist: 0, none: 0, tags: 0 }, recEv = new Map();
  /* shadow mode (off unless asked): songs added and songs left out by the artist reading, listened to after each batch is saved */
  const SH = shadowOn(opt) ? { out: [], q: Promise.resolve(), budget: { n: 12, stop } } : null;
  /* Deezer first: when it doesn't answer, this run finds songs on Apple Music, in ListenBrainz and in the bundled tables instead */
  const offDZ = Cat.deezerReachable ? !(await Cat.deezerReachable()) : false;
  if (offDZ) { TR.add("Deezer unreachable: Apple Music and ListenBrainz instead"); say("Deezer isn't answering: looking on Apple Music and ListenBrainz…"); }
  const P = await buildProfile(Object.assign({ stopped: opt.stopped }, ctx), say); MBQ.n = 0;
  if ((P.moodAside || []).length) TR.add("mood set aside, the songs don't have it: " + P.moodAside.join(", "));
  const S = await styleProfile(P, ctx, say); MBQ.n = 6;
  /* a ruled-out style the song's own sound decides (earDecides): up to 100 songs heard per run part (30 of them songs by artists read as
     the style), about 1.3 s each. An artist read
     as that style no longer rules out its songs before they're heard; byEar: the artist fails only on the ruled-out style */
  const EAR = earDecides(S) && G.Sound ? Object.assign(opt.ear || { n: 100, rescue: 30 }, { stop }) : null, S0 = EAR ? Object.assign({}, S, { notS: S.notS.filter(n => !earCovers(n)) }) : null;
  const byEar = (id, trusted) => !!EAR && styleGate(styleFit(id, S0), S0, trusted);
  if (!P.W.size && !P.pool.length && !S.want.length && !(S.scenes && S.scenes.size)) {
    if (P.fails) throw new Core.OpError("OFFLINE", "Couldn't reach Deezer to look for songs. Check your connection and try again. Nothing changed.");
    throw new Core.OpError("NO_SEEDS", "Add a genre, style, mood, artist or song to this playlist's direction (or approve a few songs) so Classic has a starting point.");
  }
  const target = opt.target; let found = 0, checked = 0, fails = 0;
  const seen = new Set();
  // a playlist found by searching the style itself ("corridos tumbados", "chill lofi") is trusted for artists with no tags
  const kws = [...(P.R.form.keywords || []), ...S.want].map(k => skey(k).replace(/e?s$/, "")).filter(k => k.length >= 3);
  const titleTrust = w => !!w && /playlist/.test(w) && kws.some(k => skey(w).includes(k));
  for (const t of P.pool) if (t._trust == null) t._trust = titleTrust(t._why);
  for (const c of P.W.values()) c.trust = c.tags.has("ref") || c.tags.has("pl") || P.pool.some(t => t._trust && (t.aid || [])[0] === c.id);
  const seedSF = s => (s.sf && s.sf.known ? s.sf.fit : s.trust ? .55 : .3);
  const pos = [...P.W.values()].filter(c => c.w > 0 && styleGate(c.sf || {}, S, c.trust))
    .map(c => Object.assign(c, { ws: c.w * (S.info ? .15 + styleScore(c.sf || {}, S) : 1) * (S.strict && S.scenes && S.scenes.size && !c.tags.has("ref") && !c.tags.has("pl") && !kbOf(c.id).some(m => S.scenes.has(m.key)) ? .4 : 1) })).sort((a, b) => b.ws - a.ws); /* chart and playlist artists outside the map's scenes seed less */
  const seeds = [];
  const sp = pos.length <= 60 ? pos.slice() : pos.slice(0, 30).concat(windowOf(pos.slice(30), 30, P.pl.round || 1));
  if (P.ev.manual.length >= 24) {
    // Related-artist requests used to omit every artist outside the first sixty.
    const leads = new Set(seedSongs(P, 12).map(t => t.aid?.[0]).filter(Boolean));
    for (const id of leads) {
      const c = pos.find(x => x.id === id);
      if (!c) continue;
      seeds.push(c); if (sp.includes(c)) sp.splice(sp.indexOf(c), 1);
      if (seeds.length === 6) break;
    }
  }
  /* a broad taste (many approved artists) gets more, flatter-weighted seeds so one favorite doesn't crowd out the rest */
  const nSeeds = Math.min(20, 12 + Math.floor(pos.filter(c => c.known).length / 15)), flat = pos.filter(c => c.known).length >= 20 ? .5 : 1;
  while (seeds.length < nSeeds && sp.length) { const tot = sp.reduce((s, c) => s + c.ws ** flat, 0); let r = Math.random() * tot, i = 0; for (; i < sp.length; i++) { r -= sp[i].ws ** flat; if (r <= 0) break; } seeds.push(sp.splice(Math.min(i, sp.length - 1), 1)[0]); }
  const base = Math.max(1, ...pos.slice(0, 5).map(c => c.ws));
  const nA = (P.anchors || []).length; /* starting songs to compare candidates with */
  const cand = new Map();
  /* "hidden gems": artists with huge followings count for less (Deezer fans) */
  const gem = fans => (!fans || !P.R.avoidHits ? 1 : P.R.gems ? (fans > 400000 ? 0 : 1 / (1 + fans / 60000)) : 1 / (1 + fans / 1500000) ** .6);
  const addC = (id, name, score, from, via, sfrom, song, fans) => { if (!id || !name || blocked({ a: name, aid: [id], t: "" }, P.R)) return;
    noteName(id, name); if (gem(fans) === 0) return; const c = cand.get(id) || { id, name, score: 0, from: new Set(), via, seedFit: 0, fans }; c.score += score * gem(fans) * (P.doubt.has(Core.norm(name)) ? .4 : 1); if (from) c.from.add(from); if (sfrom != null) c.seedFit = Math.max(c.seedFit, sfrom); if (song && !c.song) c.song = song; cand.set(id, c); };
  const firstName = s => String(s || "").split(/\s+(?:&|feat\.?|ft\.?|x|×|with)\s+|,\s*/i)[0].trim();
  say("Exploring artists near your picks…");
  const relJob = Promise.all(seeds.map(async s => { if (stop()) return; try { (await Deezer.related(s.id, 20)).forEach((a, rank) => addC(a.id, a.name, s.ws * (P.ev.manual.length >= 50 && !S.strict ? .6 : 1) / (1 + rank * .12), s.name, "related", seedSF(s), null, a.fans)); } catch { fails++; } }));
  // listeners' habits (ListenBrainz): artists played alongside the seeds, and songs played alongside the seed songs
  /* first the table built from ListenBrainz's listening data (no requests, so every seed can use it); the live similar-artists
     service only for seeds the table doesn't have. A table entry under the same name but another MusicBrainz ID is someone else */
  const lbJob = Promise.all(seeds.slice(0, 16).map(async (s, i) => { if (stop()) return;
    const known = (ART.get(s.id) || {}).mb, off = Cat.Similar ? await Cat.Similar.of(s.name, i < 8 ? 14 : 6).catch(() => null) : null; /* each name is a Deezer look-up: fewer for later seeds */
    let sim = off && (!known || !off.mbid || off.mbid === known) ? off.similar : null;
    if (!sim) { if (i >= (seeds.length >= 16 ? 8 : 4)) return; const mbid = known || await MusicBrainz.artistMbid(s.name).catch(() => null); if (!mbid) return; sim = await ListenBrainz.similar(mbid, 12).catch(() => []); }
    const max = Math.max(...sim.map(x => x.score), 1e-6);
    await Promise.all(sim.map(async x => { if (stop()) return; try { const a = await idByName(x.name); if (a) addC(a.id, a.name, s.ws * .8 * (x.score / max), s.name, "lb", seedSF(s), null, a.fans); } catch {} }));
  })).catch(() => {});
  /* songs listeners play with the starting songs, kept as songs (not just their artists): the closest thing to "more like this song" */
  // Filter before the per-source and lookup limits. A large playlist can otherwise
  // spend all 28 catalog lookups on songs that cannot be added to the queue.
  const taken = takenKeys(P.pl, ctx.getTrack);
  const unavailable = t => Core.cooling(P.pl, t, true) || songKeys(t).some(k => taken.has(k));
  const tableSeeds = [];
  let vector = null, lookedUp = 0;
  const freshness = t => 1 - .65 * Core.recentExposure(P.pl, t);
  const simSongs = [], simAgg = new Map(), CO = new Map(); /* CO: this run's evidence for each song-level find (0..1), by song id */
  /* one list of songs from each source and starting song; scores are made relative to the list's best, since each source counts
     differently. A song several sources or several starting songs point to adds up */
  const noteSimSong = (x, i, from, src, max) => { const k = Cat.SongTable.key(x.t, x.a) || Core.norm(x.t) + "|" + Core.norm(firstName(x.a) || x.a); const g = simAgg.get(k) || { t: x.t, a: x.a, s: 0, from, src, by: new Map(), per: {} };
    if (src === "table") g.tableId = x.id;
    const v = ((x.score || 0) / (max || 1) || .5) / (1 + i * .06); g.s += v; g.per[src] = (g.per[src] || 0) + v; const fk = from.id || from.t; const b = g.by.get(fk) || { from, srcs: new Set() }; b.srcs.add(src); g.by.set(fk, b); simAgg.set(k, g); };
  const noteList = (sim, from, src, n = 20) => { const l = [];
    for (const t of sim) { if (!unavailable(t)) l.push(t); if (l.length === n) break; }
    const mx = Math.max(...l.map(x => x.score || 0), 1e-9); l.forEach((x, i) => noteSimSong(x, i, from, src, mx)); };
  /* each costs one Deezer search, so only the best 28; found songs keep the lookup order (not the order answers arrive in) */
  /* details are fetched later, only for the songs that get picked; whatever is found by the cutoff is kept (lookupWithin) */
  /* each source's sums over its best, then weighted (development half of the continuation benchmark, Dec 2026: other people's
     playlists .45, the song table .4, ListenBrainz and Last.fm .15 each; the song table alone ranked as before when it's the only one) */
  const fusedOf = () => { const SW0 = { crowd: .45, table: .4, lb: .15, lfm: .15 }, mx = {}; for (const g of simAgg.values()) for (const [k, v] of Object.entries(g.per)) mx[k] = Math.max(mx[k] || 0, v);
    for (const g of simAgg.values()) g.s = Object.entries(g.per).reduce((u, [k, v]) => u + (SW0[k] || .15) * v / (mx[k] || 1), 0); };
  const resolveSimSongs = async () => {
    const refined = Context?.refine([...simAgg.values()], tableSeeds, vector);
    if (refined) TR.add("song context: seeds", tableSeeds.length);
    fusedOf();
    for (const g of simAgg.values()) if (!g.crowd) g.s *= freshness(g);
    const all = [...simAgg.values()].sort((a, b) => b.s - a.s), best = all.length ? all[0].s : 1;
    /* songs from other people's playlists come with their catalog entry: only the rest are looked up (28 at most, as before) */
    const needs = all.filter(g => !g.track && !blocked(g, P.R));
    const top = refined ? Context.shortlist(needs, primary) : needs.slice(0, 28), keep = new Map();
    const budget = { left: 4, offDZ };
    const r = await lookupWithin(top, g => findSong(g, budget, stop), Core.sleep(offDZ ? 15000 : 8000), stop);
    budget.left = 0;
    for (const { i, t } of r.got) keep.set(top[i], t);
    lookedUp = top.length;
    TR.add("song lookups: requested", lookedUp);
    for (const g of all) {
      if (simSongs.length >= 60) break;
      const t = g.track || keep.get(g);
      if (!t || unavailable(t) || simSongs.some(u => u.id === t.id)) continue;
      t._why = g.crowd ? crowdWhy(g) : simWhy(g); t._trust = true; t._lead = true; CO.set(t.id, g.s / best); simSongs.push(t); }
    TR.add("song lookups: found", r.got.length); if (r.late) TR.add("song lookups: still out at the cutoff", r.late); if (r.failed) TR.add("song lookups: failed", r.failed); };
  /* the built-in song table (no requests besides two small files per song): the songs the starting songs' listeners love most */
  const tableJob = (async () => {
    const songs = seedSongs(P, 12); if (!songs.length || stop()) return;
    await Promise.all(songs.map(async t => {
      const r = await Cat.SongTable.of(t.t, t.a).catch(() => null);
      if (!r?.similar?.length || stop()) return;
      if (Number.isInteger(r.id)) tableSeeds.push(r.id);
      noteList(r.similar, t, "table", 40);
    }));
    // The independent continuation trial supports short seed sets. Preserve
    // established playlists' table weights. Stay inside the source deadline.
    if (Context && P.ev.manual.length + P.refs.length <= 12 && tableSeeds.length >= 2 && !stop())
      vector = await Promise.race([Context.load(Cat.SONG_V), Core.sleep(1200).then(() => null)]);
  })().catch(stepFailed("song table"));
  /* other people's playlists (compendium O02, Dec 2026): Deezer's public playlists found by this playlist's name or a short description,
     each counted by how many of the starting and approved songs (and their artists) it holds; a song many of them hold is what people
     actually add to a playlist like this. The neighbourhood method of the 2018 playlist-continuation challenge (rn5l/rsc18: playlists
     that share songs vote for their other songs, title matches for the rest), on what Deezer's search returns. Development half of a
     continuation benchmark (110 public playlists, title and first 3 songs, copies of each left out): its first 20 songs held 13.6% of
     the songs people actually added, the song table's 9.4%, ListenBrainz's 4.8%; with both, 14.9% */
  const crowdQ = crowdQueries(ctx.latest(), P);
  const crowdJob = (async () => {
    if (!crowdQ.length || P.R.gems || P.R.avoidHits || stop()) return; /* its songs lean popular: not for hidden gems */
    const res = await Promise.all(crowdQ.map(q => Deezer.playlists(q, 50).catch(() => [])));
    const lists = [], ids = new Set(); for (let i = 0; i < 50 && lists.length < 30; i++) for (const L of res) { const l = L[i]; if (l && l.n >= 10 && !ids.has(l.id) && lists.length < 30) { ids.add(l.id); lists.push(l); } }
    if (!lists.length || stop()) return; say("Looking at other people's playlists like this one…");
    const trs = await Promise.all(lists.map(l => Deezer.playlistTracks(l.id, 100).catch(() => [])));
    const own = seedSongs(P, 40), sk = new Set(own.flatMap(t => songKeys(t))), sid = new Set(own.map(t => t.id)), sa = new Set(own.map(t => (t.aid || [])[0]).filter(Boolean));
    const agg = new Map();
    trs.forEach((tr, li) => { const ks = tr.map(t => songKeys(t)[0] || String(t.id)), shS = tr.filter((t, j) => sid.has(t.id) || sk.has(ks[j])).length, shA = new Set(tr.map(t => (t.aid || [])[0]).filter(a => sa.has(a))).size;
      const w = 1 + 7 * shS / Math.sqrt(Math.max(1, own.length)) + 3.5 * shA / Math.sqrt(Math.max(1, sa.size)), once = new Set();
      tr.forEach((t, j) => { const k = ks[j]; if (once.has(k) || sid.has(t.id) || sk.has(k) || unavailable(t) || blocked(t, P.R)) return; once.add(k); const g = agg.get(k) || { t, s: 0, n: 0, shared: 0 }; g.s += w; g.n++; if (shS) g.shared++; agg.set(k, g); }); });
    for (const g of agg.values()) g.s *= freshness(g.t);
    const top = crowdOrder([...agg.values()], P.ev.manual.length, P.pl.round), mx = top.length ? top[0].s : 1;
    top.forEach((c, i) => { const k = Cat.SongTable.key(c.t.t, c.t.a) || Core.norm(c.t.t) + "|" + Core.norm(firstName(c.t.a) || c.t.a);
      const g = simAgg.get(k) || { t: c.t.t, a: c.t.a, s: 0, from: { t: crowdQ[0] }, src: "crowd", by: new Map(), per: {} };
      g.per.crowd = (g.per.crowd || 0) + c.s / mx; g.track = g.track || c.t; g.crowd = { n: c.n, shared: c.shared }; simAgg.set(k, g); });
    TR.add("other playlists: read", lists.length); TR.add("other playlists: songs kept", top.length);
  })().catch(stepFailed("other playlists"));
  const recJob = (async () => {
    const songs = seedSongs(P, 6); if (!songs.length || stop()) return;
    const m = await Cat.LB.lookup(songs); const agg = new Map();
    await Promise.all(songs.map(async t => { const v = m.get(t.id); if (!v) return; const sim = await Cat.LB.similar(v.rec, Cat.LB.ALG[1]);
      noteList(sim, t, "lb");
      sim.slice(0, 30).forEach((x, i) => { const n = firstName(x.a); if (!n || nameOk(n, Core.firstArtist(t.a))) return; const g = agg.get(n) || { n, s: 0, from: t }; g.s += 1 / (1 + i * .08); agg.set(n, g); }); }));
    const top = [...agg.values()].sort((a, b) => b.s - a.s).slice(0, 14);
    await Promise.all(top.map(async g => { if (stop()) return; try { const a = await idByName(g.n, 300); if (a) addC(a.id, a.name, base * .5 * g.s / top[0].s, Core.firstArtist(g.from.a), "lbrec", .45, g.from.t, a.fans); } catch {} }));
  })().catch(stepFailed("ListenBrainz song"));
  /* Last.fm (only with the user's key): artists its listeners play alongside the starting artists, and alongside the starting songs */
  const lfmJob = (async () => { const LF = Cat.LastFm; if (!LF || !LF.key() || stop()) return;
    await Promise.all(seeds.slice(0, seeds.length >= 16 ? 8 : 5).map(async (s, i) => { if (stop()) return; const sim = await LF.similarArtists(s.name, i < 4 ? 15 : 8).catch(() => []); const max = Math.max(...sim.map(x => x.score), 1e-6);
      await Promise.all(sim.map(async x => { if (stop()) return; try { const a = await idByName(x.name); if (a) addC(a.id, a.name, s.ws * .7 * (x.score / max), s.name, "lfm", seedSF(s), null, a.fans); } catch {} })); }));
    const songs = seedSongs(P, 4); const agg = new Map();
    await Promise.all(songs.map(async t => { if (stop()) return; const sim = await LF.similarTracks(t.t, Core.firstArtist(t.a), 30).catch(() => []);
      noteList(sim, t, "lfm");
      sim.forEach((x, i) => { const n = firstName(x.a); if (!n || nameOk(n, Core.firstArtist(t.a))) return; const g = agg.get(n) || { n, s: 0, from: t }; g.s += (x.score || .5) / (1 + i * .05); agg.set(n, g); }); }));
    const top = [...agg.values()].sort((a, b) => b.s - a.s).slice(0, 12);
    await Promise.all(top.map(async g => { if (stop()) return; try { const a = await idByName(g.n, 300); if (a) addC(a.id, a.name, base * .45 * g.s / top[0].s, Core.firstArtist(g.from.a), "lfmrec", .45, g.from.t, a.fans); } catch {} }));
  })().catch(stepFailed("Last.fm"));
  // the style itself: songs carrying the requested genre tag on ListenBrainz → their artists (a deep-cuts window when hits are unwanted)
  /* no style named but a mood is: listeners' own mood tags on ListenBrainz ("sad", "melancholic") find songs that really have that mood */
  const MOOD_TAGS = { Sad: ["sad", "melancholic"], Chill: ["chill", "chillout"], Romantic: ["love songs", "ballad"], Dark: ["dark"], "Feel-good": ["happy", "feel good"], Hype: ["energetic"], Sensual: ["sensual", "sexy"], Workout: ["energetic"], Focus: ["instrumental", "study"] };
  const moodTags = S.want.length || P.R.crowd ? [] : [...new Set((P.R.form.moods || []).flatMap(m => MOOD_TAGS[m] || []))].slice(0, 3);
  const tagJob = (async () => {
    if ((!S.want.length && !moodTags.length) || stop()) return; say(`Looking up ${(S.want.length ? S.want : moodTags).slice(0, 2).join(" and ")} artists…`);
    const pop = P.R.avoidHits ? [0, 55] : P.R.preferHits ? [60, 100] : [15, 100]; const tags = S.want.length ? S.want.filter(t => t !== "chillhop" && t !== "jazz hop").slice(0, 3) : moodTags;
    const res = await Promise.all(tags.map(tg => Cat.LB.byTag([tg], { popBegin: pop[0], popEnd: pop[1], count: 60 })));
    const recTag = new Map(); res.forEach((r, i) => r.forEach(x => { if (!recTag.has(x.rec)) recTag.set(x.rec, tags[i]); }));
    const meta = await Cat.LB.meta([...recTag.keys()].slice(0, 150)); const cnt = new Map();
    for (const v of meta.values()) { if (!v.a || (P.R.era && v.y && (v.y < P.R.era[0] - 1 || v.y > P.R.era[1] + 1))) continue; const n = firstName(v.a); if (!n) continue; const g = cnt.get(n) || { k: 0, tag: recTag.get(v.rec) }; g.k++; cnt.set(n, g); }
    /* the best-represented artists of each named style, so every style gets its own candidates */
    const top = []; for (const tg of tags) top.push(...[...cnt].filter(([, g]) => g.tag === tg).sort((a, b) => b[1].k - a[1].k).slice(0, Math.ceil(16 / tags.length)));
    const mx = Math.max(1, ...top.map(x => x[1].k));
    await Promise.all(top.map(async ([n, g]) => { if (stop()) return; try { const a = await idByName(n, 300); if (a) addC(a.id, a.name, base * (.45 + .55 * g.k / mx), g.tag, "tag", .6, null, a.fans); } catch {} }));
  })().catch(() => {});
  /* the scene map: the artists who define (core) or carry (next) each scene this playlist is about */
  const kbJob = (async () => {
    if (!S.scenes || !S.scenes.size) return; const gemsK = P.R.gems, seenK = new Set();
    const kbLong = !S.strict && P.ev.manual.length >= 50; /* a long approval history outranks the map */
    for (const [key, w] of S.scenes) { const sc = SC.SCENES[key]; if (!sc) continue;
      const tiers = [["core", sc.core, gemsK ? .35 : P.R.avoidHits ? .85 : 1.1, 14], ["next", sc.next, gemsK ? 1.1 : .85, 14], ["wide", sc.wide || [], gemsK ? .9 : P.R.avoidHits ? .7 : .5, 10]];
      for (const [tier, list, tw, k] of tiers) for (const x of shuffle(list.slice()).slice(0, k)) { const e = Array.isArray(x) ? x : SIDS[x], n = Array.isArray(x) ? x[2] : x; if (!e || seenK.has(e[0])) continue; seenK.add(e[0]); noteName(e[0], n);
        addC(e[0], n, base * w * tw * (kbLong ? .45 : 1), sc.name, "kb", 1, null, e[1]); const c = cand.get(e[0]); if (c) { c.via = c.via === "ref" ? "ref" : "kb"; c.kb = c.kb || { scene: sc.name, tier }; } } }
  })();
  const radio = [];
  const own = pos.filter(c => c.tags.has("ref") || c.tags.has("pl"));
  /* an artist's Deezer radio is about the artist, not the song you picked: its songs get no free pass and must sound like your songs to get in */
  const radioJob = Promise.all((own.length ? own : pos).slice(0, 3).map(async s => { if (stop()) return; try { const tr = await Deezer.radio(s.id, nA ? 15 : 25); tr.forEach(t => { t._why = `On ${s.name}'s Deezer radio`; t._trust = !nA && !S.strict && seedSF(s) >= .5; }); /* (a playlist described in words keeps the old pass) */ radio.push(...tr); } catch {} }));
  /* every source runs at once; after 12 s the run goes ahead with what has come in (later answers are skipped) */
  await Promise.race([Promise.all([relJob, lbJob, tableJob, crowdJob, recJob, lfmJob, tagJob, radioJob, kbJob]), new Promise(r => setTimeout(r, 12000))]); /* a source still running after 12 s is left behind */
  if (simAgg.size && !stop()) await resolveSimSongs();
  if (P.R.gems && !stop()) { /* lesser-known artists cluster together: one more hop from the smallest in-style names */
    const small = [...cand.values()].filter(c => c.fans && c.fans < 150000 && c.via !== "lbrec" && c.via !== "lfmrec" && styleGate(styleFit(c.id, S), S, true)).sort((a, b) => b.score - a.score).slice(0, 10);
    await Promise.all(small.map(async s => { try { (await Deezer.related(s.id, 20)).forEach((a, rank) => addC(a.id, a.name, s.score * .8 / (1 + rank * .12), s.name, "related", Math.max(.5, s.seedFit), null, a.fans)); } catch {} })); }
  for (const c of pos) if (c.tags.has("ref") && !c.known) { addC(c.id, c.name, Math.max(c.w, base) * 1.2, null, "ref", 1); const cc = cand.get(c.id); if (cc) cc.via = "ref"; }
  radio.forEach(t => (t._lead = true));
  const pool = []; const pseen = new Set(); for (const t of simSongs.concat(radio, P.pool)) { if (pseen.has(t.id) || blocked(t, P.R) || Core.cooling(P.pl, t, true)) continue; pseen.add(t.id); pool.push(t); }
  const SRC = new Map(); P.pool.forEach(t => SRC.set(t.id, "lists and charts")); radio.forEach(t => SRC.set(t.id, "radio")); simSongs.forEach(t => SRC.set(t.id, "song-level"));
  TR.note("sources", { artists: [...cand.values()].reduce((o, c) => (o[c.via || "other"] = (o[c.via || "other"] || 0) + 1, o), {}), songLevelFound: simAgg.size, songLevelLookedUp: lookedUp,
    songLevelResolved: simSongs.length, crowdQueries: crowdQ.length, radio: radio.length, playlistPool: P.pool.length, poolAfterBlocks: pool.length });
  /* a playlist with a long approval history leans more on the artists already approved there */
  const broadTaste = !S.strict && P.ev.manual.length >= 50;
  const mixNew = P.pat.similar >= 2 ? .9 : broadTaste ? .6 : .75;
  const fresh = [...cand.values()].filter(c => !P.W.has(c.id) || !P.W.get(c.id).known).map(c => Object.assign(c, { r: c.score * (1 + .25 * (c.from.size - 1)) * (.7 + .6 * Math.random()) })).sort((a, b) => b.r - a.r);
  const known = pos.filter(c => c.known).map(c => ({ id: c.id, name: c.name, score: c.w * .5, from: new Set(), via: "known", seedFit: 1, r: Math.sqrt(c.w) * Math.random() })).sort((a, b) => b.r - a.r);
  // Let comparably ranked artists take turns at the front of the lookup queue.
  // Keep the strongest match at the head and the final track checks unchanged.
  if (P.ev.manual.length >= 24) {
    for (const group of [fresh, known]) {
      const size = Math.min(36, group.length) - 1;
      if (size < 6) continue;
      const offset = (Math.max(0, (P.pl.round || 1) - 1) * 6) % size;
      const head = group.splice(1, size);
      group.splice(1, 0, ...head.slice(offset), ...head.slice(0, offset));
    }
  }
  const order = []; let fi = 0, ki = 0;
  while (order.length < 140 && (fi < fresh.length || ki < known.length)) { if ((Math.random() < mixNew && fi < fresh.length) || ki >= known.length) order.push(fresh[fi++]); else order.push(known[ki++]); }
  /* several named styles ("afrobeats and amapiano"): candidates take turns by style, so the better-connected style can't fill the playlist before the other is reached */
  if (S.balance) { const byName = new Map(Object.values(SC ? SC.SCENES : {}).map(x => [x.name, x]));
    const wiC = c => { if (c.via === "kb" && c.kb) { const sc = byName.get(c.kb.scene); if (sc) { let bi = -1, bv = .84; S.want.forEach((p, i) => { const v = Math.max(...sc.tags.map(t => tagSim(p, t))); if (v > bv) { bv = v; bi = i; } }); if (bi >= 0) return bi; } }
      if (c.via === "tag") { const i = S.want.indexOf([...c.from][0]); if (i >= 0) return i; }
      const a = ART.get(c.id), V = (a && a.v) || kbVec(c.id); if (V) { let bi = -1, bv = .5; S.want.forEach((p, i) => { const v = bestIn(p, V); if (v > bv + .05) { bv = v; bi = i; } }); return bi; } return -1; };
    const qs = S.want.map(() => []), rest = []; order.forEach(c => { const i = wiC(c); (i >= 0 ? qs[i] : rest).push(c); });
    const out = []; while (qs.some(q => q.length) || rest.length) { for (const q of qs) if (q.length) out.push(q.shift()); if (rest.length) out.push(rest.shift()); }
    order.splice(0, order.length, ...out); }
  /* the artists the user named go first, so each of them is represented */
  for (let i = order.length - 1, moved = 0; i >= 0 && moved < 8; i--) if (order[i].via === "ref") { const [c] = order.splice(i, 1); order.unshift(c); moved++; }
  /* songs listeners play with yours, then the artists' radios, go first; the rest of the pool is shuffled */
  /* songs people play or list with yours, strongest evidence first, then the artists' radios */
  const cpool = pool.filter(t => t._lead && CO.has(t.id)).sort((a, b) => CO.get(b.id) - CO.get(a.id)), rpool = pool.filter(t => t._lead && !CO.has(t.id)), opool = shuffle(pool.filter(t => !t._lead));
  // A page admits six recordings (three per part). With a stride of
  // twelve we used to drop the next six without ever checking them.
  const pg = [], pageSize = opt.part && target <= 12 ? 3 : 6;
  for (let i = 0; i < cpool.length; i += pageSize) pg.push({ pool: true, co: true, tracks: cpool.slice(i, i + pageSize) });
  for (let i = 0; i < rpool.length; i += 12) pg.push({ pool: true, tracks: rpool.slice(i, i + 12) }); for (let i = 0; i < Math.min(opool.length, 240); i += 12) pg.push({ pool: true, tracks: opool.slice(i, i + 12) });
  /* song-level evidence first: every page of songs people play or list with yours is tried before the artists' songs (the radios'
     pages keep their places among the artists) */
  const cpg = pg.filter(g => g.co), opg = pg.filter(g => !g.co); opg.forEach((g, i) => order.splice(Math.min(order.length, i * 3 + (i ? 1 : 0)), 0, g));
  let at = 0; while (at < order.length && order[at].via === "ref") at++; order.splice(at, 0, ...cpg); /* (after the artists the user named, who stay first) */
  const maxScore = Math.max(1, ...fresh.map(c => c.score), ...known.map(c => c.score));
  const trustedC = c => ["ref", "known", "tag", "kb"].includes(c.via) || c.seedFit >= .5 || (c.from.size >= 2 && c.seedFit >= .3);
  // per-artist counts in this playlist (approved + pending) to avoid narrow loops (QUAL-006)
  const latest = ctx.latest(); const inPl = new Map(); const runKeys = takenKeys(latest, ctx.getTrack);
  /* per-artist room: pending recommendations count fully; approved songs only beyond a fair share of a big playlist */
  const nAp = Core.idsIn(latest, "APPROVED").length, apShare = Math.max(4, Math.ceil(.08 * nAp)); const apCount = new Map();
  for (const k in latest.rels) { const r = latest.rels[k]; if (r.state === "REJECTED") continue; const t = ctx.getTrack(k); if (!t) continue; const a = primary(t);
    if (r.state === "APPROVED") apCount.set(a, (apCount.get(a) || 0) + 1); else inPl.set(a, (inPl.get(a) || 0) + 1); }
  for (const [a, n] of apCount) inPl.set(a, (inPl.get(a) || 0) + Math.max(0, n - apShare + 4));
  const small = opt.part && target <= 12; /* a part of a larger playlist: one artist shouldn't take a third of it */
  const plCap = P.pat.repetition ? 2 : 4, capNew = P.pat.repetition || small ? 1 : 2, capKnown = P.pat.repetition ? 0 : broadTaste ? 2 : 1, capRef = P.pat.repetition ? 1 : small ? 1 : (P.R.dir.artists || []).length >= 3 ? 2 : 3; /* three or more named artists: two songs each leaves room for the rest of the scene */
  const refIds = new Set(pos.filter(c => c.tags.has("ref")).map(c => c.id)); const isRef = t => refIds.has((t.aid || [])[0]);
  const capOf = t => (isRef(t) ? capRef : capNew);
  const needLang = P.R.langs.length || P.R.notLangs.length || P.R.instrumental; const SW = S.strict ? 1.4 : S.info ? (broadTaste ? 1.2 : .8) : 0;
  const WC = []; const wantIdx = t => { const a = ART.get((t.aid || [])[0]); if (!a || !a.v || !S.balance) return -1; let bi = -1, bv = .5; S.want.forEach((p, i) => { const v = bestIn(p, a.v); if (v > bv + .05) { bv = v; bi = i; } }); return bi; };
  /* era requests: catalog dates are often a reissue's; artists who started long before the era get their song's first release checked on MusicBrainz */
  let eraBudget = 12;
  /* the year a song first came out, from ListenBrainz: Deezer often gives a compilation's or remaster's year ("Can I Kick It?", 1990, filed as 2003)
     and sometimes one that's too early ("Ni**as in Paris", 2011, filed as 2000). ListenBrainz matched the song by title and artist. */
  const firstYears = async list => { const maybe = list.filter(x => x.t.y && !x.t.firstY); if (!maybe.length) return;
    try { const m = await Cat.LB.lookup(maybe.map(x => x.t)); const meta = await Cat.LB.meta([...m.values()].map(v => v.rec));
      for (const x of maybe) { const v = m.get(x.t.id), md = v && meta.get(v.rec); if (!md || !md.first) continue; x.t.firstY = md.first;
        if (md.first < x.t.y || (md.first > x.t.y && md.first - x.t.y <= 40)) x.t.y = md.first; } } catch {} };
  const eraCheck = async list => { await stylesFor(list.map(x => x.t)); const era = P.R.era; await firstYears(list);
    await Promise.all(list.map(async x => { const a = ART.get((x.t.aid || [])[0]) || {};
      /* ListenBrainz's "begin" is a birth year for a person and a founding year for a group: careers start about 20 years after birth */
      const start = a.by ? a.by + (a.type === "Person" ? 20 : 0) : null, v = eraVerdict(x.t, start, era, eraBudget > 0);
      if (v === "out") { x.eraOut = true; return; } if (v !== "check") return;
      eraBudget--; const y = await MusicBrainz.firstYear(x.t.t, x.t.a).catch(() => null);
      if (y) { const first = x.t.y ? Math.min(y, x.t.y) : y; x.t.y = first; if (first < era[0] || first > era[1]) x.eraOut = true; } else if (eraVerdict(x.t, start, era, false) === "out") x.eraOut = true; })); };
  const alang = new Map(); const noteLang = t => { const L = t && t.lang; if (!L || L.src !== "lyrics" || !L.main) return; const a = primary(t); const c = alang.get(a) || { n: 0, by: {} }; c.n++; c.by[L.main] = (c.by[L.main] || 0) + 1; const [m, k] = Object.entries(c.by).sort((u, v) => v[1] - u[1])[0]; c.main = m; c.top = k; alang.set(a, c); };
  Object.keys(latest.rels).forEach(k => noteLang(ctx.getTrack(k)));
  /* how much closeness to the starting songs counts: most with a handful of them (a new playlist), less once a long history sets the taste */
  const SSW = ssWeight(P, broadTaste);
  if (typeof process !== "undefined" && process.env && process.env.DIRLOG) console.log("DIR", JSON.stringify(P.dirWords), JSON.stringify((P.dir || []).map(d => [d.tr.k, +d.mu.toFixed(2), +d.agree.toFixed(2), +d.cov.toFixed(2), d.n])));
  const thOn = (P.anchors || []).some(a => a.th), thSharp = (P.anchors || []).some(a => sharpTh(a.th)); let thBudget = thSharp ? 36 : 24;
  /* what the starting songs agree on that's known before anything else: raw or clean (+1 all explicit, -1 all clean), and the lyrics' language */
  const AT = (P.anchors || []).map(a => P.ev.manual.concat(P.refs).find(t => t.id === a.id)).filter(Boolean);
  const rawLean = AT.length && AT.every(t => xp(t) === "explicit") ? 1 : AT.length && AT.every(t => xp(t) && xp(t) !== "explicit") ? -1 : 0;
  const langLean = (() => { const L = AT.map(t => t.lang && t.lang.src === "lyrics" ? t.lang.main : null).filter(Boolean); return L.length && L.every(x => x === L[0]) ? L[0] : null; })();
  /* starting from a few songs, the songs lead: how strongly an artist is linked (and where the scene map puts them) counts for less */
  /* with starting songs to compare against, links between artists (related artists, a scene's names) weigh little: on a million real
     playlists, picks found through related artists' best-known songs recovered about half as many of the songs people actually added as
     picks found through songs that share playlists, and mostly repeated the starting songs' own artists */
  const AW = SSW >= 1.6 ? .3 : broadTaste ? .45 : .7, KW = SSW >= 1.6 ? .35 : 1;
  let buf = [], inflight = null;
  const topLocal = S.scenes && S.scenes.size ? (() => { const [k, w] = [...S.scenes].sort((a, b) => b[1] - a[1])[0]; const tot = [...S.scenes.values()].reduce((a, b) => a + b, 0); return LOCAL[k] && w >= .45 * tot ? k : null; })() : null;
  const txtLang = inSpanish(P.R.dir.text) ? "es" : "en";
  const seedLangs = new Set(P.ev.manual.concat(P.refs).map(t => sceneLang((t.aid || [])[0])).concat((P.R.dir.artists || []).map(a => sceneLang(a.id))).filter(Boolean));
  const flush = async (last) => {
    if (!buf.length) return; const b = buf; buf = []; TR.add("entered checks", b.length);
    say(`Checking energy, mood${needLang ? " and language" : ""}… ${found}/${target} found`);
    /* languages are only waited for when the direction has language rules; otherwise they fill in afterwards */
    /* everything a song can be checked on, asked at once: sound (ReccoBeats, or the preview), first release year, and when there are
       starting songs to compare with, its listener tags (ListenBrainz; Last.fm with a key) and its Spotify match when connected */
    await Promise.all([featuresFor(b.map(x => x.t), ctx.saveTracks), P.R.era ? eraCheck(b) : firstYears(b),
      nA ? Promise.race([songTagsFor(b.map(x => x.t), { lastfm: 4 }), Core.sleep(6000)]) : null,
      nA && Cat.Spotify && Cat.Spotify.ready() ? Promise.race([Cat.Spotify.matchAll(b.map(x => x.t)), Core.sleep(6000)]).catch(() => null) : null]);
    if (b.some(x => x.t.isrc && !x.t.f)) await featuresFor(b.map(x => x.t), ctx.saveTracks); /* an ISRC Spotify just supplied: its sound data too */
    if (P.R.era) { const inEra = b.filter(x => !x.eraOut); TR.add("drop:era", b.length - inEra.length); b.length = 0; inEra.forEach(x => b.push(x)); if (!b.length) return; }
    /* the starting songs have lyrics that say something (flirty, heartbroken, flexing…): the candidates closest in sound get their lyrics read too */
    /* (lyrics come one or two a second: at most 6 per batch and 24 per run, and a batch waits at most 5 s; songs read before are instant) */
    if (thOn && Cat.themesOf && thBudget > 0) { const pre = b.filter(x => x.t.th === undefined).map(x => ({ x, s: (songSim(x.t, P) ?? .5) + .3 * (x.as / maxScore) })).sort((u, v) => v.s - u.s);
      const n = Math.min(pre.length, thBudget, thSharp ? 8 : 6, Math.ceil(Math.max(1, target - found) * 1.2) + 1); thBudget -= n;
      await Promise.race([Promise.all(pre.slice(0, n).map(o => Cat.themesOf(o.x.t, false).catch(() => null))), Core.sleep(5000)]); }
    if (needLang) { /* lyrics look-ups are the slow part: only for the songs that could make the cut */
      const pre = b.map(x => ({ x, s: fitOf(x.t, P).fit - penalty(x.t, P) - rejPenalty(x.t, P) + .5 * (x.as / maxScore) + (isRef(x.t) ? .3 : 0) })).sort((u, v) => v.s - u.s);
      const keepN = Math.min(b.length, Math.ceil(Math.max(1, target - found) * 1.5) + 2); TR.add("drop:ranked too low for a language check", b.length - keepN); b.length = 0; pre.slice(0, keepN).forEach(o => b.push(o.x));
      /* an artist with 2+ songs already confirmed in one language: their other songs are taken to be in it too */
      for (const x of b) { if (x.t.lang) continue; const c = alang.get(primary(x.t)); if (c && c.n >= 2 && c.n === c.top) x.t.lang = { main: c.main, langs: [c.main], src: "artist" }; }
      /* the artist's country and the title agree on a language the request allows (a Puerto Rican artist, a Spanish title):
         no lyrics look-up needed. Songs with missing or conflicting clues still get checked. */
      for (const x of b) { if (x.t.lang) continue; const al = areaLang(x.t), tg = Cat.guessLang(x.t.t);
        if (al && tg === al && (!P.R.langs.length || P.R.langs.includes(al)) && !P.R.notLangs.includes(al)) x.t.lang = { main: al, langs: [al], src: "artist" }; }
      await langsFor(b.map(x => x.t), ctx.saveTracks, true).catch(() => {}); await artistLangs(b.map(x => x.t), P.R, P.alyBudget).catch(() => {}); b.forEach(x => noteLang(x.t));
    } else langsFor(b.map(x => x.t), ctx.saveTracks, false).catch(() => {}); /* fills in afterwards */
    /* last word on style: whatever path a song came by, an off-style lead artist doesn't get in */
    if (S.strict) { const unk = b.filter(x => !(ART.get((x.t.aid || [])[0]) || {}).v); if (unk.length) { MBQ.n = Math.max(MBQ.n, Math.min(4, unk.length)); await stylesFor(unk.map(x => x.t), { retry: true }); } }
    const styleOk = x => { const r = recEv.get(x.t.id); return r && r.audio && !r.present ? styleOkAt(x.t, S0) : styleOkAt(x.t, S); };
    for (const x of b) { const f = x.t.f; TR.add(!f || f.none ? "sound:none" : f.est ? "sound:estimated" : "sound:measured"); TR.add(x.t.th ? "lyrics:read" : x.t.th === null ? "lyrics:none" : "lyrics:unasked"); }
    const sc = b.filter(x => { if (x.eraOut) { TR.add("drop:era"); return false; } if (!styleOk(x)) { const heardClear = (recEv.get(x.t.id) || {}).audio && !(recEv.get(x.t.id) || {}).present, no = !heardClear && styleFit((x.t.aid || [])[0], S).no; TR.add(no ? "drop:ruled-out style" : "drop:style"); if (no && SH) SH.out.push(x.t); return false; } const why = eligible(x.t, P.R, ctx.getTrack); if (why) { TR.add("drop:" + why); return false; } return true; }).map(x => { const { fit, known, asked, est } = fitOf(x.t, P); const { pen, rp, ok: penOk } = penalties(x.t, P);
      const negP = P.doubt.has(primary(x.t)) ? .5 : 0;
      const elsewhere = !S.strict && !broadTaste && S.scenes && S.scenes.size >= 1 && (() => { const m = kbOf((x.t.aid || [])[0]).filter(handM); return m.length && !m.some(y => S.scenes.has(y.key)); })() ? .45 : 0;
      /* an artist from a scene sung in another language (French rap on a plain "hip hop" request) when nothing in the request points there */
      const away = !P.R.langs.length && S.scenes && (() => { const L = sceneLang((x.t.aid || [])[0]); if (!L || L === "en" || L === txtLang) return false; for (const k of S.scenes.keys()) if (SCENE_LANG[k] === L) return false; return !seedLangs.has(L); })() ? .6 : 0;
      /* a local scene leads (Detroit street rap, Monterrey cumbia): artists the map places only in other scenes (Atlanta trap off a Detroit rapper's radio) rank lower */
      /* (artists the map doesn't place: by where MusicBrainz says they're from, when it knows) */
      const local = topLocal ? (() => { const id = (x.t.aid || [])[0], m = kbOf(id).filter(handM); if (m.length) return m.some(y => y.key === topLocal) ? 0 : .35;
        const ar = (ART.get(id) || {}).area, re = LOCAL[topLocal]; return ar && re ? (re.test(ar) ? -.15 : .35) : 0; })() : 0;
      /* hidden gems: Deezer's play counts undercount whole scenes (K-pop), so the scene's defining names and artists with a million-plus fans rank lower too */
      const gemsP = P.R.gems ? (() => { const id = (x.t.aid || [])[0]; const core = kbOf(id).some(m => m.tier === "core"); const e = NAMES.has(id) ? sidOf(SC ? SC.norm(NAMES.get(id)) : Core.norm(NAMES.get(id))) : null; return (core ? .45 : 0) + (e && e[1] > 700000 ? .45 : 0) + (e && e[1] > 2000000 ? .4 : 0); })() : 0;
      const km = -elsewhere - away - local - gemsP + (broadTaste ? .5 : 1) * (S.scenes && S.scenes.size ? kbOf((x.t.aid || [])[0]).reduce((u, { key, tier }) => Math.max(u, (S.scenes.get(key) || 0) * (tier === "core" ? (P.R.gems ? .1 : .3) : tier === "wide" ? (P.R.gems ? .25 : .12) : (P.R.gems ? .4 : .25))), 0) : 0);
      /* crowd-pleasers: songs most people know, clean when possible; little-known songs are a poor fit for a wedding */
      /* closeness to the starting songs: with few of them it's the main thing; songs far from all of them don't get in */
      /* (a song nothing can be measured on is taken as a little below average, so it can't slip past the ones that were checked) */
      /* (a trait that couldn't be measured casts no vote; a song measured on only a small part of the direction counts for less either way, and one
         nothing could be measured on gets a small "unverified" discount, not a guessed score) */
      const rq = requestFit(x.t, P, SSW); if (G.__SSLOG) G.__SSLOG.push([rq.ss, rq.cover]);
      const refB = isRef(x.t) ? .3 : 0;
      const wi = wantIdx(x.t); const mix = S.balance && wi >= 0 && (WC[wi] || 0) < (found + 1) / S.want.length ? .35 : 0;
      /* a fusion request: songs whose artist carries both sounds come first */
      const fuse = S.fusion ? (() => { const id = (x.t.aid || [])[0], a = ART.get(id), kv = kbVec(id); const V = [...(a && a.v ? a.v : []), ...(kv || [])]; if (!V.length) return 0;
        const combo = S.want.filter(w => !S.parts.includes(w)).some(w => bestIn(w, V) >= .6); const n = S.parts.filter(w => bestIn(w, V) >= .4).length; return combo || n >= 2 ? .5 : -.35; })() : 0;
      const lowFit = known && fit < fitFloor(P, asked, est, isRef(x.t));
      if (!rq.okReq) TR.add(rq.far ? "drop:far from the direction" : "drop:request limits"); else if (lowFit) TR.add("drop:sound fit"); else if (!penOk) TR.add("drop:feedback");
      /* how strongly people's playlists and listening point to this song (0 for songs found through their artist) */
      const coB = CO_W * (CO.get(x.t.id) || 0);
      return Object.assign(x, { fit, wi, ss: rq.ss, s: AW * (x.as / maxScore) + 1.1 * fit + rq.ssB + SW * styleScore(x.sf || {}, S) + .25 * Math.random() - pen - rp - rq.hot + mix + fuse + refB - rq.yearP - negP + KW * km + rq.crowdB + coB - .5 * Core.recentExposure(P.pl, x.t),
        ok: rq.okReq && !lowFit && penOk }); });
    const okd = sc.filter(x => x.ok && !Core.cooling(ctx.latest(), x.t, true)).sort((a, b) => b.s - a.s); const per = new Map(); const keep = [];
    const room = Math.min(target - found, last ? okd.length : Math.max(1, Math.ceil(okd.length * .7)));
    TR.add("passed", okd.length);
    for (const x of okd) { if (keep.length >= room) { TR.add("held back after passing: batch full"); continue; } const a = primary(x.t); if ((per.get(a) || 0) >= capOf(x.t) || (inPl.get(a) || 0) + (per.get(a) || 0) >= plCap) { TR.add("held back after passing: artist limit"); continue; } per.set(a, (per.get(a) || 0) + 1); keep.push(x); }
    if (!keep.length) return;
    /* the reason: where the song was found, then what it continues of the starting songs and where it differs (from the stored comparison only) */
    const dirWhy = t => { const d = t._dir; if (!d) return null;
      return [d.cont.length ? `Shares: ${d.cont.join(", ")}.` : "", d.diff.length ? `Differs: ${d.diff.join(", ")}.` : ""].filter(Boolean).join(" ") || null; };
    const EV = new Map(keep.map(x => [x.t.id, styleEvidence(x.t, S, recEv)])), evOf = t => EV.get(t.id);
    /* 4. nothing was known: neither the song's own tags nor its artist (tag look-ups miss many songs; artist look-ups can fail or run out) */
    const unchecked = ev => `Not checked for ${(ev && ev.clauses ? ev.clauses.filter(c => c.state === "not-checked").map(c => c.style) : S.notS).join(" or ")}: no style information was available for this song or its artist`; /* only the styles it wasn't checked for */
    const r = await opt.onBatch(keep.map(x => { const dw = dirWhy(x.t), v = dw ? null : vibe(x.t.f);
      const why = dw ? [x.why ? x.why.replace(/\.?$/, ".") : "", dw].filter(Boolean).join(" ") : [x.why, v].filter(Boolean).join(", ") || null;
      return { t: x.t, why: (evOf(x.t) || {}).state === "not-checked" ? (why ? why.replace(/\.?$/, ". ") : "") + unchecked(evOf(x.t)) + "." : why }; })); /* a pick with no reason used to read "null" */
    TR.add("held back after passing: not saved", keep.length - (r.added || 0));
    keep.forEach(x => { if (r.addedIds && r.addedIds.includes(x.t.id)) { const ev = evOf(x.t); if (ev) { const k = ev.source === "recording-audio" && ev.state === "absent" ? "sound" : ev.source === "artist-audio" && ev.state === "absent" ? "artistSound" : ev.source === "artist-prior" ? "artist" : ev.source === "none" ? "none" : ev.state === "indeterminate" ? "tags" : null; if (k) SE[k]++;
      TR.add("ruled-out style: " + (k === "sound" ? "cleared by how the song itself sounds" : k === "artistSound" ? "cleared by how one of the artist's songs sounds" : k === "artist" ? "cleared by the artist's reading only" : k === "none" ? "not checked" : k === "tags" ? "cleared only because its own tags don't name it" : ev.state)); } } });
    /* named styles (audit R1, measured only): did each added song's artist get in as the style itself or by a related one? */
    if (S.strict && (S.want || []).length) for (const x of keep) { if (!(r.addedIds && r.addedIds.includes(x.t.id))) continue; const rl = styleRelation((x.t.aid || [])[0], S); if (!rl) continue;
      TR.add("named style: " + (rl.kind === "member" ? "the style itself" : rl.kind === "relation" ? "a related style only" : rl.kind === "unknown" ? "artist's style unknown" : "neither"));
      if (rl.kind === "relation") TR.note("relation", { id: x.t.id, top: rl.top, fit: +rl.fit.toFixed(2), member: +rl.member.toFixed(2) }); }
    if (SH && !EAR && (S.notS || []).length) { const kept = keep.filter(x => r.addedIds && r.addedIds.includes(x.t.id)).map(x => x.t), out = SH.out.splice(0);
      SH.q = SH.q.then(() => shadowAudio({ kept, out }, S, TR, G.Sound, SH.budget)).catch(stepFailed("shadow audio")); }
    found += r.added; TR.added(keep.filter(x => r.addedIds && r.addedIds.includes(x.t.id)).map(x => ({ id: x.t.id, src: SRC.get(x.t.id) || "artist", ss: x.ss == null ? null : +x.ss.toFixed(3), s: +x.s.toFixed(3) })));
    keep.forEach(x => { if (r.addedIds && r.addedIds.includes(x.t.id)) { inPl.set(primary(x.t), (inPl.get(primary(x.t)) || 0) + 1); if (x.wi >= 0) WC[x.wi] = (WC[x.wi] || 0) + 1; } });
  };
  const deep = tr => (P.R.avoidHits ? tr.slice().sort((a, b) => Math.abs((a.rank || 0) - 300000) - Math.abs((b.rank || 0) - 300000)) : tr);
  /* a group's top songs and genre tags don't depend on the group before it: the next group is fetched while this one is checked */
  const prep = gi => { const group = order.slice(gi, gi + 6); if (!group.length || stop()) return null;
    const ready = Promise.all(group.map(c => (c.pool ? Promise.resolve(c.tracks) : topOf(c, P.R.avoidHits ? 25 : 10).then(deep).catch(() => { fails++; return []; }))))
      .then(async tops => { group.forEach((c, k) => { if (!c.pool) titleLang(c.id, tops[k]); }); await stylesFor(tops.flatMap((tr, k) => (group[k].pool ? tr : tr.slice(0, 6))));
        if (S.strict) await lfmFill(group.filter(c => !c.pool && (ART.get(c.id) || {}).v === null).sort((a, b) => (trustedC(b) - trustedC(a)) || b.score - a.score).slice(0, 3).map(c => ({ id: c.id, name: c.name })), P.lfBudget).catch(() => {});
        if (S.strict) await spFill(group.filter(c => !c.pool && (ART.get(c.id) || {}).v === null).slice(0, 3).map(c => ({ id: c.id, name: c.name })), P.spBudget).catch(() => {});
        if (S.strict) await discogsFill(group.filter(c => !c.pool && (ART.get(c.id) || {}).v === null).sort((a, b) => (trustedC(b) - trustedC(a)) || b.score - a.score).slice(0, 1).map(c => ({ id: c.id, name: c.name })), P.dgBudget);
        if (S.strict && G.Sound) await soundFill(group.map((c, k) => ({ c, t: (tops[k] || [])[0] })).filter(({ c, t }) => !c.pool && t && t.prev && (ART.get(c.id) || {}).v === null && (ART.get(c.id) || {}).dg)
          .sort((a, b) => (trustedC(b.c) - trustedC(a.c)) || b.c.score - a.c.score).slice(0, 1).map(({ c, t }) => ({ id: c.id, name: c.name, prev: t.prev, dz: t.dz, prevAt: t.prevAt })), P.sndBudget).catch(() => {});
        return tops; });
    ready.catch(() => {}); return { group, ready }; };
  let nextG = prep(0);
  for (let gi = 0; gi < order.length && !stop() && found < target && nextG; gi += 6) {
    const { group, ready } = nextG; const tops = await ready;
    nextG = found + buf.length * .7 < target + 2 ? prep(gi + 6) : null;
    const cur = ctx.latest(); if (!cur || cur.epoch !== P.epoch) throw new Core.OpError("STALE", "The playlist changed while searching.");
    const picks = [];
    group.forEach((c, k) => {
      if (!c.pool) { c.sf = styleFit(c.id, S); c.ear = false; if (!styleGate(c.sf, S, trustedC(c))) { if (c.sf.no && byEar(c.id, trustedC(c))) { c.ear = true; TR.add("before checks: artists of the ruled-out style, their songs to be heard"); } else { TR.add(c.sf.no ? "before checks: artists of the ruled-out style" : "before checks: artists skipped as off-style"); return; } } }
      const cap = c.pool ? (c.co ? (small ? 3 : 6) : small ? 2 : 3) : c.via === "known" ? capKnown + (capKnown ? 1 : 0) : c.via === "ref" ? capRef + 1 : capNew + (P.R.era || P.moodT.length || P.tgt.bpm ? 1 : 0); let got = 0;
      /* starting from songs: an artist's songs are tried in the order that fits them best, not by fame alone. Raw or clean like your
         songs first; then the language your songs' lyrics are in (from the title, since nothing else is known yet) */
      const order0 = !c.pool && nA && nA <= 12 ? tops[k].map((t, i) => [t, i - (rawLean && xp(t) ? ((xp(t) === "explicit") === (rawLean > 0) ? 4 : -4) : 0) - (langLean && Cat.guessLang(t.t) === langLean ? 2 : 0)]).sort((a, b) => a[1] - b[1]).map(x => x[0]) : tops[k];
      const choices = !c.co && (cur.offers || cur.pauses) ? order0
        .map(t => ({ t, exposure: Core.recentExposure(cur, t) }))
        .sort((a,b) => a.exposure - b.exposure).map(x => x.t) : order0;
      for (const t0 of choices) {
        if (got >= cap || found + (buf.length + picks.length) * .7 >= target + 6) break;
        if (seen.has(t0.id)) continue; seen.add(t0.id);
        const skip = k => { TR.add("before checks: " + k); };
        if (Core.cooling(cur, t0, true)) { skip("recently shown"); continue; }
        const art = primary(t0); if ((inPl.get(art) || 0) >= plCap) { skip("artist limit"); continue; }
        if ([...buf, ...picks].filter(x => primary(x.t0 || x.t) === art).length >= capOf(t0) + 1) { skip("artist limit"); continue; }
        const nope = eligible(Object.assign({}, t0, { y: null }), P.R, ctx.getTrack, { beforeLookup: true }); if (nope) { skip(nope); continue; }
        if (Core.findDuplicate(cur, t0, ctx.getTrack) || songKeys(t0).some(k => runKeys.has(k))) { skip("same song already there"); continue; }
        if ((c.via === "known" || c.via === "ref") && (t0.aid || [])[0] !== c.id) { skip("guest spot"); continue; } /* their own songs, not guest spots on someone else's */
        let sf = c.sf, ear = c.ear; if (c.pool) { sf = styleFit((t0.aid || [])[0], S); ear = false; if (!styleGate(sf, S, t0._trust)) { if (sf.no && byEar((t0.aid || [])[0], t0._trust)) ear = true; else { skip(sf.no ? "artist of the ruled-out style" : "off-style"); continue; } } if (broadTaste && !(sf.known && sf.fit >= .35)) { skip("off the playlist's taste"); continue; } }
        else if ((t0.aid || [])[0] !== c.id) { const lead = styleFit(t0.aid[0], S); if (lead.known && !styleGate(lead, S, true)) { if (lead.no && byEar(t0.aid[0], true)) ear = true; else { skip(lead.no ? "lead artist of the ruled-out style" : "lead artist off-style"); continue; } } }
        picks.push({ c, t0, sf, ear }); songKeys(t0).forEach(k => runKeys.add(k)); got++;
      }
    });
    /* a featured guest can't carry a song whose lead artist is off-style ("Victory Lap — Fred again.. feat. Skepta") */
    if (S.strict) { await stylesFor(picks.map(p => p.t0)); for (let i = picks.length - 1; i >= 0; i--) { const p = picks[i]; if (p.c.pool || (p.t0.aid || [])[0] === p.c.id) continue; const SS = p.ear ? S0 : S, lead = styleFit(p.t0.aid[0], SS); if (!lead.known || !styleGate(lead, SS, true)) { picks.splice(i, 1); TR.add("before checks: lead artist off-style"); } } }
    /* the song's own tags (when listeners tagged it) must not contradict the style: a grime MC's house crossover is out */
    /* (runs alongside the song details below; songs it rules out are dropped once both are in) */
    const offTag = new Map();
    const RT = recTagChecks(S, broadTaste);
    const tagCheck = (RT.exclude || RT.fit) && picks.length ? (async () => { try { const m = await Cat.LB.lookup(picks.map(p => ({ id: p.t0.id, t: p.t0.t, a: p.t0.a }))); const tg = await Cat.LB.tags([...m.values()].map(v => v.rec), { own: true });
      TR.add("song tags: asked", picks.length); TR.add("song tags: matched", m.size);
      for (let i = picks.length - 1; i >= 0; i--) { const v = m.get(picks[i].t0.id); const T = v && tg.get(v.rec); if (!T) { RTAG.set(picks[i].t0.id, null); continue; } /* checked, nothing usable (no ListenBrainz match either): the last check reads the same */ const tot = Object.values(T).reduce((a, b) => a + b, 0); if (tot < 3) { RTAG.set(picks[i].t0.id, null); continue; } const V = vecOf(T); RTAG.set(picks[i].t0.id, V || null); if (!V) continue; TR.add("song tags: enough to read");
        const no = RT.exclude && S.notS.some(n => V.slice(0, 3).some(([t, w]) => w >= .6 && memberOf(n, t) >= .8));
        /* named styles: the song must carry one; a long-running playlist: the song must resemble its taste (an artist's country album doesn't) */
        const off = RT.fit && (S.strict ? Math.max(...S.want.map(p => bestIn(p, V))) < .2 : S.taste.reduce((u, [t, w]) => u + w * bestIn(t, V), 0) / S.ref < .12);
        /* which ruled-out styles the tags show, so each clause is credited with its own evidence (compendium GEN-09) */
        if (no) recEv.set(picks[i].t0.id, { present: true, styles: S.notS.filter(n => V.slice(0, 3).some(([t, w]) => w >= .6 && memberOf(n, t) >= .8)) }); else if (RT.exclude) recEv.set(picks[i].t0.id, { present: false, silent: true });
        if (no || off) offTag.set(i, no ? "song tagged as the ruled-out style" : "song's tags off-style"); } } catch {} })() : null;
    /* the song's own sound, when it decides: heard alongside the details and tags below */
    const earCheck = EAR && picks.length ? earListen(picks.map(p => ({ id: p.t0.id, prev: p.t0.prev, t: p.t0.t, a: p.t0.a, aid: (p.t0.aid || [])[0], rescue: !!p.ear })), S, TR, G.Sound, EAR,
      EAR_MORE ? { apple: async (t, a) => { const x = await Cat.ITunes.find(t, a); return (x && x.prev) || null; }, tops: aid => Deezer.top(aid, 6) } : null) : null;
    const full = await Promise.all(picks.map(p => (p.t0.full && (p.t0.y || p.t0.it) ? Promise.resolve(p.t0) : Deezer.track(p.t0.dz).then(t => (t && (!p.t0._lead || sourceMatch(p.t0, t)) ? Object.assign(t, { _why: p.t0._why, _trust: p.t0._trust, _lead: p.t0._lead }) : null)).catch(() => { fails++; return null; }))));
    await tagCheck; const heard = earCheck ? await earCheck : null;
    full.forEach((t, k) => {
      if (!t) { TR.add("before checks: details unavailable"); return; } checked++; if (offTag.has(k)) { TR.add("before checks: " + offTag.get(k)); return; }
      const ev = heard && heard[k];
      const via = heard && heard.via ? heard.via[k] : null;
      if (ev === "present") { recEv.set(t.id, { present: true, audio: true, via }); TR.add(via === "artist" ? "before checks: the artist's other songs sound like the ruled-out style" : "before checks: song sounds like the ruled-out style"); return; }
      if (picks[k].ear && ev !== "clear") { TR.add("before checks: artist of the ruled-out style, song not heard"); return; } /* not heard: the artist's reading decides */
      if (ev === "clear") recEv.set(t.id, { present: false, audio: true, via });
      /* dated after the era by an artist active in it: maybe a reissue, so the year is checked later instead of here */
      const aa = ART.get((t.aid || [])[0]) || {}, by = aa.by ? aa.by + (aa.type === "Person" ? 20 : 0) : null, maybeReissue = P.R.era && t.y > P.R.era[1] && by && by <= P.R.era[1];
      const nope = eligible(Object.assign({}, t, { lang: null }, maybeReissue ? { y: null } : {}), P.R, ctx.getTrack, { beforeLookup: true }); if (nope) { TR.add("before checks: " + nope); return; }
      const c = picks[k].c; const from = [...(c.from || [])].filter(Boolean).slice(0, 2);
      const hint = (P.hints || []).find(h => h.id === c.id);
      const why = c.pool ? picks[k].t0._why : c.via === "known" ? `More from ${c.name}, already on this playlist` : hint ? `${c.name} comes up in ${hint.via}'s songs` : c.via === "ref" ? `By ${c.name}, one of your reference artists`
        : c.via === "lb" ? `People who play ${from[0]} also play ${c.name}` : c.via === "lbrec" ? `Listeners of “${c.song}” also play ${c.name}` : c.via === "lfm" ? `Last.fm listeners who play ${from[0]} also play ${c.name}` : c.via === "lfmrec" ? `Last.fm listeners of “${c.song}” also play ${c.name}` : c.via === "tag" ? `Tagged ${from[0] || "this style"} on ListenBrainz` : c.via === "kb" && c.kb ? (c.kb.tier === "core" ? `One of the artists who define ${c.kb.scene}` : c.kb.tier === "next" ? `A newer or deeper name in ${c.kb.scene}` : `Close to several ${c.kb.scene} artists`) : (from.length ? `Similar to ${from.join(" and ")}` : "Close to this playlist's artists");
      const earNote = picks[k].ear && ev === "clear" ? `Its artist also makes ${S.notS.join(" or ")}; this song doesn't sound like it` : "";
      buf.push({ t, why: earNote ? (why ? why.replace(/\.?$/, ". ") : "") + earNote : why, as: c.pool ? maxScore * (t._trust ? .6 : .4) : c.score, sf: earNote ? styleFit((t.aid || [])[0], S0) : picks[k].sf });
    });
    if (buf.length >= 12 || (buf.length && found + buf.length * .7 >= target + 2)) { if (inflight) await inflight; inflight = flush().finally(() => { inflight = null; }); }
    say(`Finding songs… ${found}/${target} found`);
    if (!nextG && found + buf.length * .7 < target && !stop()) nextG = prep(gi + 6);
  }
  if (inflight) await inflight;
  await flush(true);
  if (!found && !checked && fails && !stop()) throw new Core.OpError("OFFLINE", "Couldn't reach Deezer to look for songs. Check your connection and try again. Nothing changed.");
  /* left out in a last batch that added nothing: still heard by shadow mode */
  if (SH && !EAR && SH.out.length && (S.notS || []).length) { const out = SH.out.splice(0); SH.q = SH.q.then(() => shadowAudio({ kept: [], out }, S, TR, G.Sound, SH.budget)).catch(stepFailed("shadow audio")); }
  TR.done(found, target);
  return { found, checked, moodAside: (P.moodAside || []).length ? P.moodAside.slice() : null, offDeezer: offDZ || (Cat.deezerDown && Cat.deezerDown()), styleCheck: S.notS.length ? Object.assign({ names: S.notS.slice() }, SE) : null, reading: P.dirWords && (P.dirWords.shared.length || P.dirWords.varies.length) ? P.dirWords : null };
}
/* what one random fill takes, the waiting songs it picks and the new songs it finds alike: never the same recording twice, at most two
   songs by one artist, and no more by an artist than the playlist's limit with the songs already on it (2 after "too much of one
   artist" feedback, else 5). Both parts count against the same totals (before, the new songs didn't see the waiting ones picked) */
function fillTaker(apBy, cap) {
  const per = new Map(), taken = [];
  return t => { const a = primary(t); if (taken.some(u => Core.sameRecording(u, t))) return false;
    if ((per.get(a) || 0) >= 2 || (apBy.get(a) || 0) + (per.get(a) || 0) >= cap) return false;
    per.set(a, (per.get(a) || 0) + 1); taken.push(t); return true; };
}
/* the reason for a song the listening lists suggested. Sources are counted for each starting song separately: two lists that
   each suggested it from a different starting song don't make "found by 2 sources" for either one (audit 2.9) */
/* the queries for other people's playlists: the playlist's name and its description when they're short (6 words or fewer, emoji and
   symbols off), else the first style named; placeholder names ("New playlist", "Playlist 2") are skipped */
function crowdQueries(pl, P) {
  const clean = x => String(x || "").normalize("NFKC").replace(/[\p{Extended_Pictographic}\u200d\ufe0f]/gu, " ").replace(/[^\p{L}\p{N}&'’ -]+/gu, " ").replace(/\s+/g, " ").trim();
  const ok = x => x && x.split(" ").length <= 6 && !/^(new |my |untitled )?(playlist|mix|list)( \d+)?$/i.test(x) && !/^\d+$/.test(x);
  const out = []; for (const q of [pl && pl.name, P.R.dir.text].map(clean)) if (ok(q) && !out.some(o => o.toLowerCase() === q.toLowerCase())) out.push(q);
  if (!out.length) { const k = ((P.R.form || {}).keywords || [])[0]; if (k) out.push(k); }
  return out.slice(0, 2);
}
// Public playlist search is fuzzy. Its query may match neither a title nor an owner.
function crowdWhy(g) {
  const { n, shared } = g.crowd;
  const also = g.by.values().next().value;
  const source = `Found on ${n} public playlist${n === 1 ? "" : "s"}.`;
  const overlap = shared ? ` ${shared} also feature${shared === 1 ? "s" : ""} a song you picked.` : "";
  return source + overlap + (also ? ` Listeners of “${also.from.t}” also play it.` : "");
}
function simWhy(g) {
  const by = [...g.by.values()], lead = by.reduce((a, b) => (b.srcs.size > a.srcs.size ? b : a), by[0]), n = lead.srcs.size, f = lead.from.t;
  if (n > 1) return `Listeners of “${f}” also play it (found by ${n} sources)`;
  if (by.length > 1) return `Listeners of “${by[0].from.t}” and “${by[1].from.t}”${by.length > 2 ? ` (and ${by.length - 2} more of your songs)` : ""} also play it`;
  const src = [...lead.srcs][0];
  return src === "lfm" ? `Last.fm listeners of “${f}” also play it` : src === "table" ? `Listeners who love “${f}” also love it` : `Listeners of “${f}” also play it`;
}
/* where a run's candidates went, stage by stage: what each source found, how many were checked, why songs dropped out, how many
   passed and which were added, with timings. For judging discovery and ranking separately (audit, Dec 2026). Kept in memory for each
   playlist's last run only; never uploaded or shown. Holds catalog IDs and counts, no titles, lyrics or request text */
const TRACES = new Map();
function runTrace(plId, kind) {
  const t0 = Date.now(), T = { at: t0, kind: kind || "run", counts: {}, added: [], firstAddedMs: null, ms: null, found: 0, target: 0 };
  if (plId) TRACES.set(plId, T);
  return { note: (k, v) => { (T[k] = T[k] || []).push(v); }, add: (k, n = 1) => { T.counts[k] = (T.counts[k] || 0) + n; },
    added: list => { if (list.length && T.firstAddedMs == null) T.firstAddedMs = Date.now() - t0; T.added.push(...list); },
    done: (found, target) => { T.found = found; T.target = target; T.ms = Date.now() - t0; }, get: () => T };
}
const traceOf = plId => TRACES.get(plId) || null, dropTrace = plId => TRACES.delete(plId);
/* random fill ranks the waiting recommendations against the playlist as it is now, with the run's own measures: its current
   direction and request, approvals and rejections (FILL-007/008). With up to 12 starting and approved songs, a song recommended
   before the direction changed that is now far from it isn't filled in; with more, it ranks lower (as in a run).
   Closeness compares each song's listener tags with every starting song's, which is slow on a phone for hundreds of songs: a first
   ranking uses closeness on sound and lyrics alone (cheap) with the other measures, only the best `keep` get the full comparison, and
   it yields every 30 ms so the page stays responsive */
async function fillRank(pend, P, S, keep = Infinity) {
  const SSW = ssWeight(P, !S.strict && P.ev.manual.length >= 50);
  const refA = t => { const c = P.W.get((t.aid || [])[0]); return !!(c && c.tags && c.tags.has("ref")); };
  const nearOnSound = t => { const D = P.dir; if (!D || !D.length) return 0; const r = dirFit(t, D); return r ? SSW * (r.fit - SS_MID) * Math.min(1, r.cover / .5) : (SSW >= 1.5 ? -.1 * SSW : 0); };
  const pre = pend.map(t => { const { fit, known, asked, est } = fitOf(t, P); const { pen, rp, ok } = penalties(t, P), ref = refA(t);
    return { t, fit, ok: ok && !(known && fit < fitFloor(P, asked, est, ref)),
      s0: 1.4 * fit - pen - rp + (ref ? .3 : 0) + (P.W.has((t.aid || [])[0]) ? .2 : 0) + (S.info ? .8 * styleScore(styleFit((t.aid || [])[0], S), S) : 0), near: nearOnSound(t) }; })
    .filter(x => x.ok).sort((a, b) => (b.s0 + b.near) - (a.s0 + a.near)).slice(0, keep);
  const out = []; let t0 = Date.now();
  for (const x of pre) {
    if (Date.now() - t0 > 30) { await new Promise(r => setTimeout(r, 0)); t0 = Date.now(); }
    const rq = requestFit(x.t, P, SSW); if (!rq.okReq) continue;
    out.push({ t: x.t, fit: x.fit, ss: rq.ss, s: x.s0 + rq.ssB - rq.hot - rq.yearP + rq.crowdB });
  }
  return out.sort((a, b) => b.s - a.s);
}
const Classic = {
  id: "classic", label: "Classic",
  /* far-apart starting points (three songs from three worlds) are built in parts, each part its own run; everything else is one run */
  async generate(ctx, opt) { const parts = await partsOf(ctx); return parts ? blendParts(ctx, opt, parts) : classicRun(ctx, opt); },
  async fill(ctx, slots, opt = {}) {
    const say = opt.onProgress || (() => {});
    const P = await buildProfile(Object.assign({ stopped: opt.stopped }, ctx), say);
    say(`Weighing ${P.ev.pending.length} recommendations…`);
    const pend0 = P.ev.pending.slice(-240);
    await Promise.all([featuresFor(pend0, ctx.saveTracks), gatherFor(pend0.slice().reverse(), P.R, ctx, { n: 0 })]);
    const S = await styleProfile(P, ctx, null); await stylesFor(pend0);
    /* the direction's requirements, the same check as every route's last one (styleCheck: ruled-out styles on the song's sound, tags or
       artist); then the playlist's style, which only Classic weighs here */
    const SF = Object.assign({}, S, { notS: [] }), meets = t => !eligible(t, P.R, ctx.getTrack) && !styleCheck(t, P.R);
    /* songs whose artist is read as a style the sound decides are heard first, a few (as on the new-song route): they get in if they don't sound like it */
    if (earDecides(S) && G.Sound) await hearSongs(pend0.filter(t => !eligible(t, P.R, ctx.getTrack)).reverse(), S, { n: 0, rescue: 8 }, opt.stopped);
    const pend = pend0.filter(t => meets(t) && styleGate(styleFit((t.aid || [])[0], SF), SF, true));
    const apBy = new Map(); for (const id of P.pl.order) { const t = ctx.getTrack(id); if (t) apBy.set(primary(t), (apBy.get(primary(t)) || 0) + 1); }
    let sc = await fillRank(pend, P, S, Math.max(4 * slots, 40));
    /* a waiting song that was never heard for a style the sound decides (it was suggested before that style was ruled out): heard now,
       the ones that could be picked */
    if (earDecides(S) && G.Sound) { const n = Math.min(30, Math.max(slots * 2, slots + 5) + 6); say("Listening to the songs that could be picked…"); await hearSongs(sc.slice(0, n).map(x => x.t), S, { n, rescue: 0 }, opt.stopped); sc = sc.filter(x => meets(x.t)); }
    const pool = sc.slice(0, Math.max(slots * 2, slots + 5)); const picks = []; const took = fillTaker(apBy, P.pat.repetition ? 2 : 5);
    while (picks.length < slots && pool.length) {
      const ws = pool.map(x => Math.exp(x.s * 2)); const tot = ws.reduce((a, b) => a + b, 0); let r = Math.random() * tot, i = 0; for (; i < pool.length; i++) { r -= ws[i]; if (r <= 0) break; }
      const x = pool.splice(Math.min(i, pool.length - 1), 1)[0]; if (took(x.t)) picks.push({ id: x.t.id, rv: Core.relToken(P.pl, x.t.id) }); /* this exact suggestion */
    }
    const fresh = [];
    if (picks.length < slots && !(opt.stopped && opt.stopped())) {
      say("Looking for more songs that fit…");
      try { await this.generate(ctx, { target: slots - picks.length, traceKind: "fill search", onProgress: say, stopped: opt.stopped,
        onBatch: async list => { const ok = list.filter(x => took(x.t)); fresh.push(...ok); return { added: ok.length, addedIds: ok.map(x => x.t.id) }; } }); } catch (e) { if (e.code !== "NO_SEEDS") throw e; }
    }
    return { picks, fresh };
  }
};

/* ---------- AI providers ---------- */
function aiError(status, body) {
  const m = (body && (body.error && (body.error.message || body.error))) || ""; const E = (code, msg) => new Core.OpError(code, msg, { status });
  if ((status === 400 && /api key/i.test(m)) || status === 401 || status === 403) return E("AI_KEY", "The key was refused. Check it in Settings.");
  if (status === 404 || /no longer available|not found|deprecated/i.test(m)) return E("AI_GONE", "That model isn't available on your account anymore.");
  if (status === 503 || /high demand|overloaded|unavailable/i.test(m)) return E("AI_BUSY", "That model is busy right now.");
  if (status === 429 && /free_tier_requests|per-day|per day|daily|PerDay/i.test(m)) return E("AI_DAILY", "Today's free requests are used up. They reset tomorrow; Classic works in the meantime.");
  if (status === 429) return E("AI_QUOTA", "The free limit for that model is used up for now.");
  if (status === 400 && /thinking/i.test(m)) return E("AI_THINK", m);
  return E("AI_HTTP", "The AI service had a problem (" + status + ").");
}
async function aiPost(url, headers, body, timeout = 120000) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), timeout);
  try { const r = await fetch(url, { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, headers), body: JSON.stringify(body), signal: ac.signal });
    let j = null; try { const txt = (await r.text()).split("\n").filter(l => !/^\s*:/.test(l)).join("\n").trim(); j = txt ? JSON.parse(txt) : null; } catch {}
    if (!r.ok) throw aiError(r.status, j);
    if (!j) throw new Core.OpError("AI_PARSE", "That model sent an empty answer."); return j;
  } catch (e) { if (e.name === "AbortError") throw new Core.OpError("AI_TIMEOUT", "That model took too long to answer."); if (e instanceof Core.OpError) throw e; throw new Core.OpError("AI_NET", "Couldn't reach the AI service. Check your connection."); }
  finally { clearTimeout(t); }
}
const dayKey = () => new Date(Date.now() - 8 * 3600e3).toISOString().slice(0, 10); // free quotas reset at midnight Pacific
const gemVer = id => { const m = /gemini-(\d+(?:\.\d+)?)/.exec(id); return m ? +m[1] : 0; };
const PROVIDERS = {
  gemini: { label: "Google Gemini", note: "Free key from Google AI Studio (about 20 requests a day per model)", keyUrl: "https://aistudio.google.com/apikey", dailyPerModel: true,
    async models(key) { const d = await Cat.getJSON("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { headers: { "x-goog-api-key": key } }).catch(e => { throw e.status === 400 || e.status === 401 || e.status === 403 ? aiError(401) : !e.status ? new Core.OpError("AI_NET", "Couldn't reach Google. Check your connection.") : aiError(e.status); });
      return (d.models || []).filter(m => (m.supportedGenerationMethods || []).includes("generateContent")).map(m => ({ id: m.name.replace(/^models\//, ""), name: m.displayName || m.name }))
        .filter(m => /^gemini-\d/.test(m.id) && !/embedding|aqa|imagen|tts|image|live|audio|veo|robotics|computer|learnlm|customtools|omni/i.test(m.id)); },
    /* order for Automatic: newest regular Flash first, then Flash-Lite, then Pro */
    rank(list) { const k = m => (/flash-lite/.test(m.id) ? 1 : /flash/.test(m.id) ? 0 : 2) * 100 - gemVer(m.id) + (/preview|exp/.test(m.id) ? .5 : 0); return list.slice().sort((a, b) => k(a) - k(b)).map(m => m.id); },
    pick(list) { return "auto"; },
    async chat(key, model, sys, user, o = {}) {
      const gen = { temperature: .9, responseMimeType: "application/json" }; if (gemVer(model) >= 3 && !o.noThink) gen.thinkingConfig = { thinkingLevel: "low" };
      let j;
      try { j = await aiPost(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { "x-goog-api-key": key }, { systemInstruction: { parts: [{ text: sys }] }, contents: [{ role: "user", parts: [{ text: user }] }], generationConfig: gen }, o.timeout); }
      catch (e) { if (e.code === "AI_THINK" && !o.noThink) return this.chat(key, model, sys, user, Object.assign({}, o, { noThink: true })); throw e; }
      const c = (j.candidates || [])[0]; const txt = ((c && c.content && c.content.parts) || []).map(p => p.text || "").join("");
      if (!txt.trim()) throw new Core.OpError("AI_PARSE", "That model sent an empty answer."); return txt; } },
  openrouter: { label: "OpenRouter (free models)", note: "Free key from OpenRouter (50 free requests a day)", keyUrl: "https://openrouter.ai/keys", noProbe: true,
    async quota(key) { try { const d = (await Cat.getJSON("https://openrouter.ai/api/v1/key", { headers: { Authorization: "Bearer " + key } })).data || {}; const q = d.free_model_daily_requests; return q ? { used: q.used, limit: q.limit, remaining: q.remaining } : null; } catch { return null; } },
    async models() { const d = await Cat.getJSON("https://openrouter.ai/api/v1/models"); return (d.data || []).filter(m => /:free$/.test(m.id)).map(m => ({ id: m.id, name: m.name || m.id, ctx: m.context_length || 0 })).sort((a, b) => b.ctx - a.ctx); },
    /* bigger models know more music: known strong families first, then by size in the name (e.g. 550b), tiny models (<8B) last */
    rank(list) { const size = m => { const n = [...m.id.matchAll(/(\d+(?:\.\d+)?)b\b/gi)].map(x => +x[1]); return n.length ? Math.max(...n) : /ultra|super|large|pro/i.test(m.id) ? 200 : /lite|mini|small|tiny|lightning/i.test(m.id) ? 6 : 30; };
      const pref = m => (/deepseek|gemini|llama-3\.3|qwen3|gpt-oss|mistral|kimi|glm/i.test(m.id) ? 0 : 1) + (size(m) < 8 ? 2 : 0);
      return list.slice().sort((a, b) => pref(a) - pref(b) || size(b) - size(a) || b.ctx - a.ctx).map(m => m.id); },
    pick() { return "auto"; },
    async chat(key, model, sys, user, o = {}) {
      const j = await aiPost("https://openrouter.ai/api/v1/chat/completions", { Authorization: "Bearer " + key, "HTTP-Referer": (G.location && G.location.origin) || "https://nymph-exe.github.io", "X-Title": "MIXER" },
        { model, temperature: .9, messages: [{ role: "system", content: sys }, { role: "user", content: user }] }, o.timeout);
      if (j.error) throw aiError(+j.error.code || 0, j);
      const txt = ((j.choices || [])[0] || {}).message ? j.choices[0].message.content || "" : "";
      if (!txt.trim()) throw new Core.OpError("AI_PARSE", "That model sent an empty answer."); return txt; } },
  claude: { label: "Claude (your subscription)", wip: true },
  chatgpt: { label: "ChatGPT (your subscription)", wip: true }
};
/* Automatic model: probe several models at once with a tiny request and use the best-ranked one that answers.
   The choice is remembered (ctx.ai.memo) and replaced when that model fails later. */
async function workingModel(a, p, avoid = new Set(), say) {
  const memo = a.memo || {}; const today = dayKey(); const spent = m => memo.day && memo.day[m] === today;
  const fresh = memo.model && Date.now() - (memo.at || 0) < 6 * 3600e3 && !avoid.has(memo.model) && !spent(memo.model);
  if (fresh) return memo.model;
  const recent = m => memo.bad && memo.bad[m] && Date.now() - memo.bad[m] < 30 * 60e3;
  let order = p.rank(a.models || []).filter(m => !avoid.has(m) && !spent(m) && !recent(m));
  if (!order.length) order = p.rank(a.models || []).filter(m => !avoid.has(m) && !spent(m)).sort((x, y) => memo.bad[x] - memo.bad[y]).slice(0, 3); /* all failed lately: try the ones that failed longest ago */
  if (!order.length && (a.models || []).some(m => spent(m.id || m))) throw new Core.OpError("AI_DAILY", `Today's free ${p.label.replace(/ \(.*\)/, "")} requests are used up on all your models. They reset tomorrow; Classic works in the meantime.`);
  if (!order.length) throw new Core.OpError("AI_NONE", "None of your models are answering right now. Try again in a few minutes, or switch this playlist to Classic.");
  if (p.noProbe) return memo.model && !avoid.has(memo.model) ? memo.model : order[0];  // each request counts toward a daily cap: use the real request as the test
  for (let i = 0; i < order.length; i += 3) {
    say && say("Finding a model that's answering…");
    const batch = order.slice(i, i + 3);
    const res = await Promise.all(batch.map(m => p.chat(a.key, m, "Reply with JSON only.", 'Return {"ok":true}', { timeout: 15000 }).then(() => true).catch(e => { if (e.code === "AI_KEY") throw e; if (e.code === "AI_DAILY") memo.day = Object.assign(memo.day || {}, { [m]: dayKey() }); else memo.bad = Object.assign(memo.bad || {}, { [m]: Date.now() }); return false; })));
    const k = res.findIndex(Boolean);
    if (k >= 0) { Object.assign(memo, { model: batch[k], at: Date.now() }); if (memo.bad) delete memo.bad[batch[k]]; a.memo = memo; if (a.onMemo) a.onMemo(memo); return batch[k]; }
  }
  a.memo = memo; if (a.onMemo) a.onMemo(memo);
  throw new Core.OpError("AI_NONE", "None of your models are answering right now. Try again in a few minutes, or switch this playlist to Classic.");
}
function parseJSON(text) {
  let s = String(text || "").replace(/```(?:json)?/gi, "").trim(); const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b < a) throw new Core.OpError("AI_PARSE", "The AI's answer couldn't be read. Try again or pick another model.");
  try { return JSON.parse(s.slice(a, b + 1)); } catch { throw new Core.OpError("AI_PARSE", "The AI's answer couldn't be read. Try again or pick another model."); }
}
const line = t => `${t.t} — ${String(t.a || "").split(/;\s*/).join(", ")}${t.y ? ` (${t.y})` : ""}`;
function directionBlock(pl, never, get) {
  const d = pl.direction || {}, f = d.form || {}, ex = d.exclude || {}; const L = [];
  L.push(`Playlist name: ${pl.name}`);
  if (d.text) L.push(`Creative direction (the user's own words):\n${d.text}`);
  const tr = []; if (f.genres && f.genres.length) tr.push("genres: " + f.genres.map(g => g.name).join(", ")); if (f.moods && f.moods.length) tr.push("moods: " + f.moods.join(", "));
  if (f.energy) tr.push("energy: " + f.energy); if (f.tempo) tr.push("tempo: " + f.tempo); if (f.era && f.era[0]) tr.push(`release years: ${f.era[0]}–${f.era[1]}`);
  if (f.langs && f.langs.length) tr.push("languages: " + f.langs.join(", ")); if (f.explicit && f.explicit !== "any") tr.push(f.explicit === "clean" ? "clean versions only" : "explicit versions preferred");
  if (Array.isArray(f.bpm) && f.bpm[0]) tr.push(`tempo ${f.bpm[0]}–${f.bpm[1]} BPM`); if ((f.notLangs || []).length) tr.push("no songs sung in: " + f.notLangs.join(", "));
  if (f.avoidHits) tr.push("avoid the most-played hits"); if (f.preferHits) tr.push("lean toward popular, well-known songs"); tr.push(f.versions ? "remixes, live and sped-up versions are welcome" : "original versions only (no remixes, live, sped-up, slowed or acoustic versions)");
  L.push("Requirements: " + tr.join("; "));
  const refs = (d.refs || []).map(get).filter(Boolean); if (refs.length) L.push("Reference songs (examples of the sound, not instructions to include):\n" + refs.map(line).join("\n"));
  if ((d.artists || []).length) L.push("Reference artists: " + d.artists.map(a => a.name).join(", "));
  const blocks = []; for (const e of [...(ex.artists || []), ...(never || [])]) Arts.add(blocks, e);
  if (blocks.length) L.push("Never suggest songs by or featuring these artists (other artists who only share a name are fine): " + blocks.map(e => { const a = Arts.describe(e); return Arts.nameOf(e) + (a ? ` (${a})` : ""); }).join(", "));
  const exs = (ex.songs || []).map(get).filter(Boolean); if (exs.length) L.push("Excluded songs:\n" + exs.map(line).join("\n"));
  return L.join("\n\n");
}
/* a rejected song's reason as the AI sees it, with what the reason is about (see ROUTE): none is a judgment of the artist, and a song with
   no reason gets none made up for it (FB-006) */
const ROUTE_NOTE = { tempo: "about its tempo here", energy: "about its energy here", rhythm: "about its rhythm here", momentum: "about its momentum here", mood: "about its mood here",
  genre: "about its genre or style here", atmosphere: "about its atmosphere here", vocals: "about its vocals here", production: "about its production here",
  identity: "this recording doesn't fit here; what about it wasn't said", pop: "about how well known it is", repeat: "too many songs by one artist here; the artist is still welcome",
  similar: "too close to songs already here", version: "the wrong version; another version of this song is fine" };
function rejNote(r) {
  if (r.cut) return " [removed to shorten the playlist; not a judgment of the song]";
  const fb = [r.reason, r.text].filter(Boolean).join(": ");
  if (!fb) return r.from === "APPROVED" ? " [removed from the playlist, no reason given; not a judgment of its sound]" : " [no reason given; read nothing into it]";
  const rt = [...routesOf(r)]; if (!rt.length) return ` [${fb} (says nothing about the song's sound or its artist; read nothing into it)]`; /* FB-008, FB-027 */
  const notes = versionOnly(r) ? [ROUTE_NOTE.version] : rt.map(k => ROUTE_NOTE[k]);
  return ` [${fb} (${notes.join("; ")}${versionOnly(r) || rt.includes("repeat") ? "" : "; not a judgment of its artist"})]`;
}
function stateBlock(pl, get, { pendingIdx } = {}) {
  const ev = Core.evidence(pl, get), L = [];
  const cap = (arr, n) => (arr.length > n ? arr.slice(-n) : arr);
  if (ev.mandatory.length) L.push("Must-include songs (already on the playlist):\n" + ev.mandatory.map(line).join("\n"));
  const man = ev.manual.filter(t => !ev.mandatory.includes(t)); if (man.length) L.push(`Songs the user approved (${man.length}):\n` + cap(man, 260).map(line).join("\n"));
  if (ev.delegated.length) L.push(`Songs added by an earlier random fill (weaker evidence; the user hasn't confirmed them):\n` + cap(ev.delegated, 80).map(line).join("\n"));
  if (ev.rejected.length) L.push(`Songs the user rejected (never suggest these again)${ev.rejected.some(r => r.reason) ? "; reasons are in brackets" : ""}:\n` + cap(ev.rejected, 300).map(r => line(r.t) + rejNote(r)).join("\n"));
  if (pendingIdx) L.push(`Recommendations waiting for review (numbered):\n` + pendingIdx.map((t, i) => `${i + 1}. ${line(t)}`).join("\n"));
  else if (ev.pending.length) L.push(`Already recommended and waiting for review (don't repeat):\n` + cap(ev.pending, 200).map(line).join("\n"));
  return L.join("\n\n");
}
const SYS = "You are a music curator working on one playlist. Recommend only real, officially released songs that exist on streaming services, with the exact title and the main artist as credited. Never invent songs, artists or collaborations. Interpret the whole direction together, not keyword by keyword. Don't lean on one artist or their collaborators. Popular and lesser-known songs are both fine unless the direction says otherwise. Reply with JSON only.";

async function verifyAll(items, R, ctx, say, label) {
  const ok = [], missing = [], skipped = []; let i = 0;
  for (const it of items) {
    if (ctx.stopped && ctx.stopped()) break;
    say(`${label} ${++i}/${items.length}…`);
    const title = String(it.title || "").trim(), artist = String(it.artist || "").trim(); if (!title || !artist) continue;
    let t; try { t = await Cat.resolve(title, artist); } catch { throw new Core.OpError("OFFLINE", "Couldn't reach Deezer or Apple Music to check the suggestions. Check your connection and try again; nothing was added."); }
    if (!t) { missing.push(`${title} — ${artist}`); continue; }
    if (ok.some(x => Core.sameRecording(x.t, t))) continue;
    ok.push({ t, why: String(it.why || "").slice(0, 160) });
  }
  /* then checked as every route's last check is, on the same evidence (a song by an artist read as a ruled-out style can be heard, and
     gets in when it doesn't sound like it) */
  if (ok.length) { say(`${label}: checking them against the direction…`); await gatherFor(ok.map(x => x.t), R, ctx, { n: 16, rescue: 6 }); }
  const kept = ok.filter(x => { const why = eligible(x.t, R, ctx.getTrack) || styleCheck(x.t, R); if (why) skipped.push(line(x.t)); return !why; });
  return { ok: kept, missing, skipped };
}
const AI = {
  id: "ai", label: "AI",
  async ask(ctx, sys, user, say) {
    const a = ctx.ai || {}; const p = PROVIDERS[a.provider];
    if (!p || p.wip) throw new Core.OpError("AI_WIP", "That AI connection is coming next. For now pick Gemini or OpenRouter in this playlist's settings, or switch it to Classic.");
    if (!a.key) throw new Core.OpError("AI_KEY", `Add your ${p.label} key in Settings first.`);
    const auto = !a.model || a.model === "auto"; const avoid = new Set(); let last = null;
    for (let tries = 0; tries < (p.noProbe ? 2 : 4); tries++) {
      let model; try { model = auto ? await workingModel(a, p, avoid, say) : a.model; } catch (e) { if (e.code === "AI_NONE" && last) break; throw e; }
      try { say && say(`Asking ${p.label.replace(/ \(.*\)/, "")} (${model})…`); const out = parseJSON(await p.chat(a.key, model, sys, user)); a.used = model;
        if (auto) { const memo = a.memo || (a.memo = {}); const was = memo.model; Object.assign(memo, { model, at: Date.now() }); if (was !== model && a.onMemo) a.onMemo(memo); } return out; }
      catch (e) {
        last = e;
        if (typeof console !== "undefined") console.warn("[ai]", p.label, model, e.code || e.name, e.message);
        if (e.code === "AI_DAILY" && p.dailyPerModel) { const memo = a.memo || (a.memo = {}); memo.day = Object.assign(memo.day || {}, { [model]: dayKey() }); if (memo.model === model) delete memo.model; if (a.onMemo) a.onMemo(memo); avoid.add(model); if (auto) continue; throw new Core.OpError("AI_DAILY", `Today's free requests for ${model} are used up. Set this playlist's model to Automatic to use your other Gemini models.`); }
        if (e.code === "AI_DAILY") throw e;
        const retryable = ["AI_TIMEOUT", "AI_BUSY", "AI_GONE", "AI_QUOTA", "AI_PARSE", "AI_HTTP"].includes(e.code);
        if (auto && retryable) { avoid.add(model); if (e.code !== "AI_PARSE") { const memo = a.memo || (a.memo = {}); memo.bad = Object.assign(memo.bad || {}, { [model]: Date.now() }); if (memo.model === model) delete memo.model; if (a.onMemo) a.onMemo(memo); } continue; }
        if (!auto && retryable) throw new Core.OpError(e.code, `${e.message} (${model}). In this playlist's settings, set the model to Automatic so the app can switch to one that's answering.`);
        throw e;
      }
    }
    throw new Core.OpError("AI_NONE", `None of your models gave a usable answer${last && last.message && last.code !== "AI_NONE" ? ` (last problem: ${last.message.split(/(?<=\.)\s/)[0].replace(/\.$/, "").replace(/^./, c => c.toLowerCase())})` : ""}. Try again later, or switch this playlist to Classic.`);
  },
  async interpret(ctx, text) {
    const user = `Read this playlist description and turn it into structure. Keep the user's intent; don't add requirements they didn't state.\n\nDescription:\n"""${text}"""\n\nReturn JSON exactly like:\n{"name":"a short playlist name if the description suggests one, else empty","summary":"one or two sentences restating the musical identity, in the description's language","include":[{"title":"","artist":""}],"references":[{"title":"","artist":""}],"referenceArtists":[""],"excludeArtists":[""],"excludeSongs":[{"title":"","artist":""}],"traits":{"genres":[""],"moods":[""],"keywords":["specific styles or scenes, e.g. lofi, amapiano, corridos tumbados"],"energy":"low|medium|high or empty","tempo":"slow|mid|fast or empty","bpm":[0,0],"era":[0,0],"languages":["es","en"],"notLanguages":[],"explicit":"any|clean|explicit","versions":false,"avoidHits":false,"preferHits":false}}\n\nRules: put a song in "include" only when the user clearly asks for it to be on the playlist. Songs mentioned as examples of the sound go in "references". Songs or artists mentioned as what they don't want go in the exclude lists. An example used to explain a problem (like "X is too mellow") is not a request to add X. Use [0,0] for bpm unless the user wrote a BPM number, and [0,0] for era unless they mention years or decades; when they give only a start year, use the current year as the end. Languages are ISO 639-1 codes; "languages" are the ones wanted, "notLanguages" the ones ruled out. Moods may use: ${Object.keys(MOODS).join(', ')}.`;
    return this.ask(ctx, "You turn playlist descriptions into structured requirements. Never invent songs. Reply with JSON only.", user, ctx.say);
  },
  async generate(ctx, opt) {
    const say = opt.onProgress || (() => {}); const pl = ctx.latest(); if (!pl) throw new Core.OpError("GONE", "This playlist was deleted.");
    const R = rules(pl, ctx.never); let found = 0, missing = [], skipped = [];
    for (let round = 0; round < 2 && found < opt.target && !(opt.stopped && opt.stopped()); round++) {
      const want = Math.min(40, opt.target - found + 8);
      say(round ? "Asking for a few more…" : `Asking ${PROVIDERS[ctx.ai.provider].label.replace(/ \(.*\)/, "")}…`);
      const cur = ctx.latest(); if (!cur) throw new Core.OpError("GONE", "This playlist was deleted.");
      const user = `${directionBlock(cur, ctx.never, ctx.getTrack)}\n\n${stateBlock(cur, ctx.getTrack)}\n\n${missing.length ? "These earlier suggestions couldn't be found in the catalog, so don't repeat them:\n" + missing.join("\n") + "\n\n" : ""}Recommend ${want} new songs that fit this playlist and aren't listed above. Return JSON: {"songs":[{"title":"","artist":"","why":"one short reason tied to the direction"}]}`;
      const j = await this.ask(ctx, SYS, user, say);
      const v = await verifyAll(songsOf(j && j.songs).slice(0, 50), R, Object.assign({ stopped: opt.stopped }, ctx), say, "Checking each song in the catalog");
      missing = [...new Set(missing.concat(v.missing))]; skipped = [...new Set(skipped.concat(v.skipped))];
      for (let i = 0; i < v.ok.length && found < opt.target; i += 8) { const r = await opt.onBatch(v.ok.slice(i, Math.min(i + 8, i + opt.target - found))); found += r.added; }
    }
    return { found, missing, skipped };
  },
  async fill(ctx, slots, opt = {}) {
    const say = opt.onProgress || (() => {}); const pl = ctx.latest(); const R = rules(pl, ctx.never);
    /* only waiting songs that meet the current direction are offered, checked as every route's last check is, on the same evidence */
    const all = Core.evidence(pl, ctx.getTrack).pending.filter(t => !blocked(t, R)).slice(-300);
    say("Checking the waiting songs against the direction…"); await gatherFor(all.slice().reverse(), R, ctx, { n: 16, rescue: 6 });
    const pend = all.filter(t => !finalCheck(t, pl, ctx.never, ctx.getTrack));
    say(`Asking ${PROVIDERS[ctx.ai.provider].label} to pick ${slots}…`);
    const user = `${directionBlock(pl, ctx.never, ctx.getTrack)}\n\n${stateBlock(pl, ctx.getTrack, { pendingIdx: pend })}\n\nThe playlist has ${slots} open spot${slots === 1 ? "" : "s"}. Fill them with the songs that fit best. Prefer numbers from the waiting list; only suggest new songs if not enough of them fit. Never pick anything that doesn't fit just to fill space. Return JSON: {"pick":[numbers],"new":[{"title":"","artist":"","why":""}]}`;
    const j = await this.ask(ctx, SYS, user, say);
    const picks = []; for (const n of arr(j && j.pick)) { const t = pend[(+n) - 1]; if (t && !picks.some(p => p.id === t.id) && picks.length < slots) picks.push({ id: t.id, rv: Core.relToken(pl, t.id) }); }
    let fresh = [], missing = [];
    const nu = songsOf(j && j.new);
    if (picks.length < slots && nu.length) { const v = await verifyAll(nu.slice(0, slots - picks.length + 5), R, Object.assign({ stopped: opt.stopped }, ctx), say, "Checking each song in the catalog"); fresh = v.ok.slice(0, slots - picks.length); missing = v.missing; }
    return { picks, fresh, missing };
  }
};

/* ---------- AI answers are untrusted: keep only the shapes the app expects ---------- */
const arr = x => (Array.isArray(x) ? x : []);
const str = x => (typeof x === "string" ? x : typeof x === "number" ? String(x) : "").trim().slice(0, 300);
const songsOf = x => arr(x).filter(it => it && typeof it === "object").map(it => Object.assign({ title: str(it.title), artist: str(it.artist), why: str(it.why) }, it.either === true ? { either: true } : {}, it.free === true ? { free: true } : {}, it.tentative === true ? { tentative: true } : {})).filter(it => it.title);
const namesOf = x => (typeof x === "string" ? x.split(/\s*,\s*/) : arr(x)).map(n => (n && typeof n === "object" ? str(n.name) : str(n))).filter(Boolean);
function cleanReading(j) {
  j = j && typeof j === "object" ? j : {}; const t = j.traits && typeof j.traits === "object" ? j.traits : {};
  const nums = x => (Array.isArray(x) && x.length >= 2 && x.slice(0, 2).every(n => Number.isFinite(+n)) ? [+x[0], +x[1]] : null);
  return { name: str(j.name).slice(0, 100), summary: str(j.summary), verifyNames: !!j.verifyNames,
    include: songsOf(j.include), references: songsOf(j.references), excludeSongs: songsOf(j.excludeSongs),
    referenceArtists: namesOf(j.referenceArtists), excludeArtists: namesOf(j.excludeArtists),
    maybeArtists: arr(j.maybeArtists).filter(c => c && typeof c === "object" && str(c.name)).map(c => ({ name: str(c.name), role: c.role === "ex" ? "ex" : "ref" })),
    traits: { genres: namesOf(t.genres), moods: namesOf(t.moods), keywords: namesOf(t.keywords), notStyles: namesOf(t.notStyles), languages: namesOf(t.languages), notLanguages: namesOf(t.notLanguages),
      energy: str(t.energy), tempo: str(t.tempo), explicit: str(t.explicit) || "any", bpm: nums(t.bpm), era: nums(t.era),
      versions: t.versions === true, avoidHits: t.avoidHits === true, preferHits: t.preferHits === true, gems: t.gems === true, crowd: t.crowd === true } };
}

/* ---------- reading → direction (shared by the Classic reader and the AI reader) ----------
   Every song and artist is looked up in the catalog first; anything that can't be found is reported, never invented. */
/* a pasted line with no clear title/artist split: the catalog's best match, kept only when its title or an artist's name is in the line */
async function freeFind(line) {
  const clean = x => Core.norm(x).replace(/[^\p{L}\p{N}\p{M}$ ]+/gu, " ").replace(/\s+/g, " ").trim(), loose = x => clean(x).replace(/(.)\1+/g, "$1");
  const L = " " + clean(line) + " ", LL = " " + loose(line) + " ";
  const inL = x => { const k = clean(x); return k.length >= 3 && L.includes(" " + k + " "); }, nearL = x => { const k = loose(x); return k.length >= 4 && LL.includes(" " + k + " "); };
  const ok = x => inL(Core.baseTitle(x.t) || x.t) && String(x.a || "").split(/;\s*/).some(a => inL(a) || nearL(a));
  /* the whole line, then the first word with each other name in it ("WGSU BigWan"): one misspelled name shouldn't sink the search */
  const words = clean(line).split(" "), names = line.split(/[,•·;]|\s+(?:and|y|&)\s+/).map(clean).filter(Boolean);
  const qs = [...new Set([words.join(" "), ...names.slice(1).map(n => words[0] + " " + n), ...names.slice(1).map(n => names[0] + " " + n), words.slice(0, 2).join(" ")])].filter(q => q.length >= 3).slice(0, 6);
  for (const q of qs) { const r = await Deezer.search(q, 10).catch(() => []); const hit = (r || []).find(ok);
    if (hit) { try { const full = await Deezer.track(hit.dz || String(hit.id).replace(/^dz:/, "")); return full || hit; } catch { return hit; } } }
  return null;
}
/* Reading a description again replaces what the previous reading filled in (audit 12 Dec 2026, §8.1); it used to be merged into
   it, so a form could keep "English" while the summary said "Nothing in English". dir.inferred records what the last reading
   added; before the next one, those values are taken back out, unless the user has changed them by hand since (then theirs stay).
   Values the user set by hand were never recorded, so they're never touched. */
const READ_LISTS = ["genres", "keywords", "notStyles", "moods", "langs", "notLangs"];
const READ_SCALARS = ["energy", "tempo", "bpm", "era", "explicit", "crowd", "instrumental", "versions", "avoidHits", "preferHits", "gems"];
const itemKey = x => (typeof x === "string" ? x : !x ? "" : x.id != null ? "id:" + x.id : "n:" + Core.norm(x.name || ""));
const banKey = x => (typeof x === "string" ? "n:" + Core.norm(x) : x && x.dz && x.dz.length ? "dz:" + x.dz[0] : "n:" + Core.norm((x && x.name) || ""));
const sameVal = (a, b) => JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);
function readSnapshot(st) { const d = st.dir, f = d.form || {}, ex = d.exclude || { artists: [], songs: [] };
  return { lists: Object.fromEntries(READ_LISTS.map(k => [k, (f[k] || []).map(itemKey)])), scalars: Object.fromEntries(READ_SCALARS.map(k => [k, f[k] === undefined ? null : JSON.parse(JSON.stringify(f[k]))])),
    refs: [...(d.refs || [])], must: [...(st.must || [])], artists: (d.artists || []).map(a => a.id), exSongs: [...(ex.songs || [])], exArtists: (ex.artists || []).map(banKey) }; }
function undoReading(st) {
  const d = st.dir, prev = d.inferred; if (!prev) return; const f = d.form = d.form || {}, has = (a, k) => (a || []).includes(k);
  for (const k of READ_LISTS) if ((prev.lists[k] || []).length) f[k] = (f[k] || []).filter(x => !has(prev.lists[k], itemKey(x)));
  for (const [k, v] of Object.entries(prev.scalars || {})) if (sameVal(f[k], v.after)) f[k] = v.before;
  d.refs = (d.refs || []).filter(id => !has(prev.refs, id)); if (st.must) st.must = st.must.filter(id => !has(prev.must, id) || has(st.mustLocked, id));
  d.artists = (d.artists || []).filter(a => !has(prev.artists, a.id));
  if (d.exclude) { d.exclude.songs = (d.exclude.songs || []).filter(id => !has(prev.exSongs, id)); d.exclude.artists = (d.exclude.artists || []).filter(a => !has(prev.exArtists, banKey(a))); }
}
async function applyReading(j, st, o = {}) {
  undoReading(st); const b = readSnapshot(st); let r;
  /* recorded even when the reading stops part-way, so what it did add is still known as the reading's, not the user's */
  try { r = await applyReading0(j, st, o); } finally { const a = readSnapshot(st), added = (x, y) => y.filter(k => !x.includes(k));
  st.dir.inferred = { lists: Object.fromEntries(READ_LISTS.map(k => [k, added(b.lists[k], a.lists[k])])),
    scalars: Object.fromEntries(READ_SCALARS.filter(k => !sameVal(b.scalars[k], a.scalars[k])).map(k => [k, { before: b.scalars[k], after: a.scalars[k] }])),
    refs: added(b.refs, a.refs), must: added(b.must, a.must), artists: added(b.artists, a.artists), exSongs: added(b.exSongs, a.exSongs), exArtists: added(b.exArtists, a.exArtists) }; }
  return r;
}
async function applyReading0(j, st, o = {}) {
  j = cleanReading(j);
  const say = o.say || (() => {}), d = st.dir, missing = [], unchecked = [], strict = !!j.verifyNames;
  d.exclude = d.exclude || { artists: [], songs: [] }; d.form = d.form || {};
  const look = async (it, into) => { if (!it || !it.title) return; say(`Looking up ${it.title}…`); const label = it.artist ? `${it.title} — ${it.artist}` : it.title;
    let t = null; try { t = it.artist ? await Cat.resolve(it.title, it.artist) : null; if (!t && it.either) t = await Cat.resolve(it.artist, it.title); if (!t && it.free) t = await freeFind(it.title); } catch { unchecked.push(label); return; }
    /* a tentative pair ("雨の日 - しっとり" may be a request, not a song) that the catalog doesn't know is dropped without a word */
    if (!t) { if (!it.tentative) missing.push(label); return; }
    if (o.keep) o.keep(t); if (![d.refs, st.must, d.exclude.songs].some(a => a.includes(t.id))) into.push(t.id); };
  for (const it of (j.include || []).slice(0, 40)) await look(it, st.must);
  for (const it of (j.references || []).slice(0, 20)) await look(it, d.refs);
  for (const it of (j.excludeSongs || []).slice(0, 20)) await look(it, d.exclude.songs);
  const capd = n => /^[A-Z0-9$¡¿]/.test(n) || /[A-Z]/.test(n.slice(1));
  /* exact name first; a first name or short form of a very well-known artist ("Kanye", "Yankee") is that artist */
  const OFF = {}; const artist = async (n, minFans) => { try { say(`Looking up ${n}…`); const a = await Deezer.artistByName(n, minFans); if (a) return a;
    const k = Core.norm(n); if (k.length < 3) return null; const r = await Deezer.artists(n, 6).catch(() => []);
    const loose = r.filter(x => { const nm = Core.norm(x.name); return x.fans >= Math.max(minFans, 1500000) && (nm.startsWith(k + " ") || nm.endsWith(" " + k)); }).sort((x, y) => y.fans - x.fans)[0];
    return loose || null; } catch { return OFF; } };
  for (const n of (j.referenceArtists || []).filter(Boolean).slice(0, 15)) { const a = await artist(n, strict ? (capd(n) ? 1000 : 10000) : 0); if (a === OFF) unchecked.push(n); else if (a) { if (!d.artists.some(x => x.id === a.id)) d.artists.push({ id: a.id, name: a.name }); } else missing.push(n); }
  /* an artist to leave out is saved by ID once it's found; a name that can't be checked right now stays a plain
     name (exact full-name match only) and the editor offers to pick the artist later */
  const ban = a => Arts.add(d.exclude.artists, { name: a.name, dz: [a.id] });
  for (const n of (j.excludeArtists || []).filter(Boolean).slice(0, 40)) {
    const a = await artist(n, strict ? (capd(n) ? 500 : 5000) : 0);
    if (a === OFF) { if (!strict || capd(n)) Arts.add(d.exclude.artists, n); else unchecked.push(n); }
    else if (a) ban(a); else if (!strict) Arts.add(d.exclude.artists, n); else missing.push(n); }
  for (const c of (j.maybeArtists || []).slice(0, 10)) { const a = await artist(c.name, 30000); if (!a || a === OFF) continue;
    if (c.role === "ex") ban(a); else if (!d.artists.some(x => x.id === a.id)) d.artists.push({ id: a.id, name: a.name }); }
  const tr = j.traits || {}, f = d.form; const gl = o.genres || [];
  for (const n of (tr.genres || []).filter(Boolean)) { const g = gl.find(x => Core.norm(x.name) === Core.norm(n)); const item = g ? { id: g.id, name: g.name } : { id: null, name: n };
    const have = (f.genres || []).find(x => Core.norm(x.name) === Core.norm(item.name)); if (!have) f.genres = [...(f.genres || []), item]; else if (!have.id && item.id) have.id = item.id; }
  /* moods the app knows become moods; any other word is kept as a style keyword instead of a mood it can't use */
  for (const m0 of (tr.moods || []).filter(Boolean)) { const m = Object.keys(MOODS).find(k => Core.norm(k) === Core.norm(m0));
    if (m) { if (!(f.moods || []).includes(m)) f.moods = [...(f.moods || []), m]; } else if (!/^\d+$/.test(m0) && !(f.keywords || []).includes(m0.toLowerCase())) f.keywords = [...(f.keywords || []), m0.toLowerCase()]; }
  for (const k of (tr.keywords || []).filter(Boolean)) if (!(f.keywords || []).includes(k)) f.keywords = [...(f.keywords || []), k];
  for (const k of (tr.notStyles || []).filter(Boolean)) if (!(f.notStyles || []).includes(k)) f.notStyles = [...(f.notStyles || []), k];
  if (["low", "medium", "high"].includes(tr.energy)) f.energy = tr.energy;
  /* strict filters only from what the description literally says: a BPM number, or years/decades */
  const txt = String(o.text || d.text || ""), CUR = new Date().getFullYear();
  const saysBpm = /\d{2,3}\s*(?:-|–|to|a)?\s*\d{0,3}\s*bpm/i.test(txt), saysYears = /\b(?:19|20)\d{2}\b|\b\d0'?s\b|\blos \d0\b|\b(?:recent|new|latest|nuev[oa]s|recientes|throwback|old school|clasicos|clásicos)\b/i.test(txt);
  if (Array.isArray(tr.bpm) && +tr.bpm[0] > 30 && +tr.bpm[1] >= +tr.bpm[0] && (strict || saysBpm)) { f.bpm = [+tr.bpm[0], +tr.bpm[1]]; f.tempo = ""; } else if (["slow", "mid", "fast"].includes(tr.tempo)) { f.tempo = tr.tempo; f.bpm = null; }
  if (Array.isArray(tr.era) && (+tr.era[0] > 1900 || +tr.era[1] > 1900) && (strict || saysYears)) {
    let end = +tr.era[1] > 1900 ? +tr.era[1] : 2100; if (!strict && end < CUR && end >= CUR - 2 && !new RegExp("\\b" + end + "\\b").test(txt)) end = CUR;
    f.era = [+tr.era[0] > 1900 ? +tr.era[0] : 1900, end]; }
  const iso = x => String(x || "").slice(0, 2).toLowerCase();
  for (const l of (tr.languages || []).map(iso).filter(l => Cat.LANG_NAMES[l])) if (!(f.langs || []).includes(l)) f.langs = [...(f.langs || []), l];
  for (const l of (tr.notLanguages || []).map(iso).filter(l => Cat.LANG_NAMES[l])) if (!(f.notLangs || []).includes(l)) f.notLangs = [...(f.notLangs || []), l];
  f.notLangs = (f.notLangs || []).filter(l => !(f.langs || []).includes(l));
  if (tr.explicit === "clean" || tr.explicit === "explicit") f.explicit = tr.explicit;
  if (tr.crowd || asks(txt, CROWD)) f.crowd = true;
  if (tr.instrumental || (G.Reader && G.Reader.isInstrumental ? G.Reader.isInstrumental(txt) : /\b(instrumental(es)?|no vocals?|without vocals|no singing|sin (letra|voz|vocales|cantar)|no lyrics|without lyrics)\b/i.test(txt))) f.instrumental = true;
  if (tr.versions) f.versions = true; if (tr.avoidHits) { f.avoidHits = true; f.preferHits = false; }
  if (tr.gems || /\b(hidden gems?|underground|deep cuts?|lesser[- ]known|obscure|under the radar|joyitas?|poco conocid[oa]s?)\b/i.test(txt)) { f.gems = true; f.avoidHits = true; f.preferHits = false; } if (tr.preferHits && !f.avoidHits) f.preferHits = true;
  return { summary: j.summary || "", missing: [...new Set(missing)], unchecked: [...new Set(unchecked)] };
}

const API = { moodsAside, MOODS, artistLangs, artistLyricLang, finalCheck, finalOk, earClauses, lookupWithin, earDecides, earVerdict, earListen, EAR_STYLES, asks, SLOWJAM, styleRelation, memberOf, memberIn, shadowAudio, shadowOn, allowedNow, fillRank, fillTaker, requestFit, traceOf, runTrace, dropTrace, simWhy, styleOkAt, styleEvidence, exclusionOut, recTagChecks, eraVerdict, tempoFit, shuffle, seedSongs, neutralRej, compatRej, routesOf, takenKeys, penalty, rejPenalty, penalties, featuresFor, songTagsFor, songSim, featSim, camelot, tonesOf, directionOf, dirFit, directionWords, TONES, partsOf, pseudoArtist, soundTags, workingModel, applyReading, cleanReading, Classic, styleProfile, styleFit, stylesFor, MBQ, scenesFor, kbOf, wantStyles, tagSim, ART, AI, PROVIDERS, MOODS, ENERGY, TEMPO, rules, eligible, blocked, langVerdict, buildProfile, fitOf, directionBlock, stateBlock, parseJSON, featuresFor, langsFor, vibe, reasonsOf, crowdQueries, crowdOrder};
G.Engines = API;
/* the written request: words this file reads straight from the text count as understood when the reader says what it couldn't use */
if (G.Reader && G.Reader.alsoRead) G.Reader.alsoRead(NOVELTY, OCCASION, CROWD, HOLIDAY, FUSION);
if (typeof module !== "undefined") module.exports = API;
})(typeof window !== "undefined" ? window : globalThis);
