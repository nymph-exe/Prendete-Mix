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
/* ---------- polarity (audit 12 Dec 2026, §8.2) ----------
   One pass over the text decides, for every position, whether what is written there is wanted, ruled out, or only softened ("less",
   "not so much": MIXER can't express that, so it is said back as not used), and which cue governs it. Every rule reads this one map:
   styles, languages, moods, energy, tempo, years, clean or explicit, instrumental, and names. It knows the shapes a "no" takes, not
   particular words after it: a cue before the thing ("sin", "I hate", "nothing"), after it ("X no", "X nope"), exceptions that turn
   the polarity round ("anything but", "todo menos", "nothing that isn't", "no X except Y"), only-this ("solo", "nothing but"), both
   ("no solo X, también Y"), contrast ("no X sino Y", "X instead of Y", "no es X, es Y"), where a "no" stops (a new clause, "but", a
   positive verb, a comma, unless a list goes on with "or"/"ni"), a colon right after the cue, "X is fine", and tag questions ("no?").
   A capitalized cue word inside a sentence before another capitalized word is part of a name ("like No Doubt", "Sin Bandera"). */
const PO = 1, NE = -1, SO = 2;
const CUE_TABLE = [
  ["tag", String.raw`no(?=\s*\?)`],
  ["postneg", String.raw`(?:is|are|es|son)\s+(?:not|no)\s+(?:really\s+)?(?:my thing|for me|my cup of tea|my style|lo mio|para mi|mi onda)|(?:isn'?t|aren'?t)\s+(?:really\s+)?(?:my thing|for me|my cup of tea|my style)|no es lo mio|no me va|(?:no|nope|nah)(?:\s+(?:thanks|thank you|please|pls|plz|plis|porfa|xfa|gracias|por favor|way|really))?(?=\s*(?:[,.;:!]|$)|\s+(?:y|and|pero|but)(?![\p{L}]))`],
  /* "songs I haven't heard", "que no haya escuchado": the listener's history, which MIXER can't use; its "no" governs nothing after it */
  ["hist", String.raw`(?:i|we)(?:'ve| have)? (?:never|not|n'?t) (?:heard|listened to)|(?:i|we) haven'?t (?:heard|listened to)|(?:i|we) don'?t know|never heard|que no (?:haya|hayamos|he|hemos) (?:escuchado|oido)|que no (?:conozca|conozco|conozcamos)|(?:que )?nunca (?:he|hemos|haya) (?:escuchado|oido)|no (?:he|hemos) (?:escuchado|oido)|ya (?:conozco|escuche|me se)`],
  /* "I don't hate country", "no me disgusta la cumbia", "no es que no me guste": two negatives, so wanted */
  /* negated aversion is wanting: "I wouldn't say no to", "never get tired of", "no puede faltar", "xq no ponemos…" */
  ["pos", String.raw`(?:i )?wouldn'?t say no to|(?:i )?would never say no to|(?:i )?(?:never|don'?t ever) get tired of|can'?t get enough of|it'?s not that i (?:dislike|hate|don'?t like)|why not|why don'?t (?:we|you)|(?:por ?que|porque|xq|pq) no|no (?:me )?molestar[ií]a(?:n)?|nunca (?:le )?(?:digo|diria|digo) que no|no (?:puede|pueden|debe|deben) faltar|no es que me caiga(?:n)? mal|(?:i )?don'?t (?:hate|mind|dislike)|(?:i )?do not (?:hate|mind|dislike)|doesn'?t bother me|no (?:odio|detesto)|no me (?:disgustan?|molestan?)|no es que no me (?:gust(?:a|an|e|en)|encant(?:a|an|e|en))|no es que (?:odie|deteste|no quiera)|nothing (?:else )?but|nothing except|nothing other than|nada (?:mas|excepto|salvo)(?: que)?|no (?:solo|solamente|nomas|nada mas)|not (?:only|just|merely|simply)`],
  ["exc", String.raw`(?:anything|everything|all|whatever|anybody|everybody|anyone|everyone) but|(?:that|which|who|que|q) (?:is not|isn'?t|are not|aren'?t|no (?:sea|sean|es|son))|except(?: for)?|excepto|salvo|other than|aparte de|apart from|aside from|besides|ademas de|menos`],
  ["soft", String.raw`(?:a little(?: bit)?(?: of)?|a bit of|some|un poco de|un poquito de|algo de)(?=\s[^,.;!?]{1,30}\s(?:is|are|esta|estan|es)\s+(?:fine|ok|okay|bien|cool|good))|less|fewer|not (?:too|so|as) much|no tant[oa]s?|no tan|no muy|no tan seguido|un poco menos|a (?:bit|little) less|maybe fewer`],
  ["instead", String.raw`instead of|en vez de|en lugar de|rather than|in place of`],
  ["neg", String.raw`don'?t (?:want|like|need|play|include|add|give|put|love)|do not (?:want|like|need|play|include|add|give|put)|no (?:quiero|queremos|me gustan?|me encantan?|soporto|aguanto|pongas|incluyas|metas|agregues|pongan)|can'?t stand|cannot stand|can'?t take|can'?t deal with|(?:tired|sick) of|fed up with|done with|not (?:into|feeling|a (?:big )?fan of)|(?:hard |i'?ll |i will )?pass on|paso de(?:l)?|hasta (?:la madre|el gorro|la coronilla|el copete) de(?:l)?|i'?m (?:so )?over|i am (?:so )?over|(?:ya )?me (?:canse|harte|aburri|aburre|aburren|cansa|cansan|harta|hartan|tiene(?:n)? (?:cansad[oa]s?|hart[oa]s?|aburrid[oa]s?))(?: con| de(?:l)?)?|no soy (?:muy )?(?:fan|fanatic[oa]) de(?:l)?|hart[oa]s? de(?:l)?|cansad[oa]s? de(?:l)?|basta de(?:l)?|enough (?:with|of)|no more|ya no|no mas|leave out|keep out|rule out|get rid of|remove|ban|banned|exclude|excluding|exclu(?:ye|yan|ir|yendo|yamos)|elimin(?:a|ar|en|emos|ando)|quit(?:a|ale|ales|ar|en|emos|ando)|qu[ií]tale|sac(?:a|ale|ales|ar|ando)|saquen|saquemos|dej(?:a|ar|en|emos) fuera|fuera(?! de)|without|w/o|sin|nada de(?:l)?|nada|nothing|none|ningun[oa]?|never|nunca|jamas|avoid|avoiding|evit(?:a|ar|ando|emos|en|es)|skip|skipping|hate|hating|odi(?:o|amos|an)|detest(?:o|amos|an)|dislike|minus|zero|cero|ni|nor|neither|tampoco|isn'?t|is not|aren'?t|are not|wasn'?t|no(?!\s+(?:wave|melody trap)(?![\p{L}]))|not|pas de|pas d'|pas d’|sans|aucune?(?: de)?|jamais de|sem|nem|nao`],
  ["posv", String.raw`mas que nada|sobre todo|give me|gimme|play|i want|we want|i'?d like|i would like|i like|i love|me gustan?|me encantan?|quiero|queremos|pon|ponme|ponle|dame|danos|prefer|prefiero|add|agrega|anade|include|incluye|instead|en cambio|mejor|mas bien|rather|solo|solamente|unicamente|only|just|puro|pura|puros|puras|exclusively|purely|tambien|also|as well|plus|more|mas|y con|and with|pero si|y si|but yes|and yes|quero|queremos|coloca|toca|bota|je veux|on veut|donne-moi|mets|mais plutot|plutot`],
  ["bound", String.raw`but|pero|sino|however|though|although|aunque|yet|mais`],
  ["purpose", String.raw`for|para|pa|pa'|pa'l|pal|pour|pra|pro`],
  ["copula", String.raw`[,:]\s*(?:es|son|it'?s|it is|they'?re|they are)`],
  ["okafter", String.raw`(?:is|are|es|son|esta|estan|also|tambien|too)\s+(?:fine|ok|okay|bien|vale|allowed|welcome|permitid[oa]s?|bienvenid[oa]s?)|(?:fine|vale)(?=\s*(?:[,.;:!]|$))`],
  ["postyes", String.raw`(?:si|yes|yeah)(?=\s*(?:[,.;:!?]|$)|\s+(?:y|and|pero|but)(?![\p{L}]))`]
];
/* where a sentence ends: not after "Dr" or "St" ("Dr. Dre"), not in ".." ("Fred again.."), not "!" inside a name ("Panic! at the
   Disco"); an ellipsis does end one */
const SENT_END = String.raw`\.{3,}|…|(?<!(?:^|[^\p{L}])(?:dr|mr|mrs|ms|st|jr|sr|ft|feat|vs|mt|vol|no)|\.)\.(?!\.)(?!(?<=\d\.)\d)|!(?!\s+(?:at|of|in|on|de|del|en)\s)|[;?\n¿¡]`;
const CUE_RE = new RegExp(CUE_TABLE.map(([, s]) => `(?<![\\p{L}\\p{N}'])(${s})(?![\\p{L}\\p{N}])`).join("|") + "|(" + SENT_END + ")|(,)|(:)", "giu");
const CUE_TYPES = [...CUE_TABLE.map(([t]) => t), "sent", "comma", "colon"];
const UNIVERSAL = /(?:^|[^\p{L}])(?:todo|toda|todos|todas|cualquier|cualquiera|lo que sea|everything|anything|all|whatever|anyone|everyone)(?:[^\p{L}]|$)/u;
const ALSO_LATER = /(?:^|[^\p{L}])(?:tambien|also|too|as well|plus)(?:[^\p{L}]|$)/u;
let POLC = null;
/* raw: the text as typed (same positions as low, or mapped by fm), for the capitalized-name rule */
/* between a "no" and a purpose, words that don't end what the "no" covers: general words for songs, articles, "is"
   ("no songs for kids", "sin música para niños", "no es para fiesta") */
