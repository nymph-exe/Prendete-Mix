// Development set for the reader (used while building it). Expected readings: [facet, value, operator]; art: [name, "+"|"-"|"~"]
// ("~": must not be banned). Values in arrays are accepted alternatives. Moods, energy and tempo can't be ruled out in MIXER's form,
// so for those "-" only means "not set the other way". Artists not listed under art count as false artists.
module.exports = [
  // ruled out before the style
  { q: "Latin trap, no reggaeton", e: [["style", "latin trap", "+"], ["style", "reggaeton", "-"]] },
  { q: "trap latino sin reguetón", e: [["style", "latin trap", "+"], ["style", "reggaeton", "-"]] },
  { q: "I hate EDM, give me rock", e: [["style", ["edm", "electronic dance music"], "-"], ["style", "rock", "+"]] },
  { q: "odio el reggaetón, pon salsa", e: [["style", "reggaeton", "-"], ["style", "salsa", "+"]] },
  { q: "skip the country stuff, folk is ok", e: [["style", "country", "-"], ["style", "folk", "+"]] },
  { q: "never jazz", e: [["style", "jazz", "-"]] },
  { q: "zero dembow", e: [["style", "dembow", "-"]] },
  { q: "evita el trap", e: [["style", "trap", "-"]] },
  { q: "dancehall y afrobeats, nada de reguetón", e: [["style", "dancehall", "+"], ["style", ["afrobeats", "afrobeat"], "+"], ["style", "reggaeton", "-"]] },
  // ruled out after the style
  { q: "Reguetón no, trap latino sí", e: [["style", "reggaeton", "-"], ["style", "latin trap", "+"]] },
  { q: "salsa no, bachata sí", e: [["style", "salsa", "-"], ["style", "bachata", "+"]] },
  { q: "jazz, no thanks; give me soul", e: [["style", "jazz", "-"], ["style", "soul", "+"]] },
  // exceptions
  { q: "anything but country", e: [["style", "country", "-"]] },
  { q: "todo menos reguetón", e: [["style", "reggaeton", "-"]] },
  { q: "everything except metal and punk", e: [["style", "metal", "-"], ["style", "punk", "-"]] },
  // only this
  { q: "nothing but jazz", e: [["style", "jazz", "+"]] },
  { q: "nada más que salsa", e: [["style", "salsa", "+"]] },
  { q: "solo trap latino", e: [["style", "latin trap", "+"]] },
  { q: "no quiero nada que no sea cumbia", e: [["style", "cumbia", "+"]] },
  // both
  { q: "not only jazz but also soul", e: [["style", "jazz", "+"], ["style", "soul", "+"]] },
  { q: "no solo trap, también reguetón", e: [["style", "trap", "+"], ["style", "reggaeton", "+"]] },
  // this, not that
  { q: "not reggaeton but latin trap", e: [["style", "reggaeton", "-"], ["style", "latin trap", "+"]] },
  { q: "no reguetón sino trap latino", e: [["style", "reggaeton", "-"], ["style", "latin trap", "+"]] },
  { q: "No es salsa, es bachata", e: [["style", "salsa", "-"], ["style", "bachata", "+"]] },
  { q: "it's not rock, it's blues", e: [["style", "rock", "-"], ["style", "blues", "+"]] },
  // lists after a "no"
  { q: "no reggaeton, trap or dembow", e: [["style", "reggaeton", "-"], ["style", "trap", "-"], ["style", "dembow", "-"]] },
  { q: "sin salsa, bachata ni merengue", e: [["style", "salsa", "-"], ["style", "bachata", "-"], ["style", "merengue", "-"]] },
  { q: "no jazz or blues", e: [["style", "jazz", "-"], ["style", "blues", "-"]] },
  { q: "sin reguetón ni trap", e: [["style", "reggaeton", "-"], ["style", "trap", "-"]] },
  // allowed after all
  { q: "techno, but no house", e: [["style", "techno", "+"], ["style", "house", "-"]] },
  { q: "no reggaeton, but dembow is fine", e: [["style", "reggaeton", "-"], ["style", "dembow", "+"]] },
  { q: "reggaeton is fine, no trap", e: [["style", "reggaeton", "+"], ["style", "trap", "-"]] },
  // questions
  { q: "me gusta el trap, no?", e: [["style", "trap", "+"]] },
  { q: "¿puede ser sin reguetón?", e: [["style", "reggaeton", "-"]] },
  // themes and descriptions aren't artists
  { q: "upbeat songs not about breakups", e: [["energy", "high", "+"]] },
  { q: "música alegre sin canciones de desamor", e: [["mood", "Feel-good", "+"]] },
  { q: "a party song, not a wedding song", e: [["mood", "Party", "+"]] },
  { q: "new music in Spanish, no songs I already know", e: [["lang", "es", "+"]] },
  { q: "no songs about drugs, hip hop", e: [["style", "hip hop", "+"]] },
  // artists
  { q: "no Bad Bunny", art: [["Bad Bunny", "-"]] },
  { q: "sin Daddy Yankee ni Ozuna", art: [["Daddy Yankee", "-"], ["Ozuna", "-"]] },
  { q: "anything but Drake", art: [["Drake", "-"]] },
  { q: "reggaeton, Daddy Yankee no", e: [["style", "reggaeton", "+"]], art: [["Daddy Yankee", "-"]] },
  { q: "like Son Lux and Bon Iver", art: [["Son Lux", "+"], ["Bon Iver", "+"]] },
  { q: "no es Bad Bunny, es Feid", art: [["Bad Bunny", "-"], ["Feid", "+"]] },
  { q: "no Bad Bunny, pero tampoco Ozuna", art: [["Bad Bunny", "-"], ["Ozuna", "-"]] },
  { q: "not Drake but Kendrick Lamar", art: [["Drake", "-"], ["Kendrick Lamar", "+"]] },
  { q: "sin Karol G, pero sí Shakira", art: [["Karol G", "-"], ["Shakira", "+"]] },
  { q: "No The Weeknd", art: [["The Weeknd", "-"]] },
  { q: "nothing by Taylor Swift", art: [["Taylor Swift", "-"]] },
  { q: "excepto Karol G", art: [["Karol G", "-"]] },
  { q: "no reggaeton except Bad Bunny", e: [["style", "reggaeton", "-"]], art: [["Bad Bunny", "~"]] },
  // numbers next to a "no"
  { q: "trap at 140 bpm, no reggaeton", e: [["style", "trap", "+"], ["bpm", [134, 146]], ["style", "reggaeton", "-"]] },
  { q: "sin reguetón, del 2015 al 2020", e: [["style", "reggaeton", "-"], ["era", [2015, 2020]]] },
  // languages
  { q: "any language except English", e: [["lang", "en", "-"]] },
  { q: "in Spanish, no English", e: [["lang", "es", "+"], ["lang", "en", "-"]] },
  { q: "sin inglés", e: [["lang", "en", "-"]] },
  { q: "anything but Spanish", e: [["lang", "es", "-"]] },
  { q: "solo en español", e: [["lang", "es", "+"]] },
  // years
  { q: "nothing before 2010", e: [["era", [2010, "CUR"]]] },
  { q: "nada después de 2015", e: [["era", [1900, 2015]]] },
  // clean, instrumental
  { q: "no explicit lyrics", e: [["explicit", "clean"]] },
  { q: "sin groserías", e: [["explicit", "clean"]] },
  { q: "no vocals, lofi", e: [["instr", true], ["style", "lofi", "+"]] },
  { q: "no instrumentals, just rap", e: [["instr", false], ["style", "rap", "+"]] },
  // feel, energy, tempo
  { q: "nothing sad, upbeat pop", e: [["mood", "Sad", "-"], ["energy", "high", "+"], ["style", "pop", "+"]] },
  { q: "sin baladas, pura salsa", e: [["mood", "Romantic", "-"], ["energy", "low", "-"], ["style", ["ballad", "balada"], "-"], ["style", "salsa", "+"]] },
  { q: "not slow, hip hop", e: [["tempo", "slow", "-"], ["style", "hip hop", "+"]] },
  { q: "K-pop but not ballads", e: [["style", "k-pop", "+"], ["mood", "Romantic", "-"], ["energy", "low", "-"], ["style", ["ballad", "balada"], "-"]] },
  // familiarity
  { q: "No overplayed hits", e: [["hits", "avoid"]] },
  // a genre whose name starts with "no"
  { q: "no wave and post-punk", e: [["style", "no wave", "+"], ["style", "post-punk", "+"]] }
];
