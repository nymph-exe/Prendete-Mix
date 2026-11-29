/* Lyric themes: what a song is about, from its lyrics (LRCLIB), in English, Spanish and Portuguese.
   Classic compares a candidate song's themes with the starting songs' themes, so a flirty song leads to flirty songs and a
   heartbreak ballad to heartbreak ballads, whatever the artists' other songs are like.
   Each theme is a list of words: "word" matches that word, "word*" any word starting with it, "two words" that phrase.
   A theme's strength is how often its words come up per 100 words of lyrics, squashed to 0–1. */
(function (G) {
  const T = {
    sex: ["sex", "sexy", "naked", "nude", "freak", "freaky", "horny", "booty", "ass", "thighs", "hips", "wet", "dick", "pussy", "lick*", "ride", "riding", "strip*", "lingerie", "panties", "moan*", "kinky", "nasty", "bedroom",
      "in my bed", "on top", "take it off", "your body", "my body", "touch me", "make love", "sit on", "fuck me", "put it on me", "all over me",
      "sexo", "desnud*", "cuerpo", "culo", "nalga*", "cama", "bellac*", "bellaqu*", "mojad*", "toto", "chocha", "gemi*", "lamer", "lambe*", "tetas", "piel", "caliente", "hacerlo", "encima", "sin ropa", "la ropa", "travesura*", "chingar", "perreo", "perrear", "perrea", "twerk*",
      "bunda", "safad*", "gostos*", "na cama", "tesão", "tesao"],
    party: ["party", "club", "dance", "dancing", "dancefloor", "dj", "shots", "drinks", "turnt", "lit", "all night", "weekend", "on the floor", "bottle*",
      "fiesta", "disco", "discoteca", "bailar", "baila", "bailando", "bailo", "perreo", "perrear", "perrea", "perreando", "rumba", "jangueo", "janguear", "botella*", "pista", "toda la noche", "pal piso", "hasta abajo", "hasta el piso",
      "festa", "balada", "dança", "danca", "dançar", "dancar", "rebol*", "baile"],
    flex: ["money", "cash", "rich", "bands", "racks", "diamond*", "ice", "chain*", "rolex", "gucci", "prada", "louis", "chanel", "designer", "lambo", "ferrari", "benz", "bentley", "bank", "receipts", "millions", "boss", "bought",
      "dinero", "plata", "chavo*", "billete*", "millon*", "lujo*", "cadena*", "prendas", "joya*", "anillo*", "jefa", "jefe", "la cuenta", "dinheiro", "grana", "ouro", "milhão", "milhao"],
    love: ["i love you", "my love", "in love", "my heart", "forever", "darling", "hold you", "kiss me", "together", "be mine",
      "te amo", "te quiero", "mi amor", "corazon", "corazón", "enamor*", "para siempre", "mi vida", "contigo", "besar", "besito*", "hermosa", "bonita", "linda", "ojitos",
      "meu amor", "coração", "coracao", "apaixon*", "beijo*"],
    sad: ["cry", "crying", "cried", "tears", "lonely", "alone", "goodbye", "miss you", "heartbreak", "heartbroken", "hurt", "hurts", "pain", "sorry", "without you", "let go", "used to", "never again", "broken", "fall apart", "regret",
      "llor*", "lagrima*", "lágrima*", "triste*", "adios", "adiós", "extrañ*", "extran*", "dolor", "duele", "olvid*", "sin ti", "te fuiste", "despedida", "herida", "soledad", "perdon", "perdón",
      "chorar", "choro", "saudade*", "sozinh*", "adeus", "sem você", "sem voce"],
    street: ["gun", "guns", "glock*", "opps", "opp", "shoot", "shooter", "shootin", "kill", "killer", "murder", "blood", "choppa", "draco", "stick", "pull up", "drive by", "homicide", "trenches", "beef", "catch a body",
      "pistola*", "cuerno*", "plomo", "bala", "balas", "balazo*", "matar", "sicario*", "cartel", "enemigo*", "la vuelta", "el jale", "fierro", "metralleta", "gatillo", "bandido*", "arma", "tiro"],
    drugs: ["weed", "high", "lean", "molly", "xan*", "pills", "perc", "percs", "percocet*", "codeine", "blunt", "joint", "kush", "liquor", "henny", "tequila", "drunk", "wasted", "faded", "smoke", "smokin",
      "marihuana", "mota", "porro", "pastilla*", "perico", "coca", "fumar", "fumando", "borrach*", "alcohol", "humo", "la nota", "hookah", "maconha", "beck", "bebida", "bêbad*", "bebad*", "chapad*"],
    faith: ["god", "lord", "jesus", "pray", "praying", "prayer", "heaven", "church", "blessed", "amen", "hallelujah",
      "dios", "jesús", "orar", "rezar", "iglesia", "bendic*", "gloria", "aleluya", "amén", "deus", "senhor", "abençoad*", "abencoad*"],
    raw: ["fuck*", "shit", "bitch*", "motherfuck*", "hoe", "hoes",
      "puta*", "mierda", "cabron*", "cabrón", "carajo", "coño", "cono", "verga", "pendej*", "joder", "chingad*", "culero", "porra", "caralho", "merda", "foda"]
  };
  /* how many hits per 100 words make a theme strong (love words are everywhere, so it takes more) */
  const SCALE = { love: 2.2, sad: 1.6, party: 1.2, flex: 1, sex: 1, street: 1, drugs: 1, faith: 1.6, raw: .7 };
  const KEYS = Object.keys(T);
  const fold = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
  /* compile: exact words, word stems, phrases (phrases are matched on the folded text with spaces around words) */
  const C = KEYS.map(k => { const words = new Set(), stems = new Set(), phrases = new Set(); /* sets: "corazón" and "corazon" are one word once folded */
    for (const w0 of T[k]) { const w = fold(w0); if (w.includes(" ")) phrases.add(" " + w + " "); else if (w.endsWith("*")) stems.add(w.slice(0, -1)); else words.add(w); }
    return { k, words, stems: [...stems], phrases: [...phrases] }; });
  const LANGS = new Set(["en", "es", "pt"]);
  /* → { sex, party, ... } each 0–1, or null when there are too few words to say or the lyrics are in another language
     (the word lists are English, Spanish and Portuguese: Turkish "gün" isn't a gun) */
  function of(text, lang) {
    if (lang && !LANGS.has(lang)) return null;
    const toks = fold(text).replace(/[^a-z0-9ñ$ ]+/g, " ").split(/\s+/).filter(Boolean); if (toks.length < 40) return null;
    const flat = " " + toks.join(" ") + " ", out = {};
    for (const { k, words, stems, phrases } of C) { let n = 0;
      for (const t of toks) if (words.has(t) || stems.some(s => t.startsWith(s))) n++;
      for (const p of phrases) { let i = flat.indexOf(p); while (i >= 0) { n++; i = flat.indexOf(p, i + p.length - 1); } }
      const per100 = 100 * n / toks.length; out[k] = Math.round(100 * (1 - Math.exp(-per100 / SCALE[k]))) / 100; }
    return out;
  }
  /* how alike two songs' themes are, 0–1 (cosine); null when either song has no themes on file */
  function sim(a, b) {
    if (!a || !b) return null; let ab = 0, aa = 0, bb = 0; for (const k of KEYS) { const x = a[k] || 0, y = b[k] || 0; ab += x * y; aa += x * x; bb += y * y; }
    if (aa < .02 || bb < .02) return null; return ab / Math.sqrt(aa * bb);
  }
  /* the themes that stand out in a profile, strongest first ("sex", "raw") */
  const top = (a, min = .45) => (a ? KEYS.filter(k => (a[k] || 0) >= min).sort((x, y) => a[y] - a[x]) : []);
  /* ---------- how a song treats its subject: graphic level and tone markers (no AI: word lists plus fixed rules) ----------
     Graphic level: 1 suggestive (bodies, beds, touching), 2 explicit (sex named outright), 3 graphic (anatomy, acts in detail);
     the highest tier with at least two hits. Tone markers: counts per 100 words of things that signal a tone; turning them into a
     tone needs the song's sound too, so the gates live in the engine (Classic), not here. */
  const GR = [
    ["body", "bodies", "bed", "touch*", "kiss*", "skin", "hips", "lips", "waist", "slow wind", "grind*", "come closer", "take it off", "all night long", "your body", "on me",
      "cuerpo", "cama", "piel", "caliente", "encima", "cintura", "labios", "roce", "pegadit*", "travesura*", "sin ropa", "a solas", "hasta abajo", "pegate", "pégate", "perreo", "perrear", "perrea", "perreando", "twerk*", "corpo", "pele", "quente", "rebola*"],
    ["sex", "sexy", "naked", "nude", "horny", "freaky", "freak", "nasty", "moan*", "kinky", "lingerie", "panties", "fuck me", "ride it", "make love", "on top", "sit on", "wet",
      "sexo", "desnud*", "bellac*", "bellaqu*", "mojad*", "gemi*", "hacerlo", "chingar", "culo", "nalga*", "tetas", "tesão", "tesao", "safad*", "gostos*", "transar", "bunda"],
    /* everyday words that are also slang ("head", "nut", Spanish "gozar" = to enjoy, "venir" = to come) are left out: salsa isn't graphic */
    ["dick", "dicks", "pussy", "cock", "cum", "deepthroat", "squirt*", "clit*", "suck it", "suck my", "lick it", "lick my", "give me head", "gave me head",
      "verga", "chocha", "toto", "bicho", "mamar", "mamad*", "mamame", "mámame", "chupar", "chupame", "chúpame", "lamer", "lambe*", "pinga", "pau", "buceta", "chupa a pica"]
  ];
  const TM = {
    laugh: ["haha*", "hehe*", "jaja*", "jeje*", "jiji*", "kkk*", "rsrs*", "lol", "lmao", "lmfao"],
    tease: ["silly", "funny", "joke*", "kidding", "crazy", "lol", "oops", "uh oh", "boo", "baby girl", "papi", "mami", "travies*", "chistos*", "loca", "loco", "broma*", "juguet*", "atrevid*", "picante", "zorra", "maldad*", "malvad*"],
    insult: ["bitch*", "hoe", "hoes", "fake", "snake*", "hater*", "opps", "pussy ass", "clown*", "broke", "lame", "weak", "trash", "puta*", "cabron*", "cabrón", "pendej*", "envidios*", "falso*", "falsa*", "rata*", "culero", "mamon*", "mamón", "lambon*", "otário", "otario"],
    threat: ["kill you", "shoot you", "i'll kill", "you dead", "smoke you", "slide on", "te mato", "te voy a matar", "te quiebro", "te pego", "plomo", "bala", "balas", "vou te matar"],
    boast: ["i'm the best", "i'm the one", "i'm that", "number one", "the goat", "on top", "can't stop me", "i run", "my money", "my bitch", "i got it", "yo soy", "soy el", "soy la", "el mejor", "la mejor", "nadie como yo", "tengo", "me la sé", "eu sou", "o melhor"],
    tender: ["gentle", "softly", "hold me", "hold you", "close to me", "need you", "my baby", "sweet", "always", "forever", "beautiful", "dulce", "suave", "suavecito", "abrázame", "abrazame", "abrazo*", "contigo", "siempre", "hermosa", "preciosa", "tranqui*", "carinho", "cariño", "carino", "devagar"],
    vulnerable: ["afraid", "scared", "insecure", "anxious", "i'm sorry", "my fault", "can't sleep", "breaking down", "i need help", "miedo", "inseguro", "insegura", "ansiedad", "mi culpa", "no puedo dormir", "perdóname", "perdoname", "medo", "culpa"]
  };
  const comp = list => { const words = new Set(), stems = new Set(), phrases = new Set();
    for (const w0 of list) { const w = fold(w0); if (w.includes(" ")) phrases.add(" " + w + " "); else if (w.endsWith("*")) stems.add(w.slice(0, -1)); else words.add(w); }
    return { words, stems: [...stems], phrases: [...phrases] }; };
  const GRC = GR.map(comp), TMC = Object.fromEntries(Object.entries(TM).map(([k, l]) => [k, comp(l)]));
  const count = ({ words, stems, phrases }, toks, flat) => { let n = 0;
    for (const t of toks) if (words.has(t) || stems.some(s => t.startsWith(s))) n++;
    for (const p of phrases) { let i = flat.indexOf(p); while (i >= 0) { n++; i = flat.indexOf(p, i + p.length - 1); } } return n; };
  /* → { graphic: 0–3, marks: { laugh, tease, insult, threat, boast, tender, vulnerable } (hits per 100 words), you, me } or null */
  function treatment(text, lang) {
    if (lang && !LANGS.has(lang)) return null;
    const toks = fold(text).replace(/[^a-z0-9ñ$' ]+/g, " ").split(/\s+/).filter(Boolean); if (toks.length < 40) return null;
    const flat = " " + toks.join(" ") + " ", per = n => Math.round(1000 * n / toks.length) / 10;
    let graphic = 0; GRC.forEach((c, i) => { if (count(c, toks, flat) >= 2) graphic = i + 1; });
    const marks = Object.fromEntries(Object.entries(TMC).map(([k, c]) => [k, per(count(c, toks, flat))]));
    const you = per(toks.filter(t => /^(you|your|you're|ya|tu|tú|te|ti|contigo|tuyo|tuya|você|voce|teu|tua)$/.test(t)).length);
    const me = per(toks.filter(t => /^(i|i'm|me|my|mine|yo|me|mi|mío|mio|mía|mia|conmigo|eu|meu|minha)$/.test(t)).length);
    return { graphic, marks, you, me };
  }
  const API = { of, sim, top, treatment, KEYS, LIST: T, LANGS };
  if (typeof module !== "undefined") module.exports = API; else G.Themes = API;
})(typeof window !== "undefined" ? window : globalThis);
