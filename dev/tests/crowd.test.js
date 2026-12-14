// Other people's playlists as a song source (Dec 2026): which words are searched. The playlist's name and its description when short
// (6 words or fewer, emoji and symbols off), placeholder names skipped, else the first style named; at most two queries.
const APP = __dirname + "/../../app";
globalThis.Core = require(APP + "/core.js"); globalThis.Catalog = require(APP + "/catalog.js"); globalThis.Themes = require(APP + "/themes.js");
globalThis.Reader = require(APP + "/reader.js"); const E = require(APP + "/engines.js");
let pass = 0, fail = 0; const eq = (n, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); ok ? pass++ : fail++; console.log(ok ? "ok  " : "FAIL", n, ok ? "" : `→ got ${JSON.stringify(a)}`); };
const P = (text, kw) => ({ R: { dir: { text }, form: { keywords: kw || [] } } }), Q = (name, text, kw) => E.crowdQueries({ name }, P(text, kw));
eq("the name and a short description, emoji off, once each", [Q("Gym 🔥", "gym"), Q("rainy day ☔", "Rainy Day")], [["Gym"], ["rainy day"]]);
eq("a different short description is a second query", Q("Préndete 🔥", "reggaeton viejo"), ["Préndete", "reggaeton viejo"]);
eq("placeholder names are skipped; a long description gives way to the first style named", Q("New playlist", "songs for a slow rainy afternoon at home with tea", ["lofi"]), ["lofi"]);
eq("nothing to search: no query", [Q("Playlist 2", "", []), Q("", "", [])], [[], []]);
eq("symbols off, letters kept in any language (R&B, Música)", [Q("R&B ✨", ""), Q("Música para el gym!!!", "")], [["R&B"], ["Música para el gym"]]);
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
