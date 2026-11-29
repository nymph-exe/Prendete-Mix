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
  const API = { of, sim, top, KEYS, LIST: T, LANGS };
  if (typeof module !== "undefined") module.exports = API; else G.Themes = API;
})(typeof window !== "undefined" ? window : globalThis);
