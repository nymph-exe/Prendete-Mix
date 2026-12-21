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
// Keep the original top 40 unless a long mix has reached its first potential repeat.
const tied = Array.from({length:100}, (_, i) => ({s:1, t:{id:"dz:" + i,a:"Artist " + Math.floor(i/2)}}));
const order = (n,r,rows=tied) => E.crowdOrder(rows.slice(), n,r).map(row => row.t.id);
const first = tied.slice(0,40).map(row=>row.t.id);
eq("short playlists retain release order", order(40,12),first);
eq("the first three rounds keep the existing order", [1,2,3].map(r=>order(230,r)),[first,first,first]);
eq("the fourth round rotates only exact ties, spreading artists", order(230,4).slice(0,4),["dz:20","dz:22","dz:24","dz:26"]);
eq("subsequent rounds vary while reloading is deterministic", [order(230,5)[0],order(230,4)[0]],["dz:40","dz:20"]);
const stronger = {s:1.000001,t:{id:"winner",a:"Artist 10"}};
eq("no weaker candidate can pass a stronger vote",order(230,7,[...tied,stronger])[0],"winner");
eq("the 40-place budget remains unique",new Set(order(230,9)).size,40);
eq("small ties retain every result",order(50,4,[tied[0],tied[1],stronger]),["winner","dz:0","dz:1"]);
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
