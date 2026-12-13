/* MIXER — Classic description reader. Rule-based (no AI): reads a typed description in English or Spanish
   and returns the same structure the AI reader returns, so both feed the same preview and the same engine.
   Names it finds are only candidates; the app verifies every one against the catalog before using it. */
(function (G) {
"use strict";
const CUR = new Date().getFullYear();
/* letters NFKD leaves whole are folded the way Core.fold folds them ("nhạc đỏ" reads as "nhac do") */
const FOLD = { "ø": "o", "ß": "ss", "æ": "ae", "œ": "oe", "ł": "l", "đ": "d", "ð": "d", "þ": "th", "ı": "i" };
/* accents off one character at a time, and only where that keeps the length (Hangul and ligatures stay as they are): positions found
   in folded text then point at the same place in the text as typed */
const deacc = s => String(s || "").replace(/[\s\S]/gu, ch => { const d = ch.normalize("NFKD").replace(/[̀-ͯ]/g, ""); return d.length === ch.length ? d : ch; }).toLowerCase().replace(/[øßæœłđðþı]/g, c => FOLD[c]).replace(/[’`´]/g, "'");
/* "no solo X, también Y" and "not only X but Y" ask for both; "no wave" and "no melody trap" are genres (audit 12 Dec 2026) */
const NOT_NEG = "(?!\\s+(?:solo|solamente|nomas|only|just|merely|wave|melody trap)\\b)";
const NEG = new RegExp(String.raw`(?:^|\b)(anything but|everything but|all but|other than|apart from|aside from|lo que sea menos|cualquier cosa menos|todo menos|no quiero|no more|don'?t want|do not want|no${NOT_NEG}|not${NOT_NEG}|nothing|without|sin|nada|ni|never|nunca|avoid|avoiding|skip|except|excepto|excluding|minus|zero|don'?t|hate|odio|evita|evitar|menos|ningun[oa]?|cero|less)\b[^,]*$`);
/* Spanish often puts the "no" after the thing: "reguetón no, trap latino sí" */
/* ("no?" at the end is a tag question, "right?", not a negation) */
const POSTNEG = /^\s*(?:no|nah|nope)(?:\s+(?:me gustan?|gracias|thanks|please|por favor))?\s*(?=[,.;:!]|$)/, POSTYES = /^\s*(?:si|yes|please|por favor)\s*(?=[,.;:!?]|$)/;
/* where a negation stops reaching: the clause, then the last comma, then a colon that follows something ruled out ("no es reguetón:
   es trap latino"); a colon right after the cue ("excluding: reggaeton") keeps the cue */
function negSeg(low, c, i) { let s0 = c.s, seg = low.slice(c.s, i); const comma = seg.lastIndexOf(","); if (comma >= 0) { seg = seg.slice(comma + 1); s0 += comma + 1; }
  const colon = seg.lastIndexOf(":"); if (colon >= 0) { const before = seg.slice(0, colon), nm = NEG.exec(before); if (!nm || /[a-z0-9]/.test(before.slice(nm.index + nm[1].length))) { seg = seg.slice(colon + 1); s0 += colon + 1; } }
  return { seg, s0 }; }
const OK_AFTER = /^\s*(?:is|are|es|son|esta|estan|also|tambien|too)?\s*(?:fine|ok|okay|bien|vale|allowed|welcome|permitid[oa]s?|bienvenid[oa]s?)\b/;
const GENRES = [
  [/\b(reggaeton|regueton|reguetton|reggaton|regeton|regaeton|reggeaton|regeaton|regaton|reggaetton|perreo|dembow|urbano latino|musica urbana|latin urban)\b/, "Reggaeton"], [/\b(latin|latino|latina|latinos|musica latina|latin music)\b/, "Latin Music"],
  [/\bsalsa\b/, "Salsa"], [/\bcumbias?\b/, "Cumbia"], [/\b(regional mexicano|corridos?|corridos tumbados|tumbados?|banda(?! de\b)|mariachi|nortenos?|sierrenos?)\b/, "Traditional Mexicano"],
  [/\b(rap|hip[ -]?hop|trap|drill|grime|boom bap)\b/, "Rap/Hip Hop"], [/(?<![kjc]-?)\bpop\b/, "Pop"], [/\b(rock|punk|grunge|pop punk)\b/, "Rock"],
  [/\b(edm|dance music|dance-pop|house(?! (party|parties|music party|warming))|club music|eurodance)\b/, "Dance"], [/\b(electro|electronic|electronica|techno|trance|dubstep|drum and bass|dnb)\b/, "Electro"],
  [/\b(r&b|rnb|r ?n ?b|r and b)\b/, "R&B"], [/\b(soul|(?<!brazilian |baile |brasil |brazil )funk(?! carioca)|motown|disco)\b/, "Soul & Funk"], [/\b(alternative|alt|indie)\b/, "Alternative"],
  [/\b(reggae|dancehall)\b/, "Reggae"], [/\bjazz\b/, "Jazz"], [/\bcountry\b/, "Country"], [/\b(classical|clasica|orchestral|opera)\b/, "Classical"], [/\b(metal|metalcore|heavy metal)\b/, "Metal"],
  [/\b(afrobeats?|afro ?pop|amapiano|afro house|african)\b/, "African Music"], [/\b(k-?pop|j-?pop|c-?pop|asian|anime)\b/, "Asian Music"],
  [/\b(brazilian|brasil|brazil|brasileir[oa]|funk carioca|baile funk|sertanejo|pagode|bossa nova|mpb|forro)\b/, "Brazilian Music"], [/\bblues\b/, "Blues"], [/\bfolk\b/, "Folk"],
  [/\b(christian|gospel|worship|cristiana?|alabanza)\b/, "Christian"], [/\b(soundtracks?|film music|movie music|game music|ost)\b/, "Films/Games"]
];
const MOODS = [
  [/\b((?<!dinner |cocktail |tea |garden |book |slumber |pajama |pijama |sleepover )part(y|ies)|(?<!cena |cena de )fiesta|pregame|pre-game|turn up|club|perreo|rumba|jangueo|janguear|bellaqueo|antro|discoteca|carrete|parrandas?|vacil[oó]n)\b/, "Party"],
  [/\b(hype|hyped|pump(ed)? up|intense|aggressive|bangers?|turnt|hard[- ]hitting|motivat\w*)\b/, "Hype"],
  [/\b(workout|gym|training|running|cardio|entreno|entrenar|ejercicio|correr)\b/, "Workout"],
  [/\b(chill|chilling|relax\w*|calm|laid[- ]back|lo-?fi|tranquil[oa]|easy listening|unwind|sunday morning)\b/, "Chill"],
  [/\b(romantic|romantic[oa]|love songs?|canciones de amor|date night|enamorad[oa]s?|cita|slow jams?|baladas?|ballads?)\b/, "Romantic"],
  [/\b(sad|tristes?|heartbreak|heartbroken|despecho|melanchol\w*|melancol\w*|crying|llorar|breakup|ruptura)\b/, "Sad"],
  [/\b(dark|oscur[oa]|moody|sinister|eerie|gloomy)\b/, "Dark"],
  [/\b(feel[- ]good|happy|feliz|alegre|sunny|summer|verano|playa|beach|cheerful|good vibes|buena vibra|buen rollo|positive|positiv[oa])\b/, "Feel-good"],
  [/\b(sexy|sensual|seductive|bellac[oa]|intimate|intim[oa])\b/, "Sensual"],
  [/\b(focus|study|studying|estudiar|concentrat\w*|deep work|coding)\b/, "Focus"],
  [/\b(danceable|bailable|bailables|to dance|para bailar|groovy|groove|dance ?floor|pista|bailar|dance (?:songs|tracks|hits|jams))\b/, "Danceable"]
];
const ENERGY = [[/\b(high[- ]energy|energetic|energetic[oa]|enérgic[oa]|energic[oa]|upbeat|lively|fast[- ]paced|alta energia|movid[oa]s?|explosive|power)\b/, "high"],
  [/\b(low[- ]energy|mellow|soft|gentle|quiet|suaves?|tranquil[oa]s?|baja energia|calmad[oa]s?)\b/, "low"], [/\b(mid[- ]energy|medium energy|moderate energy|energia media)\b/, "medium"]];
const TEMPO = [[/\b(fast|rapid[oa]s?|uptempo|up-tempo|quick|acelerad[oa]s?)\b(?! paced)/, "fast"], [/\b(slow|lent[oa]s?|downtempo|down-tempo)\b(?!ed)/, "slow"], [/\b(mid-?tempo|medium tempo|tempo medio)\b/, "mid"]];
const LANGS = [[/\b(spanish|espanol|castellano|en espanol|latin lyrics)\b/, "es"], [/\b(english|ingles|en ingles)\b/, "en"], [/\b(portuguese|portugues|em portugues)\b/, "pt"],
  [/\b(french|frances|francais)\b/, "fr"], [/\b(italian|italiano)\b/, "it"], [/\b(german|aleman|deutsch)\b/, "de"], [/\b(korean|coreano|k-?pop)\b/, "ko"], [/\b(japanese|japones|j-?pop)\b/, "ja"],
  [/\b(chinese|chino|mandarin|c-?pop)\b/, "zh"], [/\b(russian|ruso)\b/, "ru"], [/\b(arabic|arabe)\b/, "ar"], [/\b(hindi|bollywood)\b/, "hi"]];
const FUNCW = new Set("pa pa' pal la el lo los las de del al a en y o u e un una mi tu su se te me que".split(" "));
const INSTR = /\b(instrumentales|instrumentals?|(?:no|without|sin) (?:vocals?|lyrics|singing|words|letras?|voz|vocales|cantar|palabras)\b(?!\s+(?:about|that|with|on|sobre|de|que|con|vulgar\w*|explicit\w*|groser\w*|fuertes?|mal[ao]s?|suci[ao]s?|obscen\w*|sexual\w*|violent\w*|fe[ao]s?)\b))/;
const ANYLANG = /\b(any language|all languages|any languages|cualquier idioma|todos los idiomas|whatever language|any lang)\b/;
const BILINGUAL = /\b(spanglish|bilingual|bilingue)\b/;
const HITS_AVOID = /\b(overplayed|over-played|mainstream|top 40|radio hits?|viral|tiktok|snippets?|too popular|super popular|quemad[oa]s?|trillad[oa]s?)\b/;
const HITS_NICHE = /\b(underground|deep cuts?|hidden gems?|lesser[- ]known|less known|niche|obscure|joyitas?|poco conocid[oa]s?|under the radar|b-sides?)\b/;
const HITS_PREFER = /\b(hits|top hits|popular|chart|charting|exitos|famous|famos[oa]s|bangers everyone knows|well[- ]known|conocid[oa]s)\b/;
const CLEAN = /\b(clean|family[- ]friendly|kid[- ]friendly|kids|radio edit|sin groserias|sin malas palabras|para ninos|no explicit|no swearing|no cursing)\b/;
const EXPLICIT = /\b(explicit|uncensored|dirty versions?)\b/;
const VERSIONS = /\b(remix(es)?|live versions?|en vivo|sped[- ]up|slowed|acoustic|acustic[oa]s?|covers?)\b/;
const THROWBACK = /\b(throwbacks?|old ?school|oldies|classics|clasicos|retro|vieja escuela|(?:reggaet?on|regg?ae?ton|reggeaton|reguet?on|perreo|dembow|musica|canciones|temas|rock|salsa|merengue|bachata|cumbia|pop|rap|trap|baladas?)\s+(?:viej[oa]s?|antigu[oa]s?|de antes))\b/;
/* common spellings of reggaetón the genre list doesn't hold */
const REGG_ALT = /\b(regueton|reguetton|reggaton|regeton|regaeton|reggeaton|regeaton|regaton|reggaetton)\b/, REGG_ONLY = new RegExp(`^(?:${REGG_ALT.source})$`);
const RECENT = /\b(recent|new music|new songs|newest|latest|current|nuev[oa]s|recientes|actuales|de ahora|fresh|this year|este ano)\b/;
const FILLER = new Set("the a an some songs song music tracks track stuff things vibes vibe artists artist bands band singers people like and or y o e de del la el los las con with by from of en mas more other otros otras canciones cancion musica temas tema artistas cosas rollo tipo estilo as such similar to also too even just only really very".split(" "));
const CUE_REF = /\b(like|similar to|such as|in the style of|sounds? like|think|influenced by|inspired by|e\.?g\.?|for example|parecid[oa]s? a|como|tipo|estilo|onda|al estilo de|rollo|artists? like|songs? like|references?|reference|vibes? (?:of|like)|from artists like|similar a|influencias? de|songs by|music by|tracks by|canciones de|musica de|temas de|artists such as)(?![A-Za-z0-9À-ÿ])\s*[:]?\s*/g;
const CUE_MUST = /\b(must (?:have|include|be on it)|has to have|have to include|include|including|add|make sure (?:to (?:add|include))?|needs?|with|incluye|incluir|incluya|que tenga|tiene que tener|agrega|agregar|anade|pon|ponle|que este|que esten)(?![A-Za-z0-9À-ÿ])\s*[:]?\s*/g;
const CUE_EX = new RegExp(String.raw`\b(anything but|everything but|other than|apart from|aside from|cualquier cosa menos|lo que sea menos|todo menos|no${NOT_NEG}|not${NOT_NEG}|without|nothing (?:by|from)|except|excluding|exclude|avoid|skip|ban|never|hate|sin|nada de|excepto|menos|ni|tampoco|neither|nor|odio|evita|evitar|cero|zero)(?:\s*:)?\s+`, "g");
const CUE_BACK = /,\s*(?:es|son|is|are|it'?s|it is|solo|solamente|only|just|instead|en cambio|mas bien)\s/;
const COMMON = new Set(("i you he she it we they me him her us them my your his its our their this that these those what which who whom whose when where why how all any both each few more most other some such no nor not only own same so than too very can will just don should now one two three first last new old good bad great best better high low big small long short little right left real true false hot cool nice sweet hard soft light heavy fast slow loud quiet happy sad fun funny joke jokes silly cringe corny cheesy generic boring basic typical random weird strange classic modern fresh clean dirty dark bright warm cold summer winter spring fall day night morning evening weekend time year years life love heart world man woman girl boy baby people friends family home house car road city street beach sun moon star fire water rain wind sky way thing things stuff something anything everything nothing someone anyone everyone song songs track tracks hit hits album albums artist artists band bands singer rapper producer music sound sounds beat beats vibe vibes mood energy playlist list mix set radio video tiktok snippet snippets anthem anthems throwback throwbacks must should could would might may also even still again ever never always sometimes often maybe please thanks hello hey yes yeah okay ok fine well much many lot lots kind sort type style feel feeling think want need like make get go come see know take give find tell ask work play put keep let begin seem help show hear run move live believe bring happen write sit stand lose pay meet include continue set learn change lead understand watch follow stop create speak read spend grow open walk win offer remember consider appear buy wait serve die send expect build stay fall cut reach kill remain suggest raise pass sell require report decide pull " +
  "yo tu el ella nosotros ustedes ellos mi mis su sus nuestro que cual quien cuando donde como todo todos nada algo alguien nadie bueno buena malo mala mejor peor alto bajo grande pequeno nuevo nueva viejo vieja rapido lento suave fuerte feliz triste caliente frio dia noche manana tarde semana ano anos vida amor corazon mundo hombre mujer chica chico gente amigos familia casa carro calle playa sol luna fuego agua cancion canciones tema temas musica artista artistas sonido ritmo vibra lista algo cosas tipo estilo onda rollo sin con para por pero tambien muy mas menos solo siempre nunca ahora hoy").split(" "));
const MONTHS = /^(january|february|march|april|may|june|july|august|september|october|november|december|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)$/;

function lexiconWord(w) {
  const x = deacc(w).trim(); if (!x) return true; if (FILLER.has(x) || COMMON.has(x)) return true;
  return [...GENRES, ...MOODS, ...ENERGY, ...TEMPO, ...LANGS].some(([re]) => new RegExp("^(?:" + re.source.replace(/^\\b|\\b$/g, "") + ")$").test(x)) ||
    HITS_AVOID.test(x) || HITS_NICHE.test(x) || HITS_PREFER.test(x) || CLEAN.test(x) || VERSIONS.test(x) || THROWBACK.test(x) || RECENT.test(x) || /\d/.test(x) || MONTHS.test(x) ||
    /\b(energy|tempo|bpm|mood|years?|anos?|decadas?|decades?|languages?|idiomas?|lyrics|letras|playlist|lista|songs?|canciones|vibes?|hits?|beats?|sound|sonido|anthems?|himnos?|feel|sentir|night|noche|day|dia|morning|manana|weekend|finde)\b/.test(x);
}
function clauses(text) {
  const out = []; const re = /[^.!?;\n]+/g; let m;
  while ((m = re.exec(text))) { const parts = m[0].split(/\b(?<!(?:anything|everything|all|nothing|todo|nada) )(?=but |pero |however |sino |aunque )/); let off = m.index; for (const p of parts) { out.push({ s: off, e: off + p.length }); off += p.length; } }
  return out;
}
/* find every match of re; return {val, neg, allowed} per hit, judging negation inside its own comma-separated segment */
/* the parts of the text some rule used, collected while read() runs, so the rest can be reported as not understood */
let SPANS = null, NEGHITS = null; const ALSO = []; const alsoRead = (...res) => { for (const re of res) if (re instanceof RegExp) ALSO.push(new RegExp(re.source.normalize("NFKD").replace(/[\u0300-\u036f]/g, ""), "i")); };
const used = (a, b) => { if (SPANS && b > a) SPANS.push([a, b]); };
const markAll = (low, re) => { const g = new RegExp(re.source, "g" + (re.flags.includes("u") ? "u" : "")); let m; while ((m = g.exec(low))) { used(m.index, m.index + m[0].length); if (!m[0].length) g.lastIndex++; } };
const took = x => { used(x.i, x.i + x.m[0].length); if (x.negAt >= 0) used(x.negAt, x.i); };
function foldMap(raw, low) {
  if (raw.length === low.length) return null;
  const L2R = []; let i = 0; for (const ch of raw) { const d = deacc(ch); for (let k = 0; k < d.length; k++) L2R.push(i); i += ch.length; }
  if (L2R.length !== low.length) return null; L2R.push(raw.length); return L2R;
}
const rawSlicer = (raw, FM) => (a, e) => { if (!FM) return raw.slice(a, e); const s0 = FM[Math.min(a, FM.length - 1)]; let j = e; while (j < FM.length - 1 && FM[j] === FM[e - 1]) j++; return raw.slice(s0, FM[j]); };
const lowOfRaw = (FM, n) => { if (!FM) return k => k; const R = new Int32Array(n + 1).fill(-1); for (let k = FM.length - 1; k >= 0; k--) R[FM[k]] = k; for (let k = n - 1; k >= 0; k--) if (R[k] < 0) R[k] = R[k + 1]; return k => R[Math.min(k, n)]; };
function hits(low, re, cls, quiet) {
  const g = new RegExp(re.source, "g"); const res = []; let m;
  while ((m = g.exec(low))) {
    const i = m.index, c = cls.find(c => i >= c.s && i < c.e) || { s: 0 }, { seg, s0 } = negSeg(low, c, i), end = i + m[0].length;
    const after = low.slice(end, end + 24);
    const ok = OK_AFTER.exec(after); if (ok) used(end, end + ok[0].length);
    const nm = NEG.exec(seg), pn = !nm && !ok && POSTNEG.exec(low.slice(end)), py = !nm && !pn && POSTYES.exec(low.slice(end));
    if (pn) used(end, end + pn[0].length); if (py) used(end, end + py[0].length);
    const x = { m, i, neg: !!nm || !!pn, negAt: nm ? s0 + nm.index : -1, allowed: !!ok }; res.push(x);
    /* a ruled-out phrase counts as read only where a rule takes it (took); the rest are said back as not used */
    if (x.neg && !x.allowed) { if (NEGHITS) NEGHITS.push(x); } else if (!quiet || x.allowed) used(i, i + m[0].length);
    if (m[0].length === 0) g.lastIndex++;
  }
  return res;
}
/* what follows a "no" that is not a name (audit 12 Dec 2026): a theme ("not about grief", "no sobre el duelo"), the listener's own history
   ("no songs I already know") and a kind of song in lowercase ("not a wedding song"). Said back as not used instead. */
const NOT_NAME = [/^(?:about|sobre|acerca de|regarding|de que|que hablen? de|que traten? de|que sean? de)\b/i,
  /^(?:(?:songs?|tracks?|canciones|temas)\s+)?(?:(?:that|which|que)\s+)?(?:i|we|you)\s+(?:already\s+|don'?t\s+|do not\s+|never\s+)?(?:know|knew|heard|hear|like|love|hate|have heard|listen(?:ed)? to)\b/i,
  /^(?:(?:canciones|temas)\s+)?(?:que\s+)?(?:ya|yo)\s+(?:conozco|me\s+s[eé]|escuch\w*|he\s+escuchado|o[ií]\w*)\b/i,
  /^(?:a|an|un|una)\s+[^A-ZÁÉÍÓÚÑÜ]*\s(?:songs?|tracks?|tunes?|canci[oó]n(?:es)?|temas?)$/];
function splitNames(chunk) {
  const lead = /^(?:ni|nor|neither|tampoco|i (?:want|need|like|love|wanna|mean)|we (?:want|need)|give me|gimme|quiero|queremos|dame|me gustan?|something|some|more|a few|a bunch of|lots of|mostly|mainly|just|only|maybe|especially|sobre todo|mucho|mucha|the music of|music by|songs by|canciones de|musica de|temas de|stuff by|artists like|songs like|canciones|songs)\s+/i;
  const tail = /\s+(?:vibes?|type(?: of)?|style|energy|songs?|music|stuff|canciones|musica|tracks|either|tampoco|too|also)$/i;
  return chunk.split(/\s*(?:,|\/|&| and | y | or | o | e | ni | nor | plus | as well as |\+)\s*/i).map(x => {
    x = x.trim().replace(/^["“”'‘]+|["“”'‘]+$/g, "").trim(); let y;
    if (NOT_NAME.some(re => re.test(x))) return ""; x = x.replace(/^(?:es|son|is|are|it'?s|it is|they'?re|they are)\s+/, "");
    while ((y = x.replace(lead, "").replace(tail, "")) !== x) x = y.trim();
    return x;
  }).filter(x => x && x.length >= 2 && x.split(/\s+/).length <= 5 && !lexiconWord(x) && !x.split(/\s+/).every(w => lexiconWord(w)));
}

/* any genre from the bundled MusicBrainz list (2,200+), matched by n-grams; spacing, hyphens and plurals don't matter */
let GKEY = null; const gk = s => deacc(s).replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");
const AMBIG = new Set(["house", "garage", "swing", "march", "beat", "bass", "noise", "chill", "dance", "christmas", "holiday", "comedy", "lounge", "space", "dark", "hardcore", "cabaret", "opera", "children's music", "industrial", "folklore", "cuarteto", "axé", "glitch", "meditation", "spanish reggae"]);
const CLEAR = new Set(["house", "garage", "swing", "christmas", "holiday", "comedy", "lounge", "hardcore", "cabaret", "opera", "industrial", "folklore", "cuarteto", "axé", "glitch", "meditation"]);
const MUSICW = /^(songs?|music|tunes|tracks|hits|playlist|canciones|musica|cancion|temas|classics|carols)$/;
function genreIndex() {
  if (GKEY) return GKEY; const L = (typeof globalThis !== "undefined" && globalThis.GENRES) || (typeof require !== "undefined" ? (() => { try { return require("../data/genres.js"); } catch { return []; } })() : []);
  GKEY = new Map(); for (const g of L) { const k = gk(g); if (k.length >= 3 && !GKEY.has(k)) GKEY.set(k, g); }
  /* the scene map's tags are style words too ("deutschrap", "plena", "show tunes") */
  const SCN = (typeof globalThis !== "undefined" && globalThis.Scenes) || (typeof require !== "undefined" ? (() => { try { return require("../data/scenes.js"); } catch { return null; } })() : null);
  /* (phrases with "en español" are left to the Spanish rewrites above, which also keep the language) */
  if (SCN) for (const sc of Object.values(SCN.SCENES)) for (const t of sc.tags) { const k = gk(t); if (k.length >= 3 && !GKEY.has(k) && !/ en espa(n|ñ)ol$/.test(t)) { const sing = gk(String(t).split(/\s+/).map(w => (w.length > 4 && /s$/.test(w) && !/ss$/.test(w) ? w.slice(0, -1) : w)).join(" ")); if (!GKEY.has(sing)) GKEY.set(k, t); } }
  return GKEY;
}
function findGenres(low, cls) {
  const idx = genreIndex(); if (!idx.size) return [];
  const toks = []; const re = /[a-z0-9&'-]+/g; let m; while ((m = re.exec(low))) toks.push({ w: m[0], i: m.index });
  const out = []; const used = new Set();
  for (let n = 4; n >= 1; n--) for (let i = 0; i + n <= toks.length; i++) {
    if ([...Array(n).keys()].some(k => used.has(i + k))) continue;
    const words = toks.slice(i, i + n).map(t => t.w); let g = idx.get(gk(words.join(" ")));
    if (!g) g = idx.get(gk(words.map(w => (w.length > 4 && /s$/.test(w) && !/ss$/.test(w) ? w.slice(0, -1) : w)).join(" ")));
    /* an ambiguous word counts when it's clearly about music: "christmas songs", "house music", "lounge tracks" */
    if (!g) continue; if (n > 1 && words.every(w => FUNCW.has(w) || NEGW.has(w))) continue; /* "pa la" (Spanish, "to the") isn't the genre pala, "not a" isn't nóta */
    if (n === 1 && AMBIG.has(g) && !(CLEAR.has(g) && toks[i + 1] && MUSICW.test(toks[i + 1].w))) continue;
    if (n === 1 && gk(g) === "banda" && ((toks[i + 1] && /^(de|favorita|nueva|que|mas|más)$/.test(toks[i + 1].w)) || (toks[i - 1] && /^(una|mi|tu|su|esta|esa|otra|la|cualquier)$/.test(toks[i - 1].w)))) continue;
    const at = toks[i].i, end = toks[i + n - 1].i + toks[i + n - 1].w.length, c = cls.find(c => at >= c.s && at < c.e) || { s: 0 }, { seg } = negSeg(low, c, at);
    const neg = NEG.test(seg) || POSTNEG.test(low.slice(end));
    for (let k = 0; k < n; k++) used.add(i + k); out.push({ g, neg }); if (SPANS) SPANS.push([at, end]);
  }
  return out;
}
/* "ULTIMATE RAGE - HUSSVRX, 222.222t, WGSU - 8deuceee7, BigWan and Pégale Papá - Los Plebeyos, Celso Piña":
   between two dashes, the last name is the next song's title and the ones before it are the previous song's artists */
/* found on the text as typed (titles keep their own words); tr translates a side to see whether it is only genre or language words */
function dashSongs(raw, tr) {
  /* one song per line when the list is pasted line by line; otherwise read the dashes in one go */
  const lines = []; let pos = 0; for (const line of raw.split("\n")) { lines.push([pos, line]); pos += line.length + 1; }
  const full = lines.filter(([, l]) => l.trim()); const LINE = full.length >= 2 && full.some(([, l]) => /\s[-–—]\s/.test(l));
  const songs = LINE ? full.flatMap(([o, l]) => inlineSongs(l, o, tr)) : inlineSongs(raw, 0, tr);
  if (LINE) for (const [o, line] of full) { if (songs.some(x => x.s < o + line.length && x.e > o)) continue;
    const q = line.trim().replace(/^(?:and|y|&|plus|also|tambi[eé]n)\s+/i, "").trim(); const words = q.split(/\s+/);
    if (words.length > 10 || /\b(songs?|music|playlist|canciones|m[uú]sica|like|want|make|para|for|with|con|please|por favor)\b/i.test(q)) continue;
    if (!(/,/.test(q) || words.some(w => /^[A-Z0-9$]{3,}$/.test(w) || (/\d/.test(w) && /[a-z]/i.test(w))))) continue;
    const st = o + line.indexOf(q); songs.push({ title: q, artist: "", free: true, s: st, e: st + q.length }); }
  return songs.sort((x, y) => x.s - y.s);
}
/* "ULTIMATE RAGE - HUSSVRX, 222.222t, WGSU - 8deuceee7, BigWan and Pégale Papá - Los Plebeyos, Celso Piña":
   between two dashes, the last name is the next song's title and the ones before it are the previous song's artists */
function inlineSongs(raw, base, tr) {
  const quoted = []; { const q = /"[^"\n]*"|“[^”\n]*”|«[^»\n]*»|「[^」\n]*」|『[^』\n]*』/g; let x; while ((x = q.exec(raw))) quoted.push([x.index, x.index + x[0].length]); }
  const cuts = []; const re = /\s+[-–—]\s+/g; let m; while ((m = re.exec(raw))) if (!quoted.some(([a, b]) => m.index > a && m.index < b)) cuts.push([m.index, m.index + m[0].length]);
  if (!cuts.length || cuts.length > 25) return [];
  const segs = []; let st = 0; for (const [a, b] of cuts) { segs.push([st, a]); st = b; } segs.push([st, raw.length]);
  const CONJ = /^(?:and|y|e|&|plus|also|tambi[eé]n)\s+/i;
  const items = ([a, b]) => { const out = []; const r2 = /,\s*|;\s*|\s*[•·]\s*|\s+(?:and|y|e|plus|feat\.?|ft\.?)\s+/gi; let x, s0 = a; const seg = raw.slice(a, b);
    while ((x = r2.exec(seg))) { out.push([s0, a + x.index]); s0 = a + x.index + x[0].length; } out.push([s0, b]);
    return out.map(([u, v]) => { const c = CONJ.exec(raw.slice(u, v)); return c ? [u + c[0].length, v] : [u, v]; }).filter(([u, v]) => raw.slice(u, v).trim()); };
  const txt = ([u, v]) => raw.slice(u, v).trim();
  const okName = n => n && n.length <= 60 && n.split(/\s+/).length <= 8 && !/^\d{2,4}s?$/.test(n) && !/\b(songs?|music|playlist|canciones|m(u|ú)sica|tracks|vibes)\b/i.test(n)
    && !/노래|음악|曲|歌|音楽|音乐|песн|музык|أغان|أغني|موسيق|गान|गीत|संगीत/i.test(n);
  /* a capital, a digit or a symbol marks a name. Scripts with no capitals (Hangul, kana, Han, Arabic…) can't show one, so a pair there
     is only tentative: looked up, dropped quietly if the catalog has no such song, and its words still read as a request.
     In any script but Latin, a side that is nothing but genre or language words is a request: "Рэп - Для тренировки",
     "힙합 - 신나는 노래". Latin titles that are a genre's name stay songs ("Reggaeton - J Balvin"). */
  const capped = n => /[\p{Lu}\p{Lt}0-9$!.#&]/u.test(n), caseless = n => /\p{Lo}/u.test(n), genreish = n => { const k = gk(n); return k.length >= 2 && genreIndex().has(k); };
  const genreSide = n => { if (!tr || !/[^\p{Script=Latin}\p{N}\p{P}\p{S}\s]/u.test(n)) return false; const t = tr(n).toLowerCase().trim(); return t !== n.toLowerCase().trim() && /^[a-z0-9 &'-]+$/.test(t); };
  const songs = [];
  for (let i = 0; i < segs.length - 1; i++) {
    const left = items(segs[i]); let tt = left[left.length - 1]; if (!tt) continue;
    /* a lead-in before the first title: "blend these: ", "songs like " */
    let t0 = txt(tt); const lead = /^.*?(?:\b(?:like|such as|tipo|como|between|entre|blend(?:ing|s)?(?: of)?|mix(?:ing)?(?: of)?|these|estas|estos)\b|:)\s*/i.exec(t0);
    if (lead && i === 0 && lead[0].length < t0.length) { tt = [tt[0] + raw.slice(tt[0]).indexOf(t0) + lead[0].length, tt[1]]; t0 = txt(tt); }
    { const q = /^["“«「『](.+)["”»」』]$/.exec(t0); if (q) t0 = q[1].trim(); } /* "Feliz Navidad" - José Feliciano */
    const right = items(segs[i + 1]); const arts = i + 1 === segs.length - 1 ? right : right.slice(0, -1); if (!arts.length) continue;
    let artists = arts.map(txt); const lastA = artists[artists.length - 1];
    const tail = / (?:for|para|to|that|que|in the|in my|en mi|en el|but|pero|without|sin|except|excepto|menos|no|not)\b.*$/i.exec(lastA); if (tail && i + 1 === segs.length - 1) artists[artists.length - 1] = lastA.slice(0, tail.index).trim();
    artists = artists.filter(Boolean);
    if (!okName(t0) || !artists.length || !artists.every(okName)) continue;
    if (genreSide(t0) || artists.some(genreSide)) continue;
    const sure = capped(artists[0]) || capped(t0) || cuts.length >= 2;
    if (!sure && (!(caseless(artists[0]) || caseless(t0)) || genreish(t0) || artists.some(genreish))) continue;
    const end = arts[arts.length - 1][1] - (tail && i + 1 === segs.length - 1 ? lastA.length - artists[artists.length - 1].length : 0);
    songs.push(Object.assign({ title: t0, artist: artists[0], artists, s: base + tt[0], e: base + end }, sure ? {} : { tentative: true }));
  }
  return songs;
}
function read(text) { try { return readText(text); } finally { SPANS = null; NEGHITS = null; } }
function readText(text) {
  /* "la disco" / "discoteca" in Spanish is the club, not the genre */
  /* Spanish genre names, in the English form the genre list and the scene map use */
  const ES_G = [[/\brock alternativo\b/g, "alternative rock"], [/\brock(?= en espa(n|ñ)ol\b)/g, "latin rock"], [/\b(rock latino|rock nacional)\b/g, "latin rock"], [/\brock cl(a|á)sico\b/g, "classic rock"], [/\bpop latino\b/g, "latin pop"],
    [/\bpop alternativo\b/g, "alternative pop"], [/\bm(u|ú)sica electr(o|ó)nica\b/g, "electronic"], [/\bindie latino\b/g, "latin alternative"], [/\bindie(?= en espa(n|ñ)ol\b)/g, "latin alternative"], [/\bbaladas? rom(a|á)nticas?\b/g, "latin ballad"],
    [/\b(hip ?hop|rap) latino\b/g, "latin hip hop"], [/\b(hip ?hop|rap)(?= en espa(n|ñ)ol\b)/g, "latin hip hop"]];
  /* genre and language words in other scripts, in the English form the genre list uses ("日本のシティポップ" → "japanese city pop") */
  const FX = [[/シティ・?ポップ/g, " city pop "], [/アニソン|アニメソング/g, " anime "], [/ボカロ|ボーカロイド/g, " vocaloid "], [/ヒップホップ/g, " hip hop "], [/(?<![゠-ヿ])ジャズ(?![゠-ヿ])/g, " jazz "], [/(?<![゠-ヿ])ロック(?![゠-ヿ])/g, " rock "], [/演歌/g, " enka "], [/(?<![゠-ヿ])ポップ(?![゠-ヿ])/g, " pop "], [/日本語/g, " in japanese "], [/日本の?/g, " japanese "], [/洋楽/g, " western "], [/邦楽/g, " japanese "],
    [/케이팝|케이 팝/g, " k-pop "], [/힙합/g, " hip hop "], [/발라드/g, " ballad "], [/트로트/g, " trot "], [/재즈/g, " jazz "], [/인디(?![언아오])/g, " indie "], [/한국어/g, " in korean "], [/한국/g, " korean "],
    [/嘻哈|饒舌|说唱|說唱/g, " hip hop "], [/摇滚|搖滾/g, " rock "], [/爵士/g, " jazz "], [/民谣|民謠/g, " folk "], [/华语流行|華語流行|國語流行/g, " mandopop "], [/粤语|粵語/g, " cantopop "], [/中文|华语|華語/g, " in chinese "], [/流行/g, " pop "],
    [/(?<![а-яё])(рэп|хип-?хоп)(а|е|ом|у)?(?![а-яё])/gi, " hip hop "], [/(?<![а-яё])рок-?н-?ролл\S*/gi, " rock and roll "], [/(?<![а-яё])рок(а|е|ом|у)?(?![а-яё-])/gi, " rock "], [/(?<![а-яё])джаз(а|е|ом|у)?(?![а-яё])/gi, " jazz "], [/(?<![а-яё])поп(а|е|ом|у)?(?![а-яё])/gi, " pop "], [/на русском|русск\S*/gi, " in russian "],
    [/موسيقى عربية|عربي/g, " arabic pop "], [/(?<![؀-ۿ])(ال)?راب(?![؀-ۿ])/g, " hip hop "], [/बॉलीवुड/g, " bollywood "], [/हिंदी|हिन्दी/g, " in hindi "]];
  const esg = s0 => FX.reduce((s1, [re, to]) => s1.replace(re, to), ES_G.reduce((s1, [re, to]) => s1.replace(new RegExp(re.source, "gi"), to), s0)).replace(/  +/g, " ").trim();
  /* holiday music in any wording becomes the one genre name the catalog knows: "christmas music" */
  /* "Title - Artist, Artist" lists, the way people paste songs, are found first on the text as typed, so a title keeps its own words
     ("Рок-н-ролл мёртв" stays whole). Each song becomes a run of one private-use character that no translation touches, so its place
     is found again afterwards; a tentative one (see inlineSongs) keeps its words for reading and gets one marker in front. */
  const typed = String(text || "").normalize("NFC").replace(/[\uE000-\uF8FF]/g, " "), D0 = dashSongs(typed, esg); let held = typed;
  for (let i = D0.length - 1; i >= 0; i--) { const d = D0[i], ch = String.fromCharCode(0xE000 + i); held = held.slice(0, d.s) + (d.tentative ? ch + held.slice(d.s, d.e) : ch.repeat(Math.max(1, d.e - d.s))) + held.slice(d.e); }
  let raw = esg(held).replace(/\b(m[uú]sica|canciones|villancicos?|temas)\s+(de\s+)?(navidad(es)?|navide(n|ñ)[oa]s?)\b/gi, "christmas music")
    .replace(/\b(christmas|holiday|x-?mas)\s+(songs?|music|tunes|hits|carols|classics|playlist)\b/gi, (m, a, b) => (/^(hits|classics)$/i.test(b) ? "christmas music " + b : "christmas music")).replace(/\b(navidad(es)?|navide(n|ñ)[oa]s?|x-?mas)\b/gi, "christmas music").replace(/\b(la|una|las|pa la|pa' la)\s+disco(teca)?s?\b/gi, "$1 fiesta").replace(/\bdiscotecas?\b/gi, "fiesta"); /* "Title - Artist, Artist" lists, the way people paste songs: each title with its artists. Their words aren't styles ("ULTIMATE RAGE" is a song, not rage) */
  const DASHED = D0.map((d, i) => { const ch = String.fromCharCode(0xE000 + i), s1 = raw.indexOf(ch); return s1 < 0 ? null : Object.assign({}, d, { s: s1, e: d.tentative ? s1 + 1 : raw.lastIndexOf(ch) + 1 }); }).filter(Boolean);
  for (const d of DASHED) if (d.tentative) raw = raw.slice(0, d.s) + " " + raw.slice(d.e);
  const rawT = DASHED.reduce((s1, d) => s1.slice(0, d.s) + " ".repeat(d.e - d.s) + s1.slice(d.e), raw);
  const low = deacc(rawT); const cls = clauses(low); SPANS = []; NEGHITS = []; const FM = foldMap(rawT, low), rs = rawSlicer(rawT, FM);
  const tr = { genres: [], moods: [], keywords: [], energy: "", tempo: "", bpm: null, era: null, languages: [], notLanguages: [], explicit: "any", versions: false, avoidHits: false, preferHits: false };
  const out = { name: "", summary: "", include: [], references: [], referenceArtists: [], excludeArtists: [], excludeSongs: [], traits: tr, verifyNames: true };
  const add = (arr, v) => { if (v && !arr.includes(v)) arr.push(v); };
  for (const [re, name] of GENRES) for (const x of hits(low, re, cls)) if (!x.neg) { add(tr.genres, name); if (x.m[0].length > 2 && !/^(latin[oa]?s?|pop|rock|dance music|alt|asian)$/.test(x.m[0])) add(tr.keywords, REGG_ALT.test(x.m[0]) ? "reggaeton" : x.m[0]); }
  for (const x of hits(low, /\b(lo-?fi|ambient|piano|acoustic guitar|synthwave|city pop|bedroom pop|phonk|jersey club|drill|baile funk|guaracha|bachata|merengue|vallenato|tango|flamenco|bolero|kizomba|dancehall|soca|grime|garage|deep house|tech house|afro house|trance|hyperpop|shoegaze|emo|neo soul|boom bap|jazz rap|jazz-hop|chillhop|bossa nova|instrumental)\b/, cls)) if (!x.neg) add(tr.keywords, x.m[0]);
  for (const x of findGenres(low, cls)) { if (x.neg) { add(tr.notStyles = tr.notStyles || [], x.g); continue; } if (!tr.keywords.some(k => gk(k) === gk(x.g))) add(tr.keywords, x.g); }
  for (const x of hits(low, REGG_ALT, cls)) { took(x); if (x.neg) add(tr.notStyles = tr.notStyles || [], "reggaeton"); else if (!tr.keywords.some(k => gk(k) === "reggaeton")) add(tr.keywords, "reggaeton"); }
  tr.keywords = tr.keywords.filter(k => !(tr.notStyles || []).some(n => gk(n) === gk(k)));
  tr.genres = tr.genres.filter(g => !(tr.notStyles || []).some(n => gk(n) === gk(g)));
  /* "bien perreo" describes the vibe when another style is named; Brazilian funk isn't soul & funk */
  if (tr.keywords.some(k => !/^perreo$/.test(deacc(k))) && tr.keywords.some(k => /^perreo$/.test(deacc(k)))) { tr.keywords = tr.keywords.filter(k => !/^perreo$/.test(deacc(k))); if (!/\b(reggaet?on|regueton)\b/.test(low) && !REGG_ALT.test(low)) tr.genres = tr.genres.filter(g => g !== "Reggaeton"); if (!tr.moods.includes("Party")) tr.moods.push("Party"); }
  if (tr.keywords.some(k => /funk (brasileiro|carioca|brasileno)|baile funk|brazilian funk/.test(deacc(k)))) tr.genres = tr.genres.filter(g => g !== "Soul & Funk");
  /* "mi banda favorita", "una banda de rock": a band, not banda music */
  if (/\b(una|mi|tu|su|esta|esa|otra|cualquier) banda\b|\bbanda (de|favorita|nueva)\b/.test(deacc(low)) && !/\b(banda sinaloense|musica de banda|tecnobanda|regional mexicano|corridos?|nortenos?|mariachi|sierrenos?)\b/.test(deacc(low))) {
    tr.keywords = tr.keywords.filter(k => deacc(k) !== "banda"); if (!tr.keywords.some(k => /corrid|norten|mariachi|sierren|mexican/.test(deacc(k)))) tr.genres = tr.genres.filter(g => g !== "Traditional Mexicano"); }
  /* "indie folk" already says "indie" and "folk"; keep the longer name */
  tr.keywords = tr.keywords.filter(k => !tr.keywords.some(o => o !== k && / /.test(o) && deacc(o).split(/[ -]+/).some(w => gk(w) === gk(k) || gk(w) === gk(k).replace(/s$/, ""))));
  // "to dance" style phrases mean danceable, not the Dance genre
  /* a ruled-out feel ("nothing sad") has nowhere to go yet: said back as not used, never silently dropped */
  const negFeel = [], dropNeg = (x, taken) => { const e = x.i + x.m[0].length, a = x.negAt >= 0 && x.i - x.negAt <= 24 && !taken ? x.negAt : -1;
    const cue = x.negAt >= 0 ? rs(x.negAt, x.negAt + ((NEG.exec(low.slice(x.negAt, x.i)) || [, "no"])[1] || "no").length) : "no";
    negFeel.push(a >= 0 ? rs(a, e).replace(/\s+/g, " ").trim() : cue + " " + rs(x.i, e).trim()); };
  for (const [re, name] of MOODS) for (const x of hits(low, re, cls)) if (!x.neg && !x.allowed) add(tr.moods, name);
  for (const [re, v] of ENERGY) for (const x of hits(low, re, cls)) if (!x.neg && !x.allowed && !tr.energy) tr.energy = v;
  for (const x of hits(low, /\b(not too|no tan|nothing too|not overly)\s+(mellow|soft|slow|calm|suave|lento|tranquilo)\b/, cls)) { if (!tr.energy) tr.energy = "medium"; }
  // rhythm: explicit BPM beats words
  let m;
  if ((m = /(\d{2,3})\s*(?:-|–|to|a|y)\s*(\d{2,3})\s*bpm/.exec(low))) tr.bpm = [Math.min(+m[1], +m[2]), Math.max(+m[1], +m[2])];
  else if ((m = /(?:over|above|more than|mas de|sobre|at least|minimo|faster than)\s*(\d{2,3})\s*bpm/.exec(low))) tr.bpm = [+m[1], 220];
  else if ((m = /(?:under|below|less than|menos de|bajo|slower than|max(?:imo)?)\s*(\d{2,3})\s*bpm/.exec(low))) tr.bpm = [50, +m[1]];
  else if ((m = /(?:around|about|~|cerca de|alrededor de)?\s*(\d{2,3})\s*bpm/.exec(low))) tr.bpm = [+m[1] - 6, +m[1] + 6];
  if (!tr.bpm) for (const [re, v] of TEMPO) for (const x of hits(low, re, cls)) if (!x.neg && !x.allowed && !tr.tempo && !/slowed|sped/.test(x.m[0])) tr.tempo = v;
  // years
  const yr = [];
  for (const x of hits(low, /\b((?:19|20)\d{2})\s*(?:-|–|to|a|hasta|through|thru|al|y)\s*((?:19|20)\d{2})\b/, cls)) if (!x.neg) yr.push([+x.m[1], +x.m[2]]);
  if (!yr.length) {
    /* "after 2010" is 2010 on; "nothing after 2010" is up to 2010 (and the other way round for "before") */
    for (const x of hits(low, /\b(from|since|desde|after|despues de|post-?|starting|a partir de|newer than|more recent than|later than|mas recientes? que|mas nuevas? que)\s*((?:19|20)\d{2})\b(\s*(?:on|onwards?|and (?:later|after|up)|forward|till now|to now|to today|en adelante|para aca|hasta hoy|hasta ahora|\+))?/, cls)) {
      if (x.neg) { if (!/^(from|since|desde|starting|a partir de)$/.test(x.m[1])) { yr.push([1900, +x.m[2]]); took(x); } continue; } yr.push(x.m[1] === "from" && !x.m[3] ? [+x.m[2], +x.m[2]] : [+x.m[2], CUR]); }
    for (const x of hits(low, /\b(?:before|until|up to|antes de|hasta|pre-?|older than|earlier than|no later than|mas viejas? que|mas antiguas? que)\s*((?:19|20)\d{2})\b/, cls)) { if (x.neg) took(x); yr.push(x.neg ? [+x.m[1], CUR] : [1900, +x.m[1]]); }
    /* "2020 en adelante", "2018 onwards": that year to now, with no "from" in front */
    for (const x of hits(low, /\b((?:19|20)\d{2})\s*(?:en adelante|para adelante|pa(?:ra)? (?:aca|adelante)|onwards?|and (?:up|beyond)|or (?:newer|more recent))(?![a-z])/, cls)) if (!x.neg) yr.push([+x.m[1], CUR]);
    for (const x of hits(low, /\b((?:19|20)\d{2})\s*(?:or|and|o|y)\s*(earlier|before|older|antes|later|after|newer|despues|mas tarde)\b/, cls)) if (!x.neg) yr.push(/earlier|before|older|antes/.test(x.m[2]) ? [1900, +x.m[1]] : [+x.m[1], CUR]);
    for (const x of hits(low, /\b(early|late|mid|principios de los|finales de los|mediados de los)?\s*(?:the |los |la decada de los )?((?:19|20)?\d0)'?s?\b(?=s|'s|\s|$|,)/, cls)) {
      const t = x.m[0]; if (!/s\b|'s|los |decada/.test(t + low.slice(x.i + t.length, x.i + t.length + 2))) continue; if (x.neg) continue;
      let d = +x.m[2]; if (d < 100) d += d >= 30 ? 1900 : 2000; if (d < 1900 || d > CUR) continue;
      let a = d, b = Math.min(d + 9, CUR); const q = x.m[1] || ""; if (/early|principios/.test(q)) b = d + 4; else if (/late|finales/.test(q)) a = d + 5; else if (/mid|mediados/.test(q)) { a = d + 3; b = d + 7; }
      yr.push([a, b]);
    }
    for (const x of hits(low, /\b((?:19|20)\d{2})\b/, cls)) { if (x.neg || yr.length) continue; const y = +x.m[1]; if (y >= 1950 && y <= CUR + 1) yr.push([y, y]); }
    if (!yr.length) { for (const x of hits(low, RECENT, cls)) if (!x.neg) { yr.push(/this year|este ano/.test(x.m[0]) ? [CUR, CUR] : [CUR - 2, CUR]); break; } }
    if (!yr.length) { for (const x of hits(low, THROWBACK, cls)) if (!x.neg && !x.allowed && !/^\s*(?:y|and|&|e|or|o|\/)\s*(?:nuev|new|actual|recient|de ahora)/.test(low.slice(x.i + x.m[0].length, x.i + x.m[0].length + 20))) { yr.push([1980, CUR - 8]); break; } }
  }
  if (yr.length) markAll(low, THROWBACK); /* "no throwbacks" next to a year range: the range already decides it */
  if (yr.length) tr.era = [Math.min(...yr.map(y => y[0])), Math.max(...yr.map(y => y[1]))];
  // languages, read from lyrics later
  if (ANYLANG.test(low)) { for (const [re, l] of LANGS) for (const x of hits(low, re, cls)) if (x.neg && !x.allowed) { add(tr.notLanguages, l); took(x); } } /* "any language except English" */
  else {
    for (const [re, l] of LANGS) for (const x of hits(low, re, cls)) { if (x.allowed) continue; if (x.neg) { add(tr.notLanguages, l); took(x); } else add(tr.languages, l); }
    if (BILINGUAL.test(low)) { add(tr.languages, "es"); add(tr.languages, "en"); }
    tr.notLanguages = tr.notLanguages.filter(l => !tr.languages.includes(l));
  }
  for (const x of hits(low, CLEAN, cls)) { took(x); if (/no explicit|no swearing|no cursing/.test(x.m[0])) { tr.explicit = "clean"; continue; } tr.explicit = x.neg ? "explicit" : "clean"; }
  for (const x of hits(low, EXPLICIT, cls)) { if (x.neg) { tr.explicit = "clean"; took(x); } else if (x.allowed || /explicit (is |are )?(fine|ok|okay)/.test(low)) { if (tr.explicit !== "clean") tr.explicit = "any"; } else tr.explicit = "explicit"; }
  for (const x of hits(low, VERSIONS, cls)) { tr.versions = !x.neg; took(x); }
  for (const x of hits(low, HITS_AVOID, cls, true)) if (x.neg) { tr.avoidHits = true; took(x); } /* "viral on tiktok" alone: no rule */
  for (const x of hits(low, HITS_NICHE, cls)) if (!x.neg) { tr.avoidHits = true; tr.gems = true; }
  if (INSTR.test(low)) { tr.instrumental = true; markAll(low, INSTR); }
  [ANYLANG, BILINGUAL, /\b(baladas?|ballads?)\b/, ...ALSO,
   /(?:\b(?:around|about|approx(?:imately)?|roughly|at|near|cerca de|alrededor de|unos|como)\s*|~\s*)?\d{2,3}\s*(?:(?:-|–|to|a)\s*\d{2,3}\s*)?bpm\b/,
   /\b(?:clean|explicit|radio|original)\s+(?:versions?|edits?|versiones|version)\b/].forEach(re => markAll(low, re));
  if (!tr.tempo && !tr.bpm && hits(low, /\bslow jams?\b/, cls).some(x => !x.neg && !x.allowed)) tr.tempo = "slow"; /* "no slow jams" isn't a request for slow */
  if (!tr.energy && hits(low, /\b(slow jams?|baladas?|ballads?)\b/, cls).some(x => !x.neg && !x.allowed)) tr.energy = "low"; /* "nada de baladas" isn't a request for low energy */
  if (!tr.avoidHits) for (const x of hits(low, HITS_PREFER, cls)) if (!x.neg && !x.allowed) tr.preferHits = true;
  // names: quoted titles, "Title by Artist", then cue-word lists, "X vibes", Capitalized names
  const seen = new Set(); const role = (s, base) => base;
  const isGenre = n => { const ix = genreIndex(), k = gk(n); return REGG_ONLY.test(deacc(n).trim()) || ix.has(k) || ix.has(k.replace(/s$/, "")) || (tr.keywords || []).concat(tr.notStyles || []).some(x => gk(x) === k); };
  const push = (kind, item) => { if (typeof item === "string" && isGenre(item)) return; const k = kind + "|" + deacc(JSON.stringify(item)); if (seen.has(k)) return; seen.add(k); out[kind].push(item); };
  const ctxRole = i => { const c = cls.find(c => i >= c.s && i < c.e) || { s: 0 }; const before = low.slice(Math.max(c.s, i - 60), i);
    const lastMatch = (re) => { let mm, last = -1; const g = new RegExp(re.source, "g"); while ((mm = g.exec(before))) last = mm.index; return last; };
    const ex = lastMatch(CUE_EX), mu = lastMatch(CUE_MUST), rf = lastMatch(CUE_REF); const mx = Math.max(ex, mu, rf); if (mx < 0) return "ref";
    /* "no es Bad Bunny, es Feid", "no X, solo Y": what comes after the switch isn't ruled out */
    if (mx === ex && lastMatch(CUE_BACK) > ex) return "ref"; return mx === ex ? "ex" : mx === mu ? "must" : "ref"; };
  const qre = /["“”«»]([^"“”«»\n]{2,80})["“”«»](?:\s*(?:by|de|from|of|-|–|—)\s*([^,.;\n"“”]+?))?(?=\s*(?:[,.;\n!?)]|$| and | y | or | o | but | pero ))/g; const masked = raw.split("");
  while ((m = qre.exec(raw))) { const r = ctxRole(m.index); const item = { title: m[1].trim(), artist: (m[2] || "").trim() };
    push(r === "ex" ? "excludeSongs" : r === "must" ? "include" : "references", item); for (let k = m.index; k < m.index + m[0].length; k++) masked[k] = " "; }
  /* "no vocals", "sin letra": the instrumental trait, never a name to look up (low and raw line up character for character) */
  { const g = new RegExp(INSTR.source, "g"); let mm; while ((mm = g.exec(low))) for (let k = mm.index; k < mm.index + mm[0].length; k++) { const r = FM ? FM[k] : k; if (r < masked.length) masked[r] = " "; } }
  for (const d of DASHED) { const r = ctxRole(d.s); push(r === "ex" ? "excludeSongs" : r === "must" ? "include" : "references", d.free ? { title: d.title, artist: "", free: true } : Object.assign({ title: d.title, artist: d.artist, artists: d.artists, either: true }, d.tentative ? { tentative: true } : {})); for (let k = d.s; k < d.e; k++) masked[k] = " "; }
  const rest = masked.join(""); const restLow = deacc(rest), restSlice = rawSlicer(rest, foldMap(rest, restLow)); /* ß → ss: positions differ */
  const byre = /([\p{L}\d'’$!¡?¿&. ]{2,50}?)\s+by\s+([\p{L}\d'’$!&. ]{2,40}?)(?=\s*(?:[,.;\n!?]|$| and | or | but ))/gu;
  while ((m = byre.exec(rest))) { const t0 = m[1].replace(/^.*\b(?:like|such as|include|including|add|must have|has to have|no|not|without|sin|tipo|como|with)\s+/i, "").trim(); if (!t0 || lexiconWord(t0) || t0.split(/\s+/).length > 7) continue;
    if (/^(songs?|music|tracks|stuff|anything|something|canciones)$/i.test(t0)) continue; const r = ctxRole(m.index + m[0].indexOf(t0)); push(r === "ex" ? "excludeSongs" : r === "must" ? "include" : "references", { title: t0, artist: m[2].trim() }); }
  const cueNames = (re, kind) => { const g = new RegExp(re.source, "g"); let mm;
    while ((mm = g.exec(restLow))) { const st = mm.index + mm[0].length; const c = cls.find(c => st >= c.s && st <= c.e) || { e: restLow.length }; let end = c.e;
      const nxt = restLow.slice(st, end).search(/:|,\s*(?:es|son|is|are|it'?s|it is)\s|\b(like|similar to|such as|but|pero|must|include|without|except|no |not |sin |also|tambien|with|con |for |para |that |que |who |which |solo |solamente |only |just |instead|en cambio|mas bien)/); if (nxt > 0) end = st + nxt;
      const chunkRaw = restSlice(st, end); for (const n of splitNames(chunkRaw)) { if (/\sby\s/i.test(n)) continue; if (kind === "excludeArtists") push("excludeArtists", n); else if (kind === "include") push("referenceArtists", n); else push("referenceArtists", n); } } };
  cueNames(CUE_REF, "referenceArtists"); cueNames(CUE_EX, "excludeArtists"); cueNames(CUE_MUST, "include");
  const vre = /([^.;!?\n]{2,90}?)\s+(?:vibes|type beat|type of|style|energy|wave)\b/gu;
  while ((m = vre.exec(rest))) { if (/\b(high|low|medium|mid|good|great|big|positive|chill|calm|party|summer|same|more|less|full|max|maximum|alta|baja|buena|mucha)\s*$/i.test(m[1])) continue; const chunk = m[1].replace(/^.*\b(?:like|with|some|more|that|those|esa|ese|con|tipo)\s+/i, "").replace(/^[a-záéíóúñü'\s]+(?=[A-ZÁÉÍÓÚÑÜ$])/, ""); const r = ctxRole(m.index + m[0].length - 1);
    for (const n of splitNames(chunk)) { if (/\sby\s/i.test(n) || n.split(/\s+/).length > 4) continue; push(r === "ex" ? "excludeArtists" : "referenceArtists", n); } }
  // Capitalized names anywhere (need a stronger catalog match: see minFans)
  const cap = /(?:^|[\s,(])((?:[A-ZÁÉÍÓÚÑÜ$][\p{L}\d$'’&.!-]*)(?:\s+(?:[A-ZÁÉÍÓÚÑÜ$][\p{L}\d$'’&.!-]*|(?:de|del|la|the|of|da)\b)){0,3})/gu; const caps = [];
  while ((m = cap.exec(rest))) { let n = m[1].replace(/[.!-]+$/, "").trim(); while (n && /^(no|not|sin|must|like|tipo|como|include|with|something|some|also|and|y|or|songs?|music|upbeat|sunny)$/i.test(n.split(/\s+/)[0])) n = n.split(/\s+/).slice(1).join(" "); const words = n.split(/\s+/); if (!n || words.every(lexiconWord) || lexiconWord(n)) continue; if (words.length === 1 && n.length < 3) continue;
    const st = m.index + m[0].indexOf(n); const sentStart = /(^|[.!?\n]\s*)$/.test(rest.slice(0, st)); if (sentStart && words.length === 1 && lexiconWord(words[0])) continue;
    if (isGenre(n)) continue; caps.push({ name: n, role: POSTNEG.test(rest.slice(st + n.length).toLowerCase()) ? "ex" : ctxRole(st) }); } /* "Daddy Yankee no" */
  const sub = (a, b) => { a = deacc(a); b = deacc(b); return a === b || a.includes(b) || b.includes(a); };
  out.maybeArtists = caps.filter((c, i) => caps.findIndex(d => deacc(d.name) === deacc(c.name)) === i).filter(c => ![...out.referenceArtists, ...out.excludeArtists].some(x => sub(x, c.name)) && ![...out.include, ...out.references, ...out.excludeSongs].some(x => deacc(x.title) === deacc(c.name) || deacc(x.artist) === deacc(c.name)));
  /* what no rule used: kept, in the user's own words, and said back, instead of dropped without a word (audit R4). Names, titles and
     every matched phrase count as used; filler and cue words ("songs", "for", "like", "no") don't count either way */
  const lo = lowOfRaw(FM, raw.length);
  masked.forEach((ch, k) => { if (ch === " " && raw[k] && raw[k] !== " ") used(lo(k), lo(k) + 1); });
  for (const d of DASHED) used(lo(d.s), lo(d.e));
  const nameBits = [...out.referenceArtists, ...out.excludeArtists, ...(out.maybeArtists || []).map(c => c.name),
    ...[...out.include, ...out.references, ...out.excludeSongs].flatMap(x => (typeof x === "string" ? [x] : [x.title, x.artist, ...(x.artists || [])]))];
  for (const n of nameBits) { const k0 = deacc(String(n || "")).trim(); if (k0.length < 2) continue; let at = low.indexOf(k0); while (at >= 0) { used(at, at + k0.length); at = low.indexOf(k0, at + 1); } }
  /* ruled-out phrases no rule took, in the user's words. Skipped: words another rule read (a ruled-out style), and words that only
     qualify an earlier word whose "no" a rule did take ("sin baladas lentas": "sin baladas" rules out ballads) */
  const ruled = SPANS.slice(), over = (a, b) => ruled.some(([s, e]) => s < b && e > a), seenNeg = new Set(), said = [];
  for (const x of NEGHITS) { const a = x.i, b = a + x.m[0].length, k = a + ":" + b; if (seenNeg.has(k)) continue; seenNeg.add(k);
    if (over(a, b) || said.some(([s, e]) => s <= a && e >= b)) continue; if (x.negAt >= 0 && ruled.some(([s, e]) => s > x.negAt && e <= a && /^\s*$/.test(low.slice(e, a)))) { said.push([a, b]); continue; }
    const taken = x.negAt >= 0 && ruled.some(([s, e]) => s > x.negAt && e <= a); dropNeg(x, taken); said.push([x.negAt >= 0 && a - x.negAt <= 24 && !taken ? x.negAt : a, b]); }
  said.forEach(([a, b]) => used(a, b)); /* said back whole, not again in pieces */
  out.unread = [...new Set([...negFeel, ...unreadParts(low, rs, SPANS)])].slice(0, 4);
  out.summary = summarize(out);
  return out;
}
const GLUE = new Set(("a an the and or but nor of to for in on at by with about from into onto than then that this these those which who whom whose what when where while " +
  "some any all every each more most less least very really just only also too so as it its is are be been being was were am do does did i me my mine we us our you your they them their " +
  "want wants need needs like likes love loves give make get play put find add please let lets can could would should will maybe kinda kind sort type types style styles " +
  "song songs music tracks track tune tunes playlist playlists list mix mixes stuff something anything things thing one ones beats hits bangers anthems jams vibes vibe sounds sound records cuts versions " +
  "must have has include including includes needs night day time noche dia rato incluye incluir tener tiene pa pa' pal " +
  "best top greatest ultimate essential essentials mejor mejores lo todo todos toda todas mas " +
  "que de del la el lo los las un una unos unas y e o u pero ni con para por sobre en al a mi mis me te tu tus su sus nos algo alguna algunas algun algunos " +
  "quiero quieres queremos dame danos pon ponme busca tipo como mas muy solo tambien cancion canciones musica temas tema lista " +
  "lyrics lyric letra letras only solo just").split(" "));
/* words that rule something out: kept when they lead what is said back ("not cheesy"), never reported alone */
const NEGW = new Set("no not sin without nothing never none nada nunca ninguna ninguno ni avoid avoiding except excluding exclude minus odio tampoco less menos".split(" "));
/* runs of words no rule used, cut at punctuation, trimmed of filler; at most four, each in the user's own spelling */
function unreadParts(low, rs, spans) {
  const usedAt = new Uint8Array(low.length); for (const [a, b] of spans || []) for (let k = Math.max(0, a); k < Math.min(low.length, b); k++) usedAt[k] = 1;
  const toks = []; const re = /[\p{L}\p{N}'’]+|[.,;:!?()\n]/gu; let m;
  while ((m = re.exec(low))) { const w = m[0], i = m.index; const punct = /^[.,;:!?()\n]$/.test(w);
    let u = false; for (let k = i; k < i + w.length; k++) if (usedAt[k]) { u = true; break; }
    const neg = NEGW.has(w); toks.push({ w, i, e: i + w.length, punct, used: u, neg, filler: neg || GLUE.has(w.replace(/[’']s$/, "")) || /^\d+$/.test(w) }); }
  const runs = []; let cur = [];
  const close = () => { while (cur.length && cur[0].filler && !cur[0].neg) cur.shift(); while (cur.length && cur[cur.length - 1].filler) cur.pop();
    if (cur.some(t => !t.filler && t.w.length >= 3)) runs.push(rs(cur[0].i, cur[cur.length - 1].e).replace(/\s+/g, " ").trim()); cur = []; };
  for (const t of toks) { if (t.punct || (t.used && !t.filler)) { close(); continue; } cur.push(t); }
  close();
  return [...new Set(runs)].filter(r => r.length <= 80).slice(0, 4);
}
const LN = { es: "Spanish", en: "English", pt: "Portuguese", fr: "French", it: "Italian", de: "German", ko: "Korean", ja: "Japanese", zh: "Chinese", ru: "Russian", ar: "Arabic", hi: "Hindi" };
const list = a => (a.length <= 1 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]);
const nice = g => String(g).replace(/\b(edm|uk|r&b|ebm|idm|mpb|dnb)\b/gi, m => m.toUpperCase()).replace(/\bk-pop\b/i, "K-pop").replace(/\bj-pop\b/i, "J-pop");
function summarize(o) {
  const t = o.traits, s = [];
  const names = [...(o.referenceArtists || []), ...(o.include || []), ...(o.references || []), ...(o.excludeArtists || []), ...(o.excludeSongs || [])].length;
  const any = names || t.genres.length || (t.keywords || []).length || t.moods.length || t.energy || t.bpm || t.tempo || t.era || t.languages.length || t.notLanguages.length || (t.notStyles || []).length || t.gems || t.avoidHits || t.preferHits || t.crowd || t.explicit !== "any" || t.versions;
  const nu = (o.unread || []).length ? ` Not used: ${list(o.unread.map(x => `“${x}”`))}.` : "";
  if (!any && !t.instrumental) return "Nothing in that could be used: no genre, style, mood, tempo, era, language, artist or song. Name at least one of those, or use the form below." + nu;
  const styles = (t.keywords || []).filter(k => !t.genres.some(g => gk(g) === gk(k))).slice(0, 4);
  const like = (o.referenceArtists || []).length ? ` like ${list(o.referenceArtists.slice(0, 4).map(n => (/[A-Z]/.test(n) ? n : n.replace(/(^|\s)\p{L}/gu, c => c.toUpperCase()))))}` : "";
  const what = (t.genres.length || styles.length ? list([...t.genres, ...styles.map(nice)]) : t.instrumental ? "Instrumental music" : "Songs") + like; const mood = t.moods.length ? ` with a ${list(t.moods.map(x => x.toLowerCase()))} feel` : "";
  s.push(`${what.charAt(0).toUpperCase() + what.slice(1)}${mood}${t.energy ? `, ${t.energy} energy` : ""}${t.bpm ? `, around ${t.bpm[0]}–${t.bpm[1]} BPM` : t.tempo ? `, ${t.tempo} tempo` : ""}.`);
  if (t.era) s.push(t.era[0] === t.era[1] ? `Released in ${t.era[0]}.` : `Released ${t.era[0]}–${t.era[1]}.`);
  if (t.languages.length) s.push(`Sung in ${list(t.languages.map(l => LN[l] || l))}.`); if (t.notLanguages.length) s.push(`Nothing in ${list(t.notLanguages.map(l => LN[l] || l))}.`);
  if ((t.notStyles || []).length) s.push(`No ${list(t.notStyles.map(nice))}.`);
  if (t.gems) s.push("Lesser-known artists and deep cuts."); else if (t.avoidHits) s.push("Skipping the most-played hits."); if (t.preferHits) s.push("Leaning toward popular songs.");
  if ((t.energy === "high" && (t.tempo === "slow" || (t.bpm && t.bpm[1] <= 90))) || (t.energy === "low" && (t.tempo === "fast" || (t.bpm && t.bpm[0] >= 125)))) s.push("That tempo and energy pull in opposite directions, so expect a mix of both.");
  if (t.instrumental && (t.genres.length || styles.length) && !/instrumental/i.test(what)) s.push("Instrumental: no vocals.");
  if (t.explicit === "clean") s.push("Clean versions only."); if (t.explicit === "explicit") s.push("Explicit versions preferred."); if (t.versions) s.push("Remixes and other versions are welcome.");
  return s.join(" ") + nu;
}
/* "yes" when the text asks for what re matches, "no" when it only rules it out, null when it isn't there */
function mentions(text, re) { const sv = [SPANS, NEGHITS]; SPANS = NEGHITS = null;
  try { const low = deacc(text), h = hits(low, new RegExp(re.source.normalize("NFKD").replace(/[\u0300-\u036f]/g, ""), "i"), clauses(low));
    const near = x => { if (!x.neg || x.negAt < 0) return false; const gap = low.slice(x.negAt, x.i), cue = (NEG.exec(gap) || [, ""])[1];
      return gap.slice(cue.length).split(/\s+/).filter(Boolean).length <= 2; }; /* "no joke songs", "nada de canciones navideñas"; not "no sad songs at the wedding" */
    return h.some(x => x.allowed || !near(x)) ? "yes" : h.length ? "no" : null; } finally { [SPANS, NEGHITS] = sv; } }
const isInstrumental = text => INSTR.test(deacc(text));
const API = { read, summarize, alsoRead, mentions, isInstrumental, deacc, lexiconWord, findGenres, gk };
G.Reader = API;
if (typeof module !== "undefined") module.exports = API;
})(typeof window !== "undefined" ? window : globalThis);