const SONGW = /(?:^|\s)(?:the|any|some|las?|los|el|una?s?|songs?|tracks?|music|musica|canciones|cancion|temas?|stuff|cosas?|nada|anything|something|nothing|algo|es|son|sea|sean|is|are|be|it'?s|this|esto|esta|este)(?=\s|$)/g;
function polarity(low, raw, fm) {
  const n = low.length, pol = new Int8Array(n + 1).fill(PO), cue = new Int32Array(n + 1).fill(-1), cueEnd = new Int32Array(n + 1).fill(-1), isCue = new Uint8Array(n + 1);
  const ev = []; let m; CUE_RE.lastIndex = 0;
  while ((m = CUE_RE.exec(low))) { const k = m.slice(1).findIndex(x => x !== undefined); ev.push({ s: m.index, e: m.index + m[0].length, t: CUE_TYPES[k], w: m[0] }); if (!m[0].length) CUE_RE.lastIndex++; }
  /* a known genre name is read whole before any cue: a cue word inside one ("pon" in "pon-chak disco") isn't a cue, and a number
     right after a cue that starts one ("no 2 tone", "sin 3-step") isn't a name like "Zero 7" */
  const GS = genreSpans(low), inGenre = i => GS.some(([a, b]) => i > a && i < b) || GS.some(([a, b]) => i === a && b > i), startsGenre = i => GS.some(([a]) => a === i);
  for (let j = ev.length - 1; j >= 0; j--) { const x = ev[j]; if (x.t === "sent" || x.t === "comma" || x.t === "colon") continue;
    if (inGenre(x.s) && GS.some(([a, b]) => x.s >= a && x.e <= b && (x.s > a || b > x.e))) { ev.splice(j, 1); continue; }
    /* a cue running into a genre's name ("no tan" in "no tân cổ giao duyên"): only the part before the name is read for a cue */
    const g = GS.find(([a]) => x.s < a && a < x.e); if (!g) continue; ev.splice(j, 1);
    const re = new RegExp(CUE_RE.source, "giu"), part = low.slice(0, g[0]) + "q".repeat(g[1] - g[0]) + low.slice(g[1]); re.lastIndex = x.s; let mm; const add = [];
    while ((mm = re.exec(part)) && mm.index < g[0]) { if (!mm[0].length) { re.lastIndex++; continue; } if (mm.index + mm[0].length > g[0]) continue; const k = mm.slice(1).findIndex(v => v !== undefined); add.push({ s: mm.index, e: mm.index + mm[0].length, t: CUE_TYPES[k], w: mm[0] }); }
    ev.splice(j, 0, ...add); }
  const R = i => (raw ? raw[fm ? fm[Math.min(i, fm.length - 1)] : i] || "" : "");
  const nameWord = x => { if (!raw || x.t !== "neg" && x.t !== "pos" && x.t !== "posv") return false; const c = R(x.s); if (c !== c.toUpperCase() || c === c.toLowerCase()) return false;
    { const d = /^\s+(?=\d)/.exec(low.slice(x.e, x.e + 4)); if (d && !startsGenre(x.e + d[0].length)) return true; } /* "Zero 7" */
    const before = low.slice(0, x.s).replace(/\s+$/, ""); if (!before || /[.!?\n¿¡:"“(]$/.test(before)) return false;
    const nx = /\S/.exec(low.slice(x.e)), c2 = nx ? R(x.e + nx.index) : "", pw = /(\S+)\s*$/.exec(before), c0 = pw ? R(pw.index) : "";
    return (c2 && c2 !== c2.toLowerCase()) || (c0 && /\p{L}/u.test(c0) && c0 !== c0.toLowerCase() && !/[,;]$/.test(before)); };
  const E = ev.filter(x => !nameWord(x)), clauseStart = i => { let s = 0; for (const x of E) { if (x.s >= i) break; if (x.t === "sent" || x.t === "bound") s = x.e; } return s; };
  let st = PO, cs = -1, ce = -1, last = 0, negComma = false; /* negComma: a comma just closed a "no" ("no reggaeton, except Bad Bunny") */
  let repeated = false; /* each ruled-out item carries its own "no" ("no trap, no drill, …"): an item after a comma without one is wanted */
  const fill = (a, b) => { for (let i = a; i < b; i++) { pol[i] = st; cue[i] = st === PO ? -1 : cs; cueEnd[i] = st === PO ? -1 : ce; } };
  const set = (s, x) => { st = s; if (s !== PO) { cs = x.s; ce = x.e; } };
  for (let j = 0; j < E.length; j++) { const x = E[j]; fill(last, x.s); for (let i = x.s; i < x.e; i++) { pol[i] = PO; cue[i] = -1; cueEnd[i] = -1; isCue[i] = 1; } last = x.e;
    const nc = negComma; negComma = false;
    switch (x.t) {
      case "neg": if (nc && !low.slice(last, x.s).trim()) repeated = true; set(NE, x); break;
      case "instead": set(NE, x); break;
      case "soft": set(SO, x); break;
      case "exc": {
        if (/^menos$/.test(x.w) && st !== NE && !UNIVERSAL.test(low.slice(clauseStart(x.s), x.s))) { set(SO, x); break; } /* "menos reguetón": less of it */
        if (/^(aparte de|apart from|aside from|besides|ademas de)$/.test(x.w) && ALSO_LATER.test(low.slice(x.e, (E.find(y => y.s > x.e && y.t === "sent") || { s: n }).s))) { set(PO, x); break; } /* "aparte de X, también Y" */
        set(st === NE || nc ? PO : NE, x); break; } /* an exception to a "no", even after its comma, is wanted */
      case "sent": case "bound": repeated = false; set(PO, x); break;
      case "pos": case "posv": case "copula": case "hist": set(PO, x); break;
      /* a purpose after a ruled-out thing isn't ruled out ("no reggaeton for the gym"); right after the cue it is ("nothing for kids") */
      /* …nor when only a general word for songs is between ("no songs for kids", "sin música para niños") */
      case "purpose": if (st !== PO && /[\p{L}\p{N}]/u.test(low.slice(ce, x.s).replace(SONGW, " "))) set(PO, x); break; /* a year is content too ("nada de los 2010 pa acá") */
      case "comma": {
        if (st !== NE) { set(PO, x); break; }
        /* a list goes on after a "no": "no reggaeton, trap or dembow", "sin salsa, bachata ni merengue". With only "and"/"y" it might
           be a list or a fresh request, so what follows is softened (said back) rather than guessed */
        const nx = E.slice(j + 1).find(y => y.t !== "comma"), stop = nx ? nx.s : n, between = low.slice(x.e, stop);
        if (nx && nx.t === "neg" && /^(ni|nor|neither)$/.test(nx.w)) break;
        /* what the "no" covered was lyrics or vocals: what's listed after is another kind of thing, and wanted ("without lyrics, lofi or piano") */
        if (VOCALW.test(low.slice(ce, x.s)) && !/[\p{L}]/u.test(low.slice(ce, x.s).replace(VOCALW_G, " ").replace(/\b(?:the|any|las?|los|el|con|with)\b/g, " "))) { set(PO, x); negComma = true; break; }
        if (/(?:^|[^\p{L}])(?:or|o|u|ni|nor)(?:[^\p{L}]|$)/u.test(between) && (!nx || !["pos", "posv", "copula", "okafter", "postyes"].includes(nx.t))) break;
        if (!repeated && /(?:^|[^\p{L}])(?:and|y|e)(?:[^\p{L}]|$)/u.test(between) && (!nx || ["sent", "bound"].includes(nx.t))) { set(SO, x); break; }
        set(PO, x); negComma = true; break; }
      case "colon": if (st !== PO && !low.slice(ce, x.s).trim()) break; set(PO, x); break; /* "excluding: X" keeps the cue */
      default: break; } }
  fill(last, n + 1);
  /* "reggaeton-free", "explicit-free": the thing before "-free" */
  { const g = /([\p{L}][\p{L}\p{N}&'-]*?)-free(?![\p{L}])/gu; let mm; while ((mm = g.exec(low))) for (let i = mm.index; i < mm.index + mm[1].length; i++) { pol[i] = NE; cue[i] = mm.index + mm[1].length; cueEnd[i] = mm.index + mm[0].length; } }
  /* "keep reggaeton out", "leave the trap out": what sits between the verb and "out" */
  { const g = /(?:^|[^\p{L}])(?:keep|leave|cut|take|rule)\s+((?:[^\s,.;!?]+\s+){0,3}?[^\s,.;!?]+)\s+out(?![\p{L}])/gu; let mm;
    while ((mm = g.exec(low))) { const a = mm.index + mm[0].indexOf(mm[1]); for (let i = a; i < a + mm[1].length; i++) { pol[i] = NE; cue[i] = mm.index; cueEnd[i] = a; } } }
  /* after the thing: "X no", "X nope", "X sí", "X is fine": back to the start of its piece (or the piece before, when nothing is between) */
  const cut = new Set(["comma", "colon", "sent", "bound", "copula", "neg", "pos", "posv", "exc", "instead", "soft"]);
  for (let j = 0; j < E.length; j++) { const x = E[j]; if (!["postneg", "postyes", "okafter"].includes(x.t)) continue;
    let b = x.s, k = j - 1; while (k >= 0 && !cut.has(E[k].t)) k--; let a = k >= 0 ? E[k].e : 0;
    if (!low.slice(a, b).trim() && k >= 0 && (E[k].t === "comma" || E[k].t === "colon" || (E[k].t === "sent" && E[k].w === "?"))) { b = E[k].s; let k2 = k - 1; while (k2 >= 0 && !cut.has(E[k2].t)) k2--; a = k2 >= 0 ? E[k2].e : 0; }
    /* "a little drill is fine": allowed, but still only some of it (the soft cue right before keeps it softened) */
    if (x.t === "okafter" && k >= 0 && E[k].t === "soft" && E[k].e === a) continue;
    const v = x.t === "postneg" ? NE : PO; for (let i = a; i < b; i++) { pol[i] = v; cue[i] = v === NE ? x.s : -1; cueEnd[i] = v === NE ? x.e : -1; } }
  return { low, pol, cue, cueEnd, isCue };
}
const polOf = low => (POLC && POLC.low === low ? POLC : polarity(low));
const OK_AFTER = /^\s*(?:is|are|es|son|esta|estan|also|tambien|too)?\s*(?:fine|ok|okay|bien|vale|allowed|welcome|permitid[oa]s?|bienvenid[oa]s?)\b/;
const GENRES = [
  [/\b(reggaeton|regueton|reguetton|reggaton|regeton|regaeton|reggeaton|regeaton|regaton|reggaetton|perreo|dembow|urbano latino|musica urbana|latin urban)\b/, "Reggaeton"], [/\b(latin|latino|latina|latinos|musica latina|latin music)\b/, "Latin Music"],
  [/\bsalsa\b/, "Salsa"], [/\bcumbias?\b/, "Cumbia"], [/\b(regional mexicano|corridos?|corridos tumbados|tumbados?|banda(?! de\b)|mariachi|nortenos?|nortenas?|sierrenos?)\b/, "Traditional Mexicano"],
  [/\b(rap|hip[ -]?hop|trap|drill|grime|boom bap)\b/, "Rap/Hip Hop"], [/(?<![kjc]-?)\bpop\b/, "Pop"], [/\b(rock|punk|grunge|pop punk)\b/, "Rock"],
  [/\b(edm|dance music|dance-pop|house(?! (part(?:y|ies)|partying|music party|warming|cleaning|chores|work|keeping|hunting|plants?))|club music|eurodance)\b/, "Dance"], [/\b(electro|electronic|electronica|techno|trance|dubstep|drum and bass|dnb)\b/, "Electro"],
  [/\b(r&b|rnb|r ?n ?b|r and b)\b/, "R&B"], [/\b(soul|(?<!brazilian |baile |brasil |brazil )funk(?! carioca)|motown|disco)\b/, "Soul & Funk"], [/\b(alternative|alt|indie)\b/, "Alternative"],
  [/\b(reggae|dancehall)\b/, "Reggae"], [/\bjazz\b/, "Jazz"], [/\bcountry\b/, "Country"], [/\b(classical|clasica|orchestral|opera)\b/, "Classical"], [/\b(metal|metalcore|heavy metal)\b/, "Metal"],
  [/\b(afrobeats?|afro ?pop|amapiano|afro house|african)\b/, "African Music"], [/\b(k-?pop|j-?pop|c-?pop|asian|anime)\b/, "Asian Music"],
  [/\b(brazilian|brasil|brazil|brasileir[oa]|funk carioca|baile funk|sertanejo|pagode|bossa nova|mpb|forro)\b/, "Brazilian Music"], [/\bblues\b/, "Blues"], [/\bfolk\b/, "Folk"],
  [/\b(christian|gospel|worship|cristianas?|cristianos|alabanza)\b/, "Christian"], [/\b(soundtracks?|film music|movie music|game music|ost)\b/, "Films/Games"]
];
const MOODS = [
  [/\b((?<!dinner |cocktail |tea |garden |book |slumber |pajama |pijama |sleepover )part(y|ies)|(?<!cena |cena de )fiestas?|pregame|pre-game|turn up|club|perreo|rumba|jangueo|janguear|bellaqueo|antro|discoteca|carrete|parrandas?|vacil[oó]n|peda|previa|soiree|fete|festa|balada funk)\b/, "Party"],
  [/\b(hype|hyped|pump(ed)? up|intense|aggressive|bangers?|turnt|hard[- ]hitting|motivat\w*)\b/, "Hype"],
  [/\b(workout|gym|training|running|cardio|lifting|lift heavy|weightlifting|weights|spin class|spinning|entreno|entrenar|ejercicio|correr|pesas|treinar|treino|academia|malhar|courir|muscu|musculation|entrainement)\b/, "Workout"],
  [/\b(chill|chilling|relax\w*|calm|mellow|laid[- ]back|lo-?fi|tranquil[oa]s?|tranqui|easy listening|unwind|sunday morning)\b/, "Chill"],
  [/\b(romantic|romantic[oa]|love songs?|canciones de amor|date night|enamorad[oa]s?|cita|slow jams?|baladas?|ballads?)\b/, "Romantic"],
  [/\b(sad|tristes?|heartbreak|heartbroken|despecho|melanchol\w*|melancol\w*|crying|llorar|breakup|ruptura|depressing|depresiv[oa]s?|deprimentes?|gloomy)\b/, "Sad"],
  [/\b(dark|oscur[oa]|moody|sinister|eerie|gloomy)\b/, "Dark"],
  [/\b(feel[- ]good|happy|feliz|felices|alegres?|alegria|joyeux|joyeuses?|heureux|sunny|summer|verano|playa|beach|cheerful|good vibes|buena vibra|buen rollo|positive|positiv[oa])\b/, "Feel-good"],
  [/\b(sexy|sensual|seductive|bellac[oa]|intimate|intim[oa])\b/, "Sensual"],
  [/\b(focus|study|studying|estudiar|concentrat\w*|concentrar(?:me|se)?|concentracion|deep work|coding|reading|para leer|leyendo|para trabajar|trabajando|working|for work|reviser|travailler|estudar|estudando)\b/, "Focus"],
  [/\b(danceable|bailable|bailables|to dance|dance to|para bailar|for dancing|dancing|groovy|groove|dance ?floor|pista|bailar|dance (?:songs|tracks|hits|jams)|dancey|danser|pour danser|dancar|pra dancar)\b/, "Danceable"]
];
const ENERGY = [[/\b(high[- ]energy|energetic|energetic[oa]|enérgic[oa]|energic[oa]|upbeat|lively|fast[- ]paced|alta energia|(?:pura|puro|mucha|full|lots of|full of) (?:energia|energy)|movid[oa]s?|explosive|power)\b/, "high"],
  [/\b(low[- ]energy|mellow|soft|gentle|quiet|suaves?|tranquil[oa]s?|baja energia|calmad[oa]s?)\b/, "low"], [/\b(mid[- ]energy|medium energy|moderate energy|energia media)\b/, "medium"]];
const TEMPO = [[/\b(fast|rapid[oa]s?|uptempo|up-tempo|quick|acelerad[oa]s?)\b(?! paced)/, "fast"], [/\b(slow|lent[oa]s?|downtempo|down-tempo)\b(?!ed)/, "slow"], [/\b(mid-?tempo|medium tempo|tempo medio)\b/, "mid"]];
const LANGS = [[/\b(spanish|espanol|castellano|en espanol|latin lyrics|espagnol|espanhol)\b/, "es"], [/\b(english|ingles|en ingles|anglais|en anglais)\b/, "en"], [/\b(portuguese|portugues|em portugues|portugais)\b/, "pt"],
  [/\b(french|frances|francais|francaises?|francesa)\b/, "fr"], [/\b(italian|italiano)\b/, "it"], [/\b(german|aleman|deutsch)\b/, "de"], [/\b(korean|coreano)\b/, "ko"], [/\b(japanese|japones)\b/, "ja"],
  [/\b(chinese|chino|mandarin)\b/, "zh"], [/\b(russian|ruso)\b/, "ru"], [/\b(arabic|arabe)\b/, "ar"], [/\b(hindi)\b/, "hi"]];
/* (k-pop, j-pop, c-pop and Bollywood name styles, not required lyrics languages: the style check already asks for them, and their
   lyrics often mix languages; a language said in words still counts, 14 Dec 2026) */
const FRAMEW = new Set("do does doing have has having get play put hear add is are be was were it's its es son sea sean era fue and or nor plus & y o e u ni more any other some all too so very much the a an this that those these de del mas más otro otra otros otras ningun algun algo nada mucho mucha muchos muchas tanto tanta demasiado demasiada tipo kind sort style estilo like como even ever really nunca".split(" "));
const FUNCW = new Set("pa pa' pal la el lo los las de del al a en y o u e un una mi tu su se te me que is it as at on to in of an be or so".split(" "));
/* instrumental: "instrumental" wanted means no vocals, ruled out ("no instrumentals") means vocals; vocals, lyrics or singing ruled out
   means instrumental, unless what follows says it's about their content ("no lyrics about drugs", "sin letras vulgares") */
const INSTRW = /\b(instrumentales|instrumentals?)\b/;
const VOCALW = /\b(vocals?|voces|voz|vocales|vocalistas?|cantantes?|singers?|lyrics|letras?|singing|cantar|words|palabras|paroles|chant|vozes)\b(?!\s+(?:about|that|with|on|sobre|de|que|con|vulgar\w*|explicit\w*|groser\w*|fuertes?|mal[ao]s?|suci[ao]s?|obscen\w*|sexual\w*|violent\w*|fe[ao]s?|vulgar\w*)\b)/;
const VOCALW_G = new RegExp(VOCALW.source, "g");
const VOCAL_AFTER = /^(?:at|please|porfa|por|pls|plz|for|para|pa|and|y|or|o|ni|nor|but|pero|just|solo|only|whatsoever|alguna|ninguna|nada|in|en|on|either|tampoco|so|así)$/;
function instrOf(low, cls, mark) { let v = null;
  for (const x of hits(low, INSTRW, cls || [])) { if (x.soft) continue; v = !x.neg; if (mark) took(x); }
  for (const x of hits(low, VOCALW, cls || [])) { if (x.soft || !x.neg) continue;
    /* "no explicit lyrics", "no english lyrics", "no female vocals", "sin letras tristes": a kind of lyrics or voice, not none */
    const pw = /([\p{L}'][\p{L}'-]*)\s+$/u.exec(low.slice(Math.max(0, x.i - 24), x.i)), nw = /^\s+([\p{L}'][\p{L}'-]*)/u.exec(low.slice(x.i + x.m[0].length, x.i + x.m[0].length + 24));
    if ((pw && !NEGW.has(pw[1]) && !FRAMEW.has(pw[1]) && !FUNCW.has(pw[1]) && !/^(with|con|has|have|tenga|tengan|any)$/.test(pw[1])) || (nw && !VOCAL_AFTER.test(nw[1]))) continue;
    v = true; if (mark) took(x); }
  return v; }
const ANYLANG = /\b(any language|all languages|any languages|cualquier idioma|todos los idiomas|whatever language|any lang)\b/;
const BILINGUAL = /\b(spanglish|bilingual|bilingue)\b/;
const HITS_AVOID = /\b(overplayed|over-played|mainstream|comercial(?:es)?|commercial|top 40|radio hits?|viral|tiktok|snippets?|too popular|super popular|quemad[oa]s?|trillad[oa]s?)\b/;
const HITS_NICHE = /\b(underground|deep cuts?|hidden gems?|lesser[- ]known|less known|niche|obscure|joyitas?|poco conocid[oa]s?|under the radar|b-sides?)\b/;
const HITS_PREFER = /\b(hits|top hits|popular|chart|charting|exitos|famous|famos[oa]s?|bangers everyone knows|well[- ]known|conocid[oa]s?)\b/;
/* words that mean clean and words that mean explicit; the polarity map decides which way each is meant ("no swearing" is clean,
   "no clean edits" is explicit) */
const CLEAN = /\b(clean|limpi[oa]s|versi(?:o|ó)n(?:es)? limpias?|family[- ]friendly|kid[- ]friendly|for kids|for the kids|radio edits?|para ninos|apto para ninos|apta para ninos|censored|censura|censurad[oa]s?)\b/;
const AUDIENCE = /^(?:family[- ]friendly|kid[- ]friendly|for kids|for the kids|para ninos|apt[oa] para ninos)$/;
const EXPLICIT = /\b(explicit(?: lyrics| content| versions?)?|explicitas?|explicitos?|uncensored|dirty versions?|swearing|swear words|cursing|curse words|cuss words|profanity|bad words|groserias|groseras?|malas palabras|palabrotas|lenguaje fuerte|vulgar(?:idades|es)?|letras vulgares|explicitas)\b/;
const VERSIONS = /\b(remix(es)?|live versions?|en vivo|sped[- ]up|slowed|acoustic|acustic[oa]s?|covers?)\b/;
const THROWBACK = /\b(throwbacks?|old ?school|oldies|classics|clasicos|retro|vieja escuela|(?:reggaet?on|regg?ae?ton|reggeaton|reguet?on|perreo|dembow|musica|canciones|temas|rock|salsa|merengue|bachata|cumbia|pop|rap|trap|baladas?)\s+(?:viej[oa]s?|antigu[oa]s?|de antes))\b/;
/* common spellings of reggaetón the genre list doesn't hold */
const REGG_ALT = /\b(regueton|reguetton|reggaton|regeton|regaeton|reggeaton|regeaton|regaton|reggaetton)\b/, REGG_ONLY = new RegExp(`^(?:${REGG_ALT.source})$`);
const RECENT = /\b(recent|new music|new songs|newest|latest|current|nuev[oa]s|recientes|actuales|de ahora|fresh|this year|este ano)\b/;
const FILLER = new Set("pour pra pro mais genre comme quero musicas musiques chansons des les une un du the a an some songs song music tracks track stuff things vibes vibe artists artist bands band singers people like and or y o e de del la el los las con with by from of en mas more other otros otras canciones cancion musica temas tema artistas cosas rollo tipo estilo as such similar to also too even just only really very tbh lol pls plz please porfa xfa plis thx thanks gracias honestly literally xd jaja jajaja haha else everywhere anymore again ever rn tho ngl imo tonight today hoy esta ahorita ahora lately".split(" "));
const CUE_REF = /\b(like|similar to|such as|in the style of|sounds? like|think|influenced by|inspired by|e\.?g\.?|for example|parecid[oa]s? a|como|tipo|estilo|onda|al estilo de|rollo|artists? like|songs? like|references?|reference|vibes? (?:of|like)|from artists like|similar a|influencias? de|songs by|music by|tracks by|canciones de|musica de|temas de|artists such as|genre|comme|dans le style de|estilo de)(?![A-Za-z0-9À-ÿ])\s*[:]?\s*/g;
const CUE_MUST = /\b(must (?:have|include|be on it)|has to have|have to include|include|including|add|make sure (?:to (?:add|include))?|needs?|with|incluye|incluir|incluya|que tenga|tiene que tener|agrega|agregar|anade|pon|ponle|que este|que esten)(?![A-Za-z0-9À-ÿ])\s*[:]?\s*/g;
const COMMON = new Set(("i you he she it we they me him her us them my your his its our their this that these those what which who whom whose when where why how all any both each few more most other some such no nor not only own same so than too very can will just don should now one two three first last new old good bad great best better high low big small long short little right left real true false hot cool nice sweet hard soft light heavy fast slow loud quiet happy sad fun funny joke jokes silly cringe corny cheesy generic boring basic typical random weird strange classic modern fresh clean dirty dark bright warm cold summer winter spring fall day night morning evening weekend time year years life love heart world man woman girl boy baby people friends family home house car road city street beach sun moon star fire water rain wind sky way thing things stuff something anything everything nothing someone anyone everyone song songs track tracks hit hits album albums artist artists band bands singer rapper producer music sound sounds beat beats vibe vibes mood energy playlist list mix set radio video tiktok snippet snippets anthem anthems throwback throwbacks must should could would might may also even still again ever never always sometimes often maybe please thanks hello hey yes yeah okay ok fine well much many lot lots kind sort type style feel feeling think want need like make get go come see know take give find tell ask work play put keep let begin seem help show hear run move live believe bring happen write sit stand lose pay meet include continue set learn change lead understand watch follow stop create speak read spend grow open walk win offer remember consider appear buy wait serve die send expect build stay fall cut reach kill remain suggest raise pass sell require report decide pull  slower faster louder softer harder older newer heavier lighter darker happier sadder calmer irish british american english spanish mexican chilean argentine argentinian peruvian cuban colombian brazilian french german italian japanese korean chinese african jamaican canadian australian swedish norwegian dutch russian indian arab arabic andean caribbean chileno chilena mexicano mexicana argentino argentina peruano peruana colombiano colombiana cubano cubana espanol espanola ingles americano americana britanico irlandes frances aleman italiano japones coreano africano africana brasileno brasilena andino andina caribeno caribena latino latina venezolano boricua dominicano monday tuesday wednesday thursday friday saturday sunday lunes martes miercoles jueves viernes sabado domingo morning dinner lunch breakfast cena almuerzo desayuno cursi cursis repetitive repetitivo repetitiva cursilerias cursileria" +
  "yo tu el ella nosotros ustedes ellos mi mis su sus nuestro que cual quien cuando donde como todo todos nada algo alguien nadie bueno buena malo mala mejor peor alto bajo grande pequeno nuevo nueva viejo vieja rapido lento suave fuerte feliz triste caliente frio dia noche manana tarde semana ano anos vida amor corazon mundo hombre mujer chica chico gente amigos familia casa carro calle playa sol luna fuego agua cancion canciones tema temas musica artista artistas sonido ritmo vibra lista algo cosas tipo estilo onda rollo sin con para por pero tambien muy mas menos solo siempre nunca ahora hoy").split(" "));
const MONTHS = /^(january|february|march|april|may|june|july|august|september|october|november|december|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)$/;

function lexiconWord(w) {
  const x = deacc(w).trim(); if (!x) return true; if (FILLER.has(x) || COMMON.has(x)) return true;
  return [...GENRES, ...MOODS, ...ENERGY, ...TEMPO, ...LANGS].some(([re]) => new RegExp("^(?:" + re.source.replace(/^\\b|\\b$/g, "") + ")$").test(x)) ||
    HITS_AVOID.test(x) || HITS_NICHE.test(x) || HITS_PREFER.test(x) || CLEAN.test(x) || EXPLICIT.test(x) || VERSIONS.test(x) || THROWBACK.test(x) || RECENT.test(x) || /\d/.test(x) || MONTHS.test(x) ||
    /\b(sesentas?|setentas?|ochentas?|noventas?|dosmiles|dos miles|energy|tempo|bpm|mood|years?|anos?|decadas?|decades?|languages?|idiomas?|lyrics|letras|playlist|lista|songs?|canciones|vibes?|hits?|beats?|sound|sonido|anthems?|himnos?|feel|sentir|night|noche|day|dia|morning|manana|weekend|finde)\b/.test(x);
}
function clauses(text) {
  const out = [], ends = [...String(text).matchAll(new RegExp(SENT_END, "giu"))].map(x => x.index); let m; const sents = []; let p0 = 0;
  for (const e of ends) { if (e > p0) sents.push({ 0: text.slice(p0, e), index: p0 }); p0 = e + 1; } if (p0 < text.length) sents.push({ 0: text.slice(p0), index: p0 });
  for (m of sents) { const parts = m[0].split(/\b(?<!(?:anything|everything|all|nothing|todo|nada) )(?=but |pero |however |sino |aunque )/); let off = m.index; for (const p of parts) { out.push({ s: off, e: off + p.length }); off += p.length; } }
  return out;
}
/* find every match of re; return {val, neg, allowed} per hit, judging negation inside its own comma-separated segment */
/* the parts of the text some rule used, collected while read() runs, so the rest can be reported as not understood */
let SPANS = null, NEGHITS = null; const ALSO = []; const alsoRead = (...res) => { for (const re of res) if (re instanceof RegExp) ALSO.push(new RegExp(re.source.normalize("NFKD").replace(/[\u0300-\u036f]/g, ""), "i")); };
const used = (a, b) => { if (SPANS && b > a) SPANS.push([a, b]); };
const markAll = (low, re) => { const g = new RegExp(re.source, "g" + (re.flags.includes("u") ? "u" : "")); let m; while ((m = g.exec(low))) { used(m.index, m.index + m[0].length); if (!m[0].length) g.lastIndex++; } };
const took = x => { used(x.i, x.i + x.m[0].length); if (x.negAt >= 0) used(x.negAt, x.i); };
/* idioms with a style word in them that don't name the style ("soul-crushing", "soul searching", "in a funk", "rock bottom", "rock solid"):
   blanked (same length, so positions still match the typed text) before anything looks for styles */
const IDIOMS = /\b(?:soul[- ]?crushing|soul[- ]?searching|in a funk|rock[- ]bottom|rock[- ]solid)\b/g;
const blankIdioms = s => s.replace(IDIOMS, m => " ".repeat(m.length));
function foldMap(raw, low) {
  if (raw.length === low.length) return null;
  const L2R = []; let i = 0; for (const ch of raw) { const d = deacc(ch); for (let k = 0; k < d.length; k++) L2R.push(i); i += ch.length; }
  if (L2R.length !== low.length) return null; L2R.push(raw.length); return L2R;
}
const rawSlicer = (raw, FM) => (a, e) => { if (!FM) return raw.slice(a, e); const s0 = FM[Math.min(a, FM.length - 1)]; let j = e; while (j < FM.length - 1 && FM[j] === FM[e - 1]) j++; return raw.slice(s0, FM[j]); };
const lowOfRaw = (FM, n) => { if (!FM) return k => k; const R = new Int32Array(n + 1).fill(-1); for (let k = FM.length - 1; k >= 0; k--) R[FM[k]] = k; for (let k = n - 1; k >= 0; k--) if (R[k] < 0) R[k] = R[k + 1]; return k => R[Math.min(k, n)]; };
function hits(low, re, cls, quiet) {
  const P = polOf(low), g = new RegExp(re.source, "g"); const res = []; let m;
  while ((m = g.exec(low))) {
    const i = m.index, end = i + m[0].length, after = low.slice(end, end + 24);
    const ok = OK_AFTER.exec(after); if (ok) used(end, end + ok[0].length);
    let at = i; while (at < end - 1 && (P.isCue[at] || /\s/.test(low[at]))) at++; /* a phrase can start with a cue word ("for kids"): judged where its words are */
    const p = ok ? (P.pol[at] === SO ? SO : PO) : P.pol[at], x = { /* "a little X is fine": still some of it, not the focus */ m, i, neg: p !== PO, soft: p === SO, negAt: p !== PO ? P.cue[at] : -1, cueEnd: p !== PO ? P.cueEnd[at] : -1, allowed: !!ok }; res.push(x);
    /* a ruled-out phrase counts as read only where a rule takes it (took); the rest are said back as not used */
    if (x.neg && !x.allowed) { if (NEGHITS) NEGHITS.push(x); } else if (!quiet || x.allowed) used(i, i + m[0].length);
    if (m[0].length === 0) g.lastIndex++;
  }
  return res;
}
/* what can be an artist's name (audit 12 Dec 2026, §8.2: narrative fragments routed to artists). Names are only candidates the catalog
   checks, but a phrase that isn't shaped like a name shouldn't be looked up at all: a description ("a wedding song", "canciones de
   desamor"), a theme or a clause ("about grief", "sobre el duelo", "que no sea…"), the listener's own history ("songs I already know")
   or a sentence ("I've heard before"). Judged by shape, not by a list of examples. */
const DESCW = /^(?:songs?|tracks?|tunes?|music|musica|canciones|cancion|temas?|stuff|things|cosas|vibes?|genres?|generos?|styles?|estilos?|artists?|artistas?|bands?|bandas|singers?|cantantes|versions?|versiones|remix(?:es)?|covers?|hits?|exitos|playlists?|listas?)$/;
/* first words that show a phrase isn't a name: a theme, a clause, an indefinite description, a pronoun */
const LEADW = new Set(("about sobre acerca que for para to with con from desde in on at than that which who whom this these those esto esta este estos estas ese esa eso esos esas " +
  "a an un una unos unas my mi mis your tu tus his her our nuestro nuestra their i i'm i've i'd im ive we you they he she yo nosotros ellos ellas me te se le les nos os " +
  "anything something everything nothing algo nada todo any some cualquier ningun ninguna ninguno how como cuando when where donde while mientras if because porque").split(" "));
/* first words that only introduce one ("es Bad Bunny", "the Weeknd", "el reggaeton de Daddy Yankee") */
const INTROW = new Set(("es son is are it's it’s its el la los las the de del by of por " +
  /* verbs that only lead to what is heard: "no quiero escuchar reguetón", "don't play Drake" */
  "listen hear play have see get put include add escuchar oir poner tener ver incluir agregar meter sonar bailar").split(" "));
/* words inside a phrase that make it a clause, not a name ("I already know", "que no sea", "songs I've heard before") */
const VERBW = /^(?:already|ya|before|antes|heard|hear|know|knew|conozco|conoces|escuch\w+|oido|have|has|had|he|hemos|is|are|was|were|es|son|era|fue|sea|sean|isn't|aren't|about|sobre)$/;
function nameLike(n) {
  const w = String(n || "").trim().split(/\s+/); if (!w[0]) return false; const lowW = x => x === x.toLowerCase();
  if (w.some(x => lowW(x) && DESCW.test(deacc(x)))) return false; /* a lowercase description word; "Harry Styles" is a name */
  if (lowW(w[0]) && LEADW.has(deacc(w[0]))) return false;
  if (w.length === 1 && lowW(w[0]) && INTROW.has(deacc(w[0]))) return false;
  if (/^i(?:'m|'ve|'d|'ll|’m|’ve|’d|’ll)?$/i.test(w[0]) && (!w[1] || lowW(w[1]))) return false;
  if (w.length === 1 && lowW(w[0]) && VERBW.test(deacc(w[0]))) return false;
  if (w.length > 1 && w.slice(1).some(x => lowW(x) && VERBW.test(deacc(x)))) return false;
  return true; }
/* a name's leading words that only introduce it ("es Bad Bunny", "el reggaeton de Daddy Yankee", "la música de Bad Bunny") */
function cleanName(n) { let w = String(n || "").trim().split(/\s+/);
  const article = x => /^(el|la|los|las|the)$/.test(deacc(x));
  const musicWord = x => { const d = deacc(x); return lexiconWord(x) && !FILLER.has(d) && !COMMON.has(d) && !INTROW.has(d); };
  while (w.length > 1 && w[0] === w[0].toLowerCase() && /\p{L}/u.test(w[0]) && !LEADW.has(deacc(w[0])) && (article(w[0]) ? musicWord(w[1]) : INTROW.has(deacc(w[0])) || lexiconWord(w[0]))) w = w.slice(1);
  w = w.join(" ").replace(/\s+(?:por favor|porfa|please|pls|plz|xfa|thanks|gracias)$/i, "").split(/\s+/);
  while (w.length > 1 && w[w.length - 1] === w[w.length - 1].toLowerCase() && FILLER.has(deacc(w[w.length - 1]))) w = w.slice(0, -1);
  return w.join(" "); }
const DEGREE = /^(?:too|so|very|overly|super|that|really|extra|muy|tan|tanto|tanta|demasiado|bien|re|medio|mucho|mucha)\s+\S/;
const QUANTW = /^(?:mucho|mucha|muchos|muchas|tanto|tanta|demasiado|demasiada|much|lots?|poco|poca|nada|algo)$/i;
const PEOPLEW = /^(?:(?:boy|girl|male|female|k-?pop|pop|rock|latin)\s+)?(?:groups?|bands?|dancers?|singers?|rappers?|artists?|djs?|producers?|guys?|girls?|chicas?|chicos?|cantantes?|grupos?|bandas?|raperos?|artistas?|mucho|mucha|muchos|muchas|tanto|tanta)$/;
const VERB_ES = /^(?:pon|pongas?|pongan|ponga|ponemos|meta[ns]?|metas|salga[ns]?|suene[ns]?|toque[ns]?|toques|incluya[ns]?|incluyas|agregue[ns]?|agregues|falte[ns]?|faltar|puede[ns]?|haya[ns]?|hay|sea[ns]?|este[ns]?|escuche[ns]?|escuches|oiga[ns]?|repita[ns]?|vuelva[ns]?|aparezca[ns]?)$/;
const ADJ_END = /(?:ive|ous|ful|ic|ical|able|ible|ish|less|ivo|iva|ivos|ivas|oso|osa|osos|osas|ico|ica|icos|icas|ante|antes|ente|entes|ble|bles)$/;
/* the name in a ruled-out piece: a capitalized name after lowercase lead-in words ("pongas a Bad Bunny", "anything by Drake"), unless the
   lead-in makes it a theme ("about Drugs"); otherwise what follows the last style word ("pongas nada de reguetón" → nothing,
   "reggaeton de daddy yankee" → "daddy yankee"); then the introducing words off */
const THEMEW = /(?:^|\s)(?:about|sobre|acerca|regarding|que hablen|que traten)(?:\s|$)/i;
function nameFromPiece(piece, isStyle) {
  let w = String(piece || "").trim().split(/\s+/).filter(Boolean); if (!w.length) return "";
  const up = w.findIndex((x, i) => i > 0 && /^[A-ZÁÉÍÓÚÑÜ$]/.test(x));
  if (up > 0 && w[0] === w[0].toLowerCase() && /\p{Ll}/u.test(w[0])) { if (THEMEW.test(" " + deacc(w.slice(0, up).join(" ")) + " ")) return ""; return w.slice(up).join(" "); }
  if (w.every(x => x === x.toLowerCase())) { let ls = -1; w.forEach((x, i) => { if (isStyle(x) || (i + 1 < w.length && isStyle(x + " " + w[i + 1]))) ls = isStyle(x) ? i : i + 1; });
    if (ls >= 0) { w = w.slice(ls + 1); if (w.length && !/^(de|del|by|from|of|por)$/.test(deacc(w[0]))) return ""; while (w.length && /^(de|del|by|from|of|por|a|al)$/.test(deacc(w[0]))) w = w.slice(1); } }
  return w.join(" "); }
/* a piece that describes songs rather than naming anyone: "songs about drugs", "canciones de desamor", "music for studying", "songs I know" */
const DESC_PIECE = new RegExp(`(?:^|\\s)(?:songs?|tracks?|tunes?|music|musica|canciones|cancion|temas?|stuff|cosas)\\s+\\S`, "i");
/* words that make a capitalized run a playlist title, not a name */
const TITLE_TAIL = /^(?:songs?|tracks?|canciones|hits|exitos|mix|mixes|music|musica|playlist|lista|classics|clasicos|remix(?:es)?|versions?|vibes?)$/i, TITLE_HEAD = /^(?:top|best|mejores|lo|grandes|greatest)$/i;
/* "Mumford & Sons", "Florence + the Machine": an ampersand between single capitalized words joins one name (kept together while a list is split) */
const joinAmp = t => String(t || "").replace(/(^|[\s,])([A-ZÁÉÍÓÚÑÜ][\p{L}'’.!-]*)\s*([&+])\s*((?:the\s+)?[A-ZÁÉÍÓÚÑÜ][\p{L}'’.!-]*)(?=$|[\s,])/gu, (m0, p, a, op, b) => lexiconWord(a) || lexiconWord(b.replace(/^the\s+/i, "")) ? m0 : `${p}${a}\u2063${op === "&" ? "\u2064" : "\u2065"}\u2063${b.replace(/\s+/g, "\u2063")}`);
const unAmp = x => x.replace(/\u2064/g, "&").replace(/\u2065/g, "+").replace(/\u2063/g, " ");
function splitNames(chunk) {
  const lead = /^(?:ni|nor|neither|tampoco|i (?:want|need|like|love|wanna|mean)|we (?:want|need)|give me|gimme|quiero|queremos|dame|me gustan?|something|some|more|a few|a bunch of|lots of|mostly|mainly|just|only|maybe|especially|sobre todo|mucho|mucha|the music of|music by|songs by|canciones de|musica de|temas de|stuff by|artists like|songs like|canciones|songs)\s+/i;
  const tail = /\s+(?:vibes?|type(?: of)?|style|energy|songs?|music|stuff|canciones|musica|tracks|either|tampoco|too|also)$/i;
  const joined = joinAmp(chunk);
  return joined.split(/\s*(?:,|\/|&| and | y | or | o | e | ni | nor | plus | as well as |\+)\s*/i).map(unAmp).map(x => {
    x = x.trim().replace(/^["“”'‘]+|["“”'‘]+$/g, "").trim(); let y;

    while ((y = x.replace(lead, "").replace(tail, "")) !== x) x = y.trim();
    return x;
  /* a phrase holding a known word is a description, unless it's typed as a name: two or more words, each capitalized ("Green Day";
     "Old School", all known words, still isn't) */
  }).filter(x => x && x.length >= 2 && x.split(/\s+/).length <= 5 && !(lexiconWord(x) && !digitName(x) && !titleName(x) && !typedName(x)) && (!x.split(/\s+/).every(w => lexiconWord(w)) || titleName(x) || digitName(x)));
}
const typedName = x => { const w = x.split(/\s+/); if (w.length < 2 || x === x.toUpperCase() || /\d/.test(x) || !w.every(t => /^[A-ZÁÉÍÓÚÑÜ]/.test(t))) return false;
  const d = deacc(x); return ![HITS_AVOID, HITS_NICHE, HITS_PREFER, CLEAN, EXPLICIT, VERSIONS, THROWBACK, RECENT].some(re => new RegExp("^(?:" + re.source.replace(/^\\b|\\b$/g, "") + ")$").test(d)); }; /* "Old School", "Deep Cuts" are phrases MIXER reads */
/* "A Day to Remember", "Never Shout Never": three or more words, each capitalized except short connectors */
const titleName = x => { const w = x.split(/\s+/); if (x === x.toUpperCase() || w.some(t => GENRES.some(([re]) => new RegExp(`^(?:${re.source.replace(/^\\b|\\b$/g, "")})$`).test(deacc(t))) || (genreIndex().has(gk(t)) && gk(t).length > 3))) return false;
  return w.length >= 3 && /^[A-ZÁÉÍÓÚÑÜ]/.test(w[0]) && w.every(t => /^[A-ZÁÉÍÓÚÑÜ\d]/.test(t) || /^(to|and|for|in|on|at|a|an|of|the|with|from|y|de|del|la|el|los|las)$/.test(t)) && w.filter(t => /^[A-ZÁÉÍÓÚÑÜ]/.test(t)).length >= 2; };
const digitName = x => /\d/.test(x) && (/^[A-Z]{1,3}\d{1,3}$/.test(x) || ((/[A-ZÁÉÍÓÚÑÜ]/.test(x) || /^[a-z]{3,}-?\d{2,}$/.test(x)) && /\p{L}{2,}/u.test(x))) && !/\b(?:19|20)\d{2}s?\b|\bbpm\b|\b\d0'?s\b|\b\d{2,3}\s*-\s*\d{2,3}\b/i.test(x) && !(x.replace(/[\d-]+/g, " ").trim() || "x").split(/\s+/).every(lexiconWord);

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
/* where known genre names of more than one word (or with a digit or hyphen) sit in a lowercased text: [start, end) pairs, longest first */
const GSPC = new Map();
function genreSpans(low) {
  if (GSPC.has(low)) return GSPC.get(low); const idx = genreIndex(), out = []; if (!idx.size) return out;
  const toks = []; const re = /[a-z0-9&'-]+/g; let m; while ((m = re.exec(low))) toks.push({ w: m[0], i: m.index });
  const used = new Set();
  for (let n = 4; n >= 1; n--) for (let i = 0; i + n <= toks.length; i++) {
    if ([...Array(n).keys()].some(k => used.has(i + k))) continue;
    const words = toks.slice(i, i + n).map(t => t.w); if (n === 1 && !/[\d-]/.test(words[0])) continue;
    if (n > 1 && [...Array(n - 1).keys()].some(k => { const gap = low.slice(toks[i + k].i + toks[i + k].w.length, toks[i + k + 1].i); return /[^\s-]/.test(gap) && !(gap === "." && /\d$/.test(toks[i + k].w) && /^\d/.test(toks[i + k + 1].w)); })) continue;
    if (!idx.has(gk(words.join(" "))) || words.every(w => FUNCW.has(w) || NEGW.has(w))) continue;
    for (let k = 0; k < n; k++) used.add(i + k); out.push([toks[i].i, toks[i + n - 1].i + toks[i + n - 1].w.length]);
  }
  if (GSPC.size > 200) GSPC.clear(); GSPC.set(low, out); return out;
}
const NOMUSIC_NEXT = /^(climbing|food|detectors?|detecting|hands|chores|cleaning|bottom)$/, NOMUSIC_AMBIG = /^(part(?:y|ies)|partying|warming|work|keeping|hunting|plants?|chairs?|rooms?|areas?|music party)$/;
function findGenres(low, cls) {
  const idx = genreIndex(); if (!idx.size) return []; const P = polOf(low);
  const toks = []; const re = /[a-z0-9&'-]+/g; let m; while ((m = re.exec(low))) toks.push({ w: m[0], i: m.index });
  const out = [], used = new Set(), later = [];
  for (let n = 4; n >= 1; n--) for (let i = 0; i + n <= toks.length; i++) {
    if ([...Array(n).keys()].some(k => used.has(i + k))) continue;
    if (n > 1 && [...Array(n - 1).keys()].some(k => { const gap = low.slice(toks[i + k].i + toks[i + k].w.length, toks[i + k + 1].i); return /[,.;:!?/|()]/.test(gap) && !(gap === "." && /\d$/.test(toks[i + k].w) && /^\d/.test(toks[i + k + 1].w)); })) continue; /* not across punctuation (a decimal point is not: "trance 2.0") */
    const words = toks.slice(i, i + n).map(t => t.w); let g = idx.get(gk(words.join(" ")));
    if (!g) g = idx.get(gk(words.map(w => (w.length > 4 && /s$/.test(w) && !/ss$/.test(w) ? w.slice(0, -1) : w)).join(" ")));
    /* an ambiguous word counts when it's clearly about music: "christmas songs", "house music", "lounge tracks" */
    if (!g) continue; if (n > 1 && words.every(w => FUNCW.has(w) || NEGW.has(w))) continue; /* "pa la" (Spanish, "to the") isn't the genre pala, "not a" isn't nóta */
    /* a style word naming something else with the word after it: "rock climbing", "soul food"; for a word that is also an ordinary
       word, "house party", "house cleaning", "lounge chair" */
    { const nx = toks[i + n] && !/[,.;:!?]/.test(low.slice(toks[i + n - 1].i + toks[i + n - 1].w.length, toks[i + n].i)) ? toks[i + n].w : "";
      if (n === 1 && nx && (NOMUSIC_NEXT.test(nx) || (AMBIG.has(g) && NOMUSIC_AMBIG.test(nx)))) continue; }
    /* a word that is also an ordinary word ("house", "lounge") counts when it's clearly about music: "house music", or another style,
       a BPM figure or a cue right before it in the same request ("no house", "puro house") — decided once every other style is known */
    if (n === 1 && AMBIG.has(g) && !(CLEAR.has(g) && toks[i + 1] && MUSICW.test(toks[i + 1].w))) { if (CLEAR.has(g)) later.push({ i, g }); continue; }
    if (n === 1 && gk(g) === "banda" && ((toks[i + 1] && /^(de|favorita|nueva|que|mas|más)$/.test(toks[i + 1].w)) || (toks[i - 1] && /^(una|mi|tu|su|esta|esa|otra|la|cualquier)$/.test(toks[i - 1].w)))) continue;
    for (let k = 0; k < n; k++) used.add(i + k); take(i, n, g);
  }
  for (const { i, g } of later) { if (used.has(i)) continue; const at = toks[i].i, c = cls.find(c => at >= c.s && at < c.e) || { s: 0, e: low.length };
    const alone = /(?:^|[,;:(])\s*$/.test(low.slice(c.s, at)) && /^\s*(?:$|[,;.)!])/.test(low.slice(toks[i].i + toks[i].w.length));
    const ctx = alone || out.some(o => o.at >= c.s && o.at < c.e) || /\d{2,3}\s*bpm/.test(low) || (P.cueEnd[at] >= 0 && !low.slice(P.cueEnd[at], at).trim()) || /(?:^|\s)(?:solo|only|just|puro|pura|some|algo de|mas)\s+$/.test(low.slice(Math.max(0, at - 12), at));
    if (ctx) { used.add(i); take(i, 1, g); } }
  return out;
  function take(i, n, g) { const at = toks[i].i, end = toks[i + n - 1].i + toks[i + n - 1].w.length, p = P.pol[at];
    out.push({ g, at, end, neg: p === NE, soft: p === SO }); if (SPANS && p !== SO) SPANS.push([at, end]); }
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
    if (artists.some(a => a === a.toLowerCase() && !/\d/.test(a) && /\p{L}/u.test(a) && a.split(/\s+/).every(w => lexiconWord(w)))) continue; /* "Black Sabbath - classic heavy metal only": a description after the dash */
    const sure = capped(artists[0]) || capped(t0) || cuts.length >= 2;
    if (!sure && (!(caseless(artists[0]) || caseless(t0)) || genreish(t0) || artists.some(genreish))) continue;
    const end = arts[arts.length - 1][1] - (tail && i + 1 === segs.length - 1 ? lastA.length - artists[artists.length - 1].length : 0);
    songs.push(Object.assign({ title: t0, artist: artists[0], artists, s: base + tt[0], e: base + end }, sure ? {} : { tentative: true }));
  }
  return songs;
}
/* a name typed capitalized, not just a sentence's first word: another word of it is capitalized too, or it starts mid-sentence
   ("No neoclassical dark wave" is a sentence starting with "No"; "Daft Punk and Justice", "like Beach House" are names) */
const typedCap = (text, n) => { if (n.split(/\s+/).slice(1).some(w => /^[\p{Lu}$\d]/u.test(w))) return true; const i = String(text || "").indexOf(n);
  return i > 0 && !/(?:^|[.!?\n¿¡:]|[.!?]["”’')])\s*$/.test(String(text).slice(0, i)); };
function read(text) {
  const once = t => { try { return readText(t); } finally { SPANS = null; NEGHITS = null; POLC = null; } };
  const r = once(text), P = listNames(text, r, once);
  for (const n of [...r.referenceArtists, ...r.excludeArtists]) /* names a cue placed ("like…", "no…"); a capitalized phrase alone may be a title ("Pura Salsa") */
    if (/\s/.test(n) && /^[A-ZÁÉÍÓÚÑÜ$\d]/.test(n) && n !== n.toUpperCase() && typedCap(text, n) && !genreIndex().has(gk(n)) && n.split(/\s+/).some(w => isGenreWord(w)) && !P.includes(n) && P.length < 8 && n.split(/\s+/).some(w => !/^(?:of|the|in|on|and|y|de|del|la|el|los|las|a|an|&)$/i.test(w) && !Object.entries(once(w).traits).some(([k, v]) => v && v !== "any" && (!Array.isArray(v) || v.length)))) P.push(n);
  /* "Daft Punk" isn't punk: a name holding a style word and a word that reads as nothing on its own ("Techno in German" is all read) */
  if (!P.length) return r;
  /* names found by their place in a list are kept out of the second reading (so "Beach House" adds no "house", "Japanese Breakfast"
     no language) and put back afterwards, with the role that reading gives their place */
  let t2 = String(text || "").normalize("NFC"); const map = new Map();
  P.forEach((n, i) => { const ph = "Qzx" + String.fromCharCode(97 + i) + "q"; map.set(ph, n); t2 = t2.replace(new RegExp(`(^|[^\\p{L}\\d])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\d])`, "gu"), (m, a) => a + ph); });
  const back = v => (typeof v === "string" ? v.replace(/Qzx[a-z]q/g, ph => map.get(ph) || ph) : Array.isArray(v) ? v.map(back) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, back(x)])) : v);
  return back(once(t2));
}
/* Names by their place in a list: "Yes, Genesis and Rush", "Low and Slowdive", "Calle 13 y Orishas", "311, Sublime and Slightly
   Stoopid". Items of one list are the same kind of thing, so a capitalized item listed with a name the reading found is a name too,
   unless it reads as something else on its own (a style, a mood, a decade: "Reggaeton, Bad Bunny and Ozuna", "Chill, Bon Iver…") or
   the reading said it back as not understood only because it couldn't place it. */
const LIST_SKIP = /^(please|hey|hi|hello|ok|okay|so|also|just|maybe|some|songs?|music|like|give|play|put|make|add|mix|i|i'm|im|i'd|i've|it's|its|that's|let's|we|you|they|he|she|my|me|mi|dame|pon|ponme|quiero|algo|canciones|musica|temas|tipo|como|and|y|or|o|but|pero|monday|tuesday|wednesday|thursday|friday|saturday|sunday|weekend|lunes|martes|miercoles|jueves|viernes|sabado|domingo|january|february|march|april|june|july|august|september|october|november|december|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)$/;
const LIST_CLOSER = /^(?:m[aá]s|more|similar|similares|parecid[oa]s|others?|otr[oa]s|etc\.?|etcetera|stuff|stuff like that|things like that|that kind of thing|and so on|so on|the like|whatever|cosas? as[ií]|lo que sea|todo eso|tal)$/i;
const LIST_CUE = /^(?:(?:no|not|sin|without|solo|only|just|ni|nor|except|excepto|menos|like|tipo|como|also|tambien|plus|more|mas)\s+)+/i;
/* a style typed with one letter wrong, missing, extra or swapped ("balads", "reggeaton" are caught too): words of 6+ letters only */
function styleTypo(w) { w = deacc(String(w || "")).toLowerCase(); if (w.length < 6 || !/^[a-z]+$/.test(w) || genreIndex().has(gk(w)) || lexiconWord(w) || VERB_ES.test(w) || /(?:ar|er|ir)$/.test(w)) return null;
  const one = (a, b) => { if (Math.abs(a.length - b.length) > 1) return false; let i = 0; while (i < a.length && a[i] === b[i]) i++; if (i === a.length && i === b.length) return false;
    const ra = a.slice(i), rb = b.slice(i); return ra.slice(1) === rb.slice(1) || ra.slice(1) === rb || ra === rb.slice(1) || (ra.length > 1 && ra[0] === rb[1] && ra[1] === rb[0] && ra.slice(2) === rb.slice(2)); };
  const c = []; for (const [k, g] of genreIndex()) { if (/\s/.test(k) || k.length < 5) continue; if (one(w, k) || (w.endsWith("s") && one(w.slice(0, -1), k))) c.push(g); }
  /* only a style the reader knows by name ("ballad", not "bagad"; "chicas" isn't "chicha") */
  return c.find(g => lexiconWord(g) || new RegExp("^(?:" + EXTRA_STY.source.replace(/^\\b|\\b$/g, "") + ")$").test(deacc(g))) || null; }
/* styles named on their own besides the main table (read as keywords) */
const EXTRA_STY = /\b(lo-?fi|ambient|piano|acoustic guitar|synthwave|city pop|bedroom pop|phonk|jersey club|drill|baile funk|guaracha|bachata|merengue|vallenato|tango|flamenco|bolero|kizomba|dancehall|soca|grime|garage|deep house|tech house|afro house|trance|hyperpop|shoegaze|emo|neo soul|boom bap|jazz rap|jazz-hop|chillhop|bossa nova)\b/;
const isGenreWord = w => { const k = gk(w); return genreIndex().has(k) || GENRES.some(([re]) => new RegExp(`^(?:${re.source.replace(/^\\b|\\b$/g, "")})$`).test(deacc(w))); };
function listNames(text, r, once) {
  const t = String(text || "").normalize("NFC"), known = new Set([...r.referenceArtists, ...r.excludeArtists, ...(r.maybeArtists || []).map(c => c.name),
    ...[...r.include, ...r.references, ...r.excludeSongs].flatMap(x => [x.title, x.artist, ...(x.artists || [])])].filter(Boolean).map(x => deacc(String(x)).trim()));
  if (!known.size) return [];
  const unread = new Set((r.unread || []).map(u => deacc(u).trim())), out = [];
  const W = "[A-ZÁÉÍÓÚÑÜ$\\d][\\p{L}\\d$'’.!*-]*", C = "(?:de|del|la|el|los|las|the|of|da)";
  const itemRe = new RegExp(`(${W}(?:\\s+(?:${W}|${C}(?=\\s+[A-ZÁÉÍÓÚÑÜ\\d])))*)`, "u");
  /* text typed in capitals says nothing by its capitals */
  const letters = t.replace(/[^\p{L}]/gu, ""), shouting = letters.length >= 8 && letters.replace(/[^\p{Lu}]/gu, "").length / letters.length > .6;
  const facet = x => { if (unread.has(deacc(x)) || x.split(/\s+/).some(w => unread.has(deacc(w)))) return false;
    const q = once(x), tr = q.traits, k = gk(x); if ([...(tr.keywords || []), ...(tr.notStyles || [])].some(y => gk(y) === k)) return true;
    if ((q.unread || []).length || (q.referenceArtists || []).length || (q.maybeArtists || []).length) return false;
    const set = Object.entries(tr).filter(([key, v]) => v && v !== "any" && (!Array.isArray(v) || v.length) && !(key === "genres")).map(([key]) => key);
    if (x.split(/\s+/).length === 1) return set.length > 0;
    /* words it reads as something else, with a year or in capitals ("Trap Latino 2023", "CLASICOS DEL PERREO"): a description */
    return set.length > 0 && (/\d/.test(x) || x === x.toUpperCase()) || (set.length === 1 && !set.includes("keywords")); };
  const PREP = /^(?:for|para|pa|to|in|en|at|on|with|con|from|desde|please|por|porfa|pls|y|and|o|or|,)$/i, inKnown = x => [...known].some(k => (" " + k + " ").includes(" " + deacc(x) + " ") || (" " + deacc(x) + " ").includes(" " + k + " "));
  for (const seg of t.split(new RegExp(SENT_END + String.raw`|[:()]|\s[-–—]\s`, "giu"))) { if (seg === undefined) continue;
    const items = seg.split(/\s*,\s*|\s+(?:and|y|e|&|\+|or|o|ni|nor)\s+/i).map(x0 => { const x1 = x0.trim().replace(LIST_CUE, ""); if (/^[a-z]{3,}-?\d{2,}$/.test(x1)) return x1; /* "blink-182" */ const m = itemRe.exec(x1); if (!m) return null;
      const run = m[1].replace(/[.!-]+$/, "").trim(), next = (x1.slice(m.index + m[0].length).trim().split(/\s+/)[0] || "");
      /* a capitalized word right before a style or other described word modifies it ("Irish folk", "UK drill", "Sunday dinner") */
      return next && !PREP.test(next) && (lexiconWord(next) || isGenreWord(next)) ? null : run; });
    if (!items.some(x => x && known.has(deacc(x)))) continue;
    for (const x of items) { if (!x || known.has(deacc(x)) || out.includes(x) || x.split(/\s+/).length > 5 || LIST_SKIP.test(deacc(x).toLowerCase()) || LIST_CLOSER.test(x) || (shouting && x === x.toUpperCase()) || !/\p{L}{2}|\d{3}/u.test(x)) continue;
      if (/^\d{1,2}s?$|^\d{2,4}s$|^(?:19|20)\d\d$|^'\d\ds$/.test(x) || inKnown(x)) continue; /* a decade, a year, a short number; part of a known name, or holding one */
      if (!facet(x)) out.push(x); }
  }
  return out.slice(0, 8);
}
function readText(text) {
  /* "la disco" / "discoteca" in Spanish is the club, not the genre */
  /* Spanish genre names, in the English form the genre list and the scene map use */
  /* "prog" alone is progressive rock, but not inside a genre's own name ("avant-prog", "symphonic prog") */
  const ES_G = [[/\bprog\b(?![- ]?(?:rock|metal|house|trance))/g, (m, at, str) => { const pw = /([\p{L}\d]+)[- ]$/u.exec(str.slice(0, at)), nw = /^[- ]([\p{L}\d]+)/u.exec(str.slice(at + m.length));
      return (pw && genreIndex().has(gk(pw[1] + " " + m))) || (nw && genreIndex().has(gk(m + " " + nw[1]))) ? m : "progressive rock"; }], [/\brock alternativo\b/g, "alternative rock"], [/\bjazz experimental\b/g, "experimental jazz"], [/\b(los )?(sesenta|setenta|ochenta|noventa)s?\b/g, (m, a, d) => ({ sesenta: "60s", setenta: "70s", ochenta: "80s", noventa: "90s" })[d.toLowerCase()] || m], [/\brock (pesado|duro)\b/g, "hard rock"], [/\brock suave\b/g, "soft rock"], [/\bmetal pesado\b/g, "heavy metal"], [/\brock(?= en espa(n|ñ)ol\b)/g, "latin rock"], [/\b(rock latino|rock nacional)\b/g, "latin rock"], [/\brock cl(a|á)sico\b/g, "classic rock"], [/\bpop latino\b/g, "latin pop"],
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
  const low = blankIdioms(deacc(rawT)); const cls = clauses(low); SPANS = []; NEGHITS = []; const FM = foldMap(rawT, low), rs = rawSlicer(rawT, FM); POLC = polarity(low, rawT, FM);
  const tr = { genres: [], moods: [], keywords: [], energy: "", tempo: "", bpm: null, era: null, languages: [], notLanguages: [], explicit: "any", versions: false, avoidHits: false, preferHits: false };
  const out = { name: "", summary: "", include: [], references: [], referenceArtists: [], excludeArtists: [], excludeSongs: [], traits: tr, verifyNames: true };
  const add = (arr, v) => { if (v && !arr.includes(v)) arr.push(v); };
  /* every style word, wanted or ruled out by the same map: a ruled-out one is a ruled-out style whichever list found it */
  const notStyle = v => { if (!v || gk(v) === "instrumental") return; tr.notStyles = tr.notStyles || []; if (!tr.notStyles.some(n => gk(n) === gk(v))) tr.notStyles.push(v); };
  const styleWord = w => (REGG_ALT.test(w) ? "reggaeton" : w);
  const FG = findGenres(low, cls), inLonger = x => FG.some(f => f.at <= x.i && x.i + x.m[0].length <= f.end && f.end - f.at > x.m[0].length);
  /* a ruled-out style with a describing word in front ("no slow jazz", "no mainstream pop", "no mumble rap") isn't the whole style,
     which MIXER can't narrow that way: said back. Any word counts except words that only frame the "no" ("no more rap", "nada de
     rap", "no other rap") and styles themselves ("no trap rap" is two styles). A language in front is a kind too ("no spanish rap") */
  const qualified = at => { if (FG.some(f => f.at < at && f.end > at)) return false; const pw = /([\p{L}'][\p{L}\p{N}'-]*)\s+$/u.exec(low.slice(Math.max(0, at - 24), at));
    if (!pw) return false; const w = pw[1], P = polOf(low); if (at - pw[0].length < P.cueEnd[at]) return false; /* part of the cue itself ("no quiero rap") */
    if (VERBW.test(w) || VERB_ES.test(w) || /(?:ing|ar|er|ir)$/.test(w) && w.length > 4 && !isGenreWord(w) && !/(?:ular|iar)$/.test(w)) return false; /* a verb ("tired of hearing reggaeton", "no vayas a meter electrónica") */
    return !FRAMEW.has(w) && !NEGW.has(w) && !FUNCW.has(w) && !isGenreWord(w) && !/^\d/.test(w) && P.pol[at - pw[0].length] !== PO; };
  for (const [re, name] of GENRES) for (const x of hits(low, re, cls)) { if (x.soft) continue; if (x.neg) { if (!/^(latin[oa]?s?|alt|asian)$/.test(x.m[0]) && !inLonger(x) && !qualified(x.i)) { notStyle(styleWord(x.m[0])); took(x); } continue; }
    add(tr.genres, name); if (x.m[0].length > 2 && !/^(latin[oa]?s?|pop|rock|dance music|alt|asian)$/.test(x.m[0])) add(tr.keywords, styleWord(x.m[0])); }
  for (const x of hits(low, EXTRA_STY, cls)) { if (x.soft) continue; if (x.neg) { if (!inLonger(x) && !qualified(x.i)) notStyle(x.m[0]); took(x); } else add(tr.keywords, x.m[0]); } /* "no uk drill" isn't "no drill" */
  for (const x of FG) { if (x.soft || gk(x.g) === "instrumental") continue; if (x.neg) { if (!qualified(x.at)) notStyle(x.g); continue; } if (!tr.keywords.some(k => gk(k) === gk(x.g))) add(tr.keywords, x.g); }
  /* a style asked for with one kind of it ruled out by a word alone ("salsa, pero que no sea romántica", "jazz but nothing smooth"):
     that kind is out, the style stays in */
  for (const x of FG) { if (x.neg || x.soft) continue; const stop = low.slice(x.end).search(/[.;!?\n]/), e = stop < 0 ? low.length : x.end + stop, wre = /\p{L}+/gu; wre.lastIndex = x.end; let w;
    while ((w = wre.exec(low)) && w.index < e) { if (POLC.pol[w.index] !== NE || w[0].length < 4 || isGenreWord(w[0]) || LANGS.some(([re]) => re.test(w[0])) || SPANS.some(([a, b]) => a <= w.index && w.index < b)) continue; /* a style, a language or a word another rule read is itself */
      const g = [w[0] + " " + x.g, x.g + " " + w[0]].map(ph => genreIndex().get(gk(ph))).find(Boolean); if (g) { notStyle(g); used(w.index, w.index + w[0].length); } } }
  for (const x of hits(low, REGG_ALT, cls)) { if (x.soft) continue; took(x); if (x.neg) notStyle("reggaeton"); else if (!tr.keywords.some(k => gk(k) === "reggaeton")) add(tr.keywords, "reggaeton"); }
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
    const cue = x.negAt >= 0 && x.cueEnd > x.negAt ? rs(x.negAt, x.cueEnd) : "no";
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
  /* years: ranges asked for are joined; a ruled-out side ("nothing after 1995", "nada antes del 2018") is a limit applied to them */
  const yr = [], ycap = { lo: null, hi: null };
  for (const x of hits(low, /\b((?:19|20)\d{2})\s*(?:-|–|to|a|hasta|through|thru|al|y)\s*((?:19|20)\d{2})\b/, cls)) if (!x.neg) yr.push([+x.m[1], +x.m[2]]);
  if (!yr.length) {
    /* "after 2010" is 2010 on; "nothing after 2010" is up to 2010 (and the other way round for "before") */
    for (const x of hits(low, /\b(from|since|desde(?: el)?|after|despues del?|posterior(?:es)? a|post-?|starting|a partir del?|newer than|more recent than|later than|mas recientes? que|mas nuevas? que)\s*((?:19|20)\d{2})\b(\s*(?:on|onwards?|and (?:later|after|up)|forward|till now|to now|to today|en adelante|para aca|hasta hoy|hasta ahora|\+))?/, cls)) { if (x.soft) continue;
      if (x.neg) { if (!/^(from|since|desde|starting|a partir)/.test(x.m[1])) { ycap.hi = Math.min(ycap.hi == null ? 9999 : ycap.hi, +x.m[2]); took(x); } continue; } yr.push(x.m[1] === "from" && !x.m[3] ? [+x.m[2], +x.m[2]] : [+x.m[2], CUR]); }
    for (const x of hits(low, /\b(?:before|until|up to|antes del?|anterior(?:es)? a|hasta(?: el)?|pre-?|older than|earlier than|no later than|mas viejas? que|mas antiguas? que)\s*((?:19|20)\d{2})\b/, cls)) { if (x.soft) continue; if (x.neg) { took(x); ycap.lo = Math.max(ycap.lo == null ? 0 : ycap.lo, +x.m[1]); } else yr.push([1900, +x.m[1]]); }
    /* "2020 en adelante", "2018 onwards": that year to now, with no "from" in front */
    for (const x of hits(low, /\b((?:19|20)\d{2})\s*(?:en adelante|para adelante|pa(?:ra|')?\s*(?:aca|adelante)|onwards?|and (?:up|beyond)|or (?:newer|more recent))(?![a-z])/, cls)) if (!x.neg) yr.push([+x.m[1], CUR]);
    for (const x of hits(low, /\b((?:19|20)\d{2})\s*(?:or|and|o|y)\s*(earlier|before|older|antes|later|after|newer|despues|mas tarde)\b/, cls)) if (!x.neg) yr.push(/earlier|before|older|antes/.test(x.m[2]) ? [1900, +x.m[1]] : [+x.m[1], CUR]);
    /* decades written out: "los noventas", "los dosmiles", "the noughties" */
    for (const [re, d] of [[/\b(?:los |las )?(?:sesentas?)\b/, 1960], [/\b(?:los |las )?setentas?\b/, 1970], [/\b(?:los |las )?ochentas?\b/, 1980], [/\b(?:los |las )?noventas?\b/, 1990],
      [/\b(?:los )?dos ?miles?\b|\bnoughties\b/, 2000]]) for (const x of hits(low, re, cls)) if (!x.neg && !x.soft) yr.push([d, Math.min(d + 9, CUR)]);
    /* two decades joined: "los 80 y 90", "les années 80 et 90", "the 80s and 90s" (also as a range: "de los 70 a los 90") */
    for (const x of hits(low, /\b(?:the |los |las |anos |annees |decada de los )((?:19|20)?\d0)'?s?\s*(?:y|e|et|and|&|,|a|al|to|-|–|hasta)\s*(?:los |the |anos |annees )?((?:19|20)?\d0)'?s?(?![\p{L}\d])/u, cls)) {
      if (x.neg || x.soft) continue; const dd = [+x.m[1], +x.m[2]].map(d => (d < 100 ? d + (d >= 30 ? 1900 : 2000) : d)); if (dd[0] < 1900 || dd[1] > CUR || dd[1] < dd[0]) continue; yr.push([dd[0], Math.min(dd[1] + 9, CUR)]); }
    for (const x of hits(low, /\b(early|late|mid|principios de los|finales de los|mediados de los)?\s*(?:the |los |la decada de los |anos |annees |dos anos )?((?:19|20)?\d0)'?s?\b(?=s|'s|\s|$|[,;:.!?)])/, cls)) {
      const t = x.m[0]; if (!/s\b|'s|los |decada|anos |annees /.test(t + low.slice(x.i + t.length, x.i + t.length + 2))) continue; if (x.neg) continue;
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
  if (ycap.lo != null || ycap.hi != null) { const e = tr.era || [1900, CUR]; tr.era = [Math.max(e[0], ycap.lo == null ? 0 : ycap.lo), Math.min(e[1], ycap.hi == null ? 9999 : ycap.hi)]; if (tr.era[0] > tr.era[1]) tr.era = [ycap.lo || 1900, ycap.hi || CUR]; }
  // languages, read from lyrics later
  if (ANYLANG.test(low)) { for (const [re, l] of LANGS) for (const x of hits(low, re, cls)) if (x.neg && !x.soft && !x.allowed) { add(tr.notLanguages, l); took(x); } } /* "any language except English" */
  else {
    for (const [re, l] of LANGS) for (const x of hits(low, re, cls)) { if (x.allowed || x.soft) continue; if (x.neg) { add(tr.notLanguages, l); took(x); } else add(tr.languages, l); }
    if (BILINGUAL.test(low)) { add(tr.languages, "es"); add(tr.languages, "en"); }
    tr.notLanguages = tr.notLanguages.filter(l => !tr.languages.includes(l));
  }
  for (const x of hits(low, CLEAN, cls)) { if (x.soft) continue; took(x); if (x.neg && AUDIENCE.test(x.m[0])) continue; tr.explicit = x.neg ? "explicit" : "clean"; }
  for (const x of hits(low, EXPLICIT, cls)) { if (x.soft) continue; took(x); if (x.neg) tr.explicit = "clean"; else if (x.allowed) { if (tr.explicit !== "clean") tr.explicit = "any"; } else tr.explicit = "explicit"; }
  for (const x of hits(low, VERSIONS, cls)) { if (x.soft) continue; tr.versions = !x.neg; took(x); }
  for (const x of hits(low, HITS_AVOID, cls, true)) if (x.neg) { tr.avoidHits = true; took(x); } /* "viral on tiktok" alone: no rule */
  for (const x of hits(low, HITS_NICHE, cls)) if (!x.neg) { tr.avoidHits = true; tr.gems = true; }
  { const v = instrOf(low, cls, true); if (v !== null) tr.instrumental = v; }
  [ANYLANG, BILINGUAL, /\b(baladas?|ballads?)\b/, ...ALSO,
   /(?:\b(?:around|about|approx(?:imately)?|roughly|at|near|cerca de|alrededor de|unos|como)\s*|~\s*)?\d{2,3}\s*(?:(?:-|–|to|a)\s*\d{2,3}\s*)?bpm\b/,
   /\b(?:clean|explicit|radio|original)\s+(?:versions?|edits?|versiones|version)\b/].forEach(re => markAll(low, re));
  if (!tr.tempo && !tr.bpm && hits(low, /\bslow jams?\b/, cls).some(x => !x.neg && !x.allowed)) tr.tempo = "slow"; /* "no slow jams" isn't a request for slow */
  if (!tr.energy && hits(low, /\b(slow jams?|baladas?|ballads?)\b/, cls).some(x => !x.neg && !x.allowed)) tr.energy = "low"; /* "nada de baladas" isn't a request for low energy */
  if (!tr.avoidHits) for (const x of hits(low, HITS_PREFER, cls)) { if (x.soft) continue; if (x.neg && !x.allowed) { tr.avoidHits = true; took(x); } else if (!x.allowed) tr.preferHits = true; } /* "nothing too famous", "que no sea tan conocido" */
  // names: quoted titles, "Title by Artist", then cue-word lists, "X vibes", Capitalized names
  const seen = new Set(); const role = (s, base) => base;
  const styleTok = x => { const k = gk(x); return REGG_ONLY.test(deacc(x)) || genreIndex().has(k) || genreIndex().has(k.replace(/s$/, "")) || GENRES.some(([re]) => new RegExp(`^(?:${re.source.replace(/^\\b|\\b$/g, "")})$`).test(deacc(x))); };
  const isGenre = n => { const ix = genreIndex(), k = gk(n); return REGG_ONLY.test(deacc(n).trim()) || ix.has(k) || ix.has(k.replace(/s$/, "")) || (tr.keywords || []).concat(tr.notStyles || []).some(x => gk(x) === k); };
  const push = (kind, item) => { if (typeof item === "string" && (!item || isGenre(item) || !nameLike(item) || LIST_CLOSER.test(item.trim()))) return; const k = kind + "|" + deacc(JSON.stringify(item)); if (seen.has(k)) return; seen.add(k); out[kind].push(item); };
  /* a name's role: ruled out or softened by the polarity map; otherwise a must-include or a reference by the nearest cue before it */
  const lo = lowOfRaw(FM, raw.length), polRaw = k => POLC.pol[lo(k)];
  const ctxRole = k => { const p = polRaw(k); if (p === NE) return "ex"; if (p === SO) return "soft"; const i = lo(k), c = cls.find(c => i >= c.s && i < c.e) || { s: 0 }, before = low.slice(Math.max(c.s, i - 60), i);
    const lastMatch = (re) => { let mm, last = -1; const g = new RegExp(re.source, "g"); while ((mm = g.exec(before))) last = mm.index; return last; };
    return lastMatch(CUE_MUST) > lastMatch(CUE_REF) ? "must" : "ref"; };
  const qre = /["“”«»]([^"“”«»\n]{2,80})["“”«»](?:\s*(?:by|de|from|of|-|–|—)\s*([^,.;\n"“”]+?))?(?=\s*(?:[,.;\n!?)]|$| and | y | or | o | but | pero ))/g; const masked = raw.split("");
  while ((m = qre.exec(raw))) { const r = ctxRole(m.index); const item = { title: m[1].trim(), artist: (m[2] || "").trim() };
    if (r !== "soft") push(r === "ex" ? "excludeSongs" : r === "must" ? "include" : "references", item); for (let k = m.index; k < m.index + m[0].length; k++) masked[k] = " "; }
  /* "no vocals", "sin letra": the instrumental trait, never a name to look up (low and raw line up character for character) */
  for (const re of [INSTRW, VOCALW]) { const g = new RegExp(re.source, "g"); let mm; while ((mm = g.exec(low))) for (let k = mm.index; k < mm.index + mm[0].length; k++) { const r = FM ? FM[k] : k; if (r < masked.length) masked[r] = " "; } }
  for (const d of DASHED) { const r = ctxRole(d.s); if (r !== "soft") push(r === "ex" ? "excludeSongs" : r === "must" ? "include" : "references", d.free ? { title: d.title, artist: "", free: true } : Object.assign({ title: d.title, artist: d.artist, artists: d.artists, either: true }, d.tentative ? { tentative: true } : {})); for (let k = d.s; k < d.e; k++) masked[k] = " "; }
  const rest = masked.join(""); const restLow = deacc(rest), restSlice = rawSlicer(rest, foldMap(rest, restLow)); /* ß → ss: positions differ */
  const byre = /([\p{L}\d'’$!¡?¿&. ]{2,50}?)\s+by\s+([\p{L}\d'’$!&. ]{2,40}?)(?=\s*(?:[,.;\n!?]|$| and | or | but ))/gu;
  while ((m = byre.exec(rest))) { const t0 = m[1].replace(/^.*\b(?:like|such as|include|including|add|must have|has to have|no|not|without|sin|tipo|como|with|skip|avoid|except|excepto|anything|something|everything|nothing|nada|hate|odio|ban|remove|quita|saca)\s+/i, "").trim(); if (!t0 || lexiconWord(t0) || t0.split(/\s+/).length > 7) continue;
    if (/^(songs?|music|tracks|stuff|anything|something|canciones)$/i.test(t0)) continue; const r = ctxRole(m.index + m[0].indexOf(t0)); if (r !== "soft") push(r === "ex" ? "excludeSongs" : r === "must" ? "include" : "references", { title: t0, artist: m[2].trim() }); }
  const cueNames = (re, kind) => { const g = new RegExp(re.source, "g"); let mm;
    while ((mm = g.exec(restLow))) { const st = mm.index + mm[0].length; const c = cls.find(c => st >= c.s && st <= c.e) || { e: restLow.length }; let end = c.e;
      const stopRe = new RegExp(/:|,\s*(?:es|son|is|are|it'?s|it is)\s|\b(like|similar to|such as|but|pero|must|include|without|except|no |not |sin |cero |zero |pas de |sans |sem |nem |mais |pa'? |pa'l |pal |pour |pra |also|tambien|with|con |for |para |that |que |who |which |solo |solamente |only |just |instead|en cambio|mas bien)/.source, "g"), sl = restLow.slice(st, end); let nm = stopRe.exec(sl);
      /* a stop word right at the start: typed capitalized it is part of the name ("tipo Sin Bandera…"); otherwise the cue is what
         follows ("with no curse words"), left to the polarity runs */
      if (nm && nm.index === 0) { const c0 = rest[st] || ""; if (c0 === c0.toLowerCase()) continue; while ((nm = stopRe.exec(sl)) && nm.index === 0) { if (!nm[0].length) stopRe.lastIndex++; } }
      const nxt = nm ? nm.index : -1; if (nxt > 0) end = st + nxt;
      if (POLC.pol[st] !== PO) continue; /* ruled out or softened: the polarity map's runs below decide those */
      const chunkRaw = restSlice(st, end), ns = splitNames(chunkRaw), capd = ns.some(n => /^[A-ZÁÉÍÓÚÑÜ$\d]/.test(n));
      for (const n of ns) { if (/\sby\s/i.test(n) || (capd && n === n.toLowerCase() && !/\s/.test(n) && /(?:y|ful|ous|ive|ic|al|ish|ing|ed)$/.test(deacc(n)))) continue; push("referenceArtists", cleanName(n)); } } }; /* names typed capitalized: a lowercase item beside them describes ("…, dreamy and slow") */
  cueNames(CUE_REF, "referenceArtists"); cueNames(CUE_MUST, "include");
  /* ruled-out names: whatever a "no" governs, cut where the map says the "no" stops, so a positive request after it ("pon salsa", "folk
     is ok", "punk sí") is never banned */
  { const usedLow = new Uint8Array(low.length + 1); for (const [x0, x1] of SPANS) for (let i = Math.max(0, x0); i < Math.min(low.length, x1); i++) usedLow[i] = 1;
    const runText = (a, k) => { let t = ""; for (let i = a; i < k; i++) t += usedLow[lo(i)] ? "§" : rest[i]; return t.replace(/§+/g, " § ").replace(/\s+/g, " "); };
    let a = -1, prevRun = null; for (let k = 0; k <= rest.length; k++) { const neg = k < rest.length && polRaw(k) === NE && rest[k] !== "\n"; if (neg && a < 0) a = k;
      if (!neg && a >= 0) { const txt = runText(a, k), th = THEMEW.exec(" " + deacc(txt) + " "); /* "nothing about money or guns": all of it is a theme */
        const pieces = joinAmp(th ? txt.slice(0, Math.max(0, th.index - 1)) : txt).split(/\s*(?:,|\/|&|\s(?:and|y|or|o|e|ni|nor|plus)\s)\s*/i).map(unAmp);
        for (const piece0 of pieces) {
          if (!piece0.trim() || isGenre(piece0.trim())) continue;
          const hasUp = /\s[A-ZÁÉÍÓÚÑÜ$]/.test(" " + piece0.trim().split(/\s+/).slice(1).join(" ")); if (!hasUp && DESC_PIECE.test(deacc(piece0))) continue;
          /* a lowercase item beside a style or other read words is more of the same kind, not a name ("que no sea guaracha ni aleteo") */
          const afterFacet = prevRun && prevRun.facet && /^\s*(?:,|ni|nor|or|o|u|y|and|&)?\s*$/i.test(rest.slice(prevRun.end, a)); /* "guaracha ni aleteo": the run before, joined by "ni" */
          if ((pieces.some(q => q !== piece0 && /§/.test(q)) || afterFacet) && piece0.trim() === piece0.trim().toLowerCase() && !/\s/.test(piece0.trim())) continue;
          const p0 = (nameFromPiece(piece0.replace(/\s(?:que|that|who|which|cuz|because|porque|ya que)\s.*$/i, ""), x => x === "§" || styleTok(x)) || "");
          if (p0 === p0.toLowerCase() && /^(?:the|those|these|any|his|her|their|las|los|esas|esos|sus|aquellas|aquellos)\s/.test(deacc(p0).trim()) && /(?:^|\s)(?:ones|singles?|songs?|tracks?|stuff|hits|bangers?|versions?|cuts|canciones|temas|cosas|versiones|editadas|editados|originales)$/.test(deacc(p0))) continue;
          { const ty = piece0.trim() === piece0.trim().toLowerCase() && !/\s/.test(piece0.trim()) && styleTypo(piece0.trim()); if (ty) { notStyle(ty); continue; } } /* "no balads" */
          /* "no Drake songs": the name, not "Drake songs" */
          const piece = p0.replace(/(?:\s+(?:songs?|tracks?|canciones|temas|hits))+$/i, "").trim(); if (!piece || /§/.test(piece) || !nameLike(piece)) continue;
          /* a lone lowercase word that reads as a verb or an adjective ("que no salga nada…", "nothing too repetitive") isn't a name */
          if (!/\s/.test(piece) && piece === piece.toLowerCase() && (VERB_ES.test(deacc(piece)) || ADJ_END.test(deacc(piece)))) continue;
          /* …nor one after "nothing", "nada" or a word of degree: "nothing too harsh", "nothing distracting", "nada muy cursi" */
          { const pl0 = deacc(piece0).toLowerCase().replace(/§/g, " ").replace(/\s+(?:please|porfa|por favor|pls|plz|xfa)$/, "").trim();
            if (/^lo\s+\S+$/.test(pl0) || PEOPLEW.test(pl0)) continue; } /* "nada de lo viejo", "no boy groups", "no dancers please", "sin bailar mucho" */
          { const p1 = deacc(piece0).trim(), bare = p1.replace(/^(?:(?:too|so|very|overly|super|really|extra|muy|tan|tanto|tanta|demasiado)\s+)+/, "");
            if (piece === piece.toLowerCase() && !/\s/.test(bare) && (bare !== p1 || /(?:^|\s)(?:nothing|nothin|nada|anything|algo)\s*$/i.test(deacc(rest.slice(Math.max(0, a - 14), a))))) continue; }
          for (const n of splitNames(piece)) { const c = cleanName(n); if (c && !/\sby\s/i.test(c) && !QUANTW.test(deacc(c))) push("excludeArtists", c); } } /* "sin bailar mucho": not "mucho" */
        prevRun = { end: k, facet: pieces.every(q => !q.trim() || /§/.test(q)) }; a = -1; } } }
  /* "leave her out", "sácalo", "no la pongas": a pronoun after a "no" means the artist just named */
  { const pr = /(?:^|[^\p{L}])(?:leave|keep|take|cut) (?:her|him|them) out|(?:quit|sac|elimin|evit)\w*?(?:la|lo|las|los)(?![\p{L}])|no (?:la|lo|las|los) (?:pongas|pongan|incluyas|metas|agregues)/gu; let mm;
    while ((mm = pr.exec(low))) { const before = rest.slice(0, FM ? FM[Math.min(mm.index, FM.length - 1)] : mm.index), names = [...before.matchAll(/[A-ZÁÉÍÓÚÑÜ$][\p{L}\d$'’&.!-]*(?:\s+[A-ZÁÉÍÓÚÑÜ$\d][\p{L}\d$'’&.!-]*)*/gu)].map(z => z[0]).filter(z => !lexiconWord(z) && nameLike(z) && !isGenre(z));
      const last = names[names.length - 1]; if (last) { for (const k of ["referenceArtists"]) out[k] = out[k].filter(x => deacc(x) !== deacc(last)); out.__pronounBan = (out.__pronounBan || []).concat(last); push("excludeArtists", last); } } }
  const vre = /([^.;!?\n]{2,90}?)\s+(?:vibes|type beat|type of|style|energy|wave)\b/gu;
  while ((m = vre.exec(rest))) { if (/\b(high|low|medium|mid|good|great|big|positive|chill|calm|party|summer|same|more|less|full|max|maximum|alta|baja|buena|mucha)\s*$/i.test(m[1])) continue;
    { const lw = deacc(m[0]).toLowerCase(); if (genreSpans(lw).some(([a, e]) => e === lw.length && /\s|-/.test(lw.slice(a, e)))) continue; } /* "neoclassical dark wave", "new wave": a genre's name, not "X vibes" */ const chunk = m[1].replace(/^.*\b(?:like|with|some|more|that|those|esa|ese|con|tipo)\s+/i, "").replace(/^[a-záéíóúñü'\s]+(?=[A-ZÁÉÍÓÚÑÜ$])/, ""); const r = ctxRole(m.index + m[0].length - 1); if (r === "soft") continue;
    for (const n of splitNames(chunk)) { if (/\sby\s/i.test(n) || n.split(/\s+/).length > 4) continue; push(r === "ex" ? "excludeArtists" : "referenceArtists", n); } }
  // Capitalized names anywhere (need a stronger catalog match: see minFans)
  const cap = /(?:^|[\s,(\u2063])((?:\d{1,3}\s+)?(?:[A-ZÁÉÍÓÚÑÜ$][\p{L}\d$'’&.!*-]*)(?:\s+(?:[A-ZÁÉÍÓÚÑÜ$][\p{L}\d$'’&.!*-]*|[&+](?=\s+[A-ZÁÉÍÓÚÑÜa-z])|(?:at|in|on|for|to|of|from|with|de|del|la|the|da|el|los|las)(?:\s+(?:at|in|on|for|to|of|from|with|de|del|la|the|da|el|los|las))*(?=\s+[A-ZÁÉÍÓÚÑÜ]))){0,5}(?:\s+\d{1,3}(?=\s*(?:$|[,.;:!?)\n&]|\s(?:and|y|or|o)\s)))?)/gu; const caps = [];
  /* a name doesn't run across the end of a sentence ("Trap? No. Afrobeats? Yes.", "I love Rosalía! The rest…"): the space after a
     real sentence end is marked so a name can't cross it; "Dr. Dre", "St. Vincent", "Fred again..", "Panic! at the Disco" still can */
  const capRest = rest.replace(/([\p{L}\d)'’"]+)([.!?…]+)(\s)(?=(\S+))/gu, (all, w, pu, sp, nx) => {
    const stays = (pu === "." && ((/^(?:Dr|Mr|Mrs|Ms|St|Jr|Sr|Ft|Feat|Vs|Mt)$/i.test(w) && /^[\p{Lu}\d]/u.test(nx)) || (/^(?:No|Vol)$/i.test(w) && /^\d/.test(nx)))) || pu === ".." || (pu === "!" && /^(?:at|of|in|on|de|del|en|the)$/.test(nx));
    return stays ? all : w + pu + "\u2063"; });
  while ((m = cap.exec(capRest))) { let n = m[1].replace(/[.!-]+$/, "").trim().replace(/(?:\s+(?:de|del|la|the|of|da))+$/, ""); while (n && !(POLC && /^\p{Lu}/u.test(n) && !/(^|[.!?\n¿¡:]\s*)$/.test(rest.slice(0, m.index + m[0].indexOf(n)))) && /^(no|not|sin|must|like|tipo|como|include|with|something|some|also|and|y|or|songs?|music|upbeat|sunny)$/i.test(n.split(/\s+/)[0])) n = n.split(/\s+/).slice(1).join(" "); const words = n.split(/\s+/); if (!n || ((words.every(lexiconWord) || lexiconWord(n)) && !digitName(n) && !titleName(n))) continue; if (words.length === 1 && n.length < 3 && !/\d/.test(n)) continue;
    const st = m.index + m[0].indexOf(n); const sentStart = /(^|[.!?\n]\s*)$/.test(rest.slice(0, st)); if (sentStart && words.length === 1 && lexiconWord(words[0])) continue;
    if (words.length === 1 && /^(?:sure|yes|yeah|yep|yup|nope|nah|ok|okay|fine|claro|dale|vale|si|sí|obvio|nel|simon)$/i.test(words[0])) continue; /* "Jazz? Sure" */
    if (isGenre(n) || !nameLike(n)) continue; const r = ctxRole(st); if (r === "soft") continue;
    const two = n.split(/\s+[&+]\s+/), parts = two.length === 2 && (two.every(y => y.split(/\s+/).length >= 2) || two.some(y => y.split(/\s+/).every(lexiconWord) || isGenre(y))) ? two : [n];
    for (const x0 of parts) { const x = x0.replace(/^(?:(?:top|best|lo mejor|lo nuevo|mejores?|grandes|greatest|exitos|hits)(?:\s+(?:de|del|of|the|mejor|mejores))*\s+)+/i, ""), xw = x.split(/\s+/); if (!x || (xw.every(lexiconWord) && !digitName(x) && !titleName(x)) || isGenre(x) || TITLE_TAIL.test(deacc(xw[xw.length - 1])) || TITLE_HEAD.test(deacc(xw[0]))) continue; caps.push({ name: x, role: r === "ex" ? "ex" : "ref" }); } }
  const sub = (a, b) => { a = deacc(a); b = deacc(b); return a === b || a.includes(b) || b.includes(a); };
  delete out.__pronounBan;
  out.maybeArtists = caps.filter((c, i) => caps.findIndex(d => deacc(d.name) === deacc(c.name)) === i && !LIST_CLOSER.test(c.name.trim())).filter(c => ![...out.referenceArtists, ...out.excludeArtists].some(x => sub(x, c.name)) && ![...out.include, ...out.references, ...out.excludeSongs].some(x => deacc(x.title) === deacc(c.name) || deacc(x.artist) === deacc(c.name)));
  /* what no rule used: kept, in the user's own words, and said back, instead of dropped without a word (audit R4). Names, titles and
     every matched phrase count as used; filler and cue words ("songs", "for", "like", "no") don't count either way */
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
  out.unread = [...new Set([...negFeel, ...unreadParts(low, rs, SPANS)].map(u => String(u).replace(/^[\s,;:.!?¿¡-]+|[\s,;:.!?¿¡-]+$/g, "")).filter(Boolean))].slice(0, 4);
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
const NEGW = new Set("no not sin without nothing never none nada nunca ninguna ninguno ni avoid avoiding except excluding exclude minus odio tampoco less menos sans aucun aucune pas sem nem nao".split(" "));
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
    const near = x => { if (!x.neg || x.negAt < 0 || x.cueEnd < 0) return false; return low.slice(x.cueEnd, x.i).split(/\s+/).filter(Boolean).length <= 2; }; /* "no joke songs", "nada de canciones navideñas"; not "no sad songs at the wedding" */
    return h.some(x => x.allowed || !near(x)) ? "yes" : h.length ? "no" : null; } finally { [SPANS, NEGHITS] = sv; } }
const isInstrumental = text => { const sv = [SPANS, NEGHITS]; SPANS = NEGHITS = null; try { return instrOf(deacc(text)) === true; } finally { [SPANS, NEGHITS] = sv; } };
const API = { read, summarize, alsoRead, mentions, isInstrumental, deacc, lexiconWord, findGenres, gk };
G.Reader = API;
if (typeof module !== "undefined") module.exports = API;
})(typeof window !== "undefined" ? window : globalThis);
