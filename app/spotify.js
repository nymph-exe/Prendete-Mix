/* Spotify, with the user's own developer app (Client ID only, kept in this browser) and their sign-in (Authorization Code with PKCE:
   no secret anywhere). Spotify closed recommendations, related artists, audio features and artists' top songs to new apps, so this is
   for what's left: matching songs exactly (ISRC first), explicit flags and ISRCs Deezer lacks, artists' genres, the user's own
   top/saved/recent songs, and saving MIXER playlists to their Spotify. Development-mode apps need Spotify Premium and allow 5 users. */
(function (G) {
  const AUTH = "https://accounts.spotify.com", API = "https://api.spotify.com/v1";
  const SCOPES = "user-top-read user-library-read user-read-recently-played playlist-read-private playlist-modify-private playlist-modify-public";
  let cfg = { id: null, tok: null, save: () => {}, timeout: 15000 };
  const ss = () => { try { return G.sessionStorage; } catch { return null; } }, ls = () => { try { return G.localStorage; } catch { return null; } };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  /* no request to Spotify waits forever: after 15 s it gives up with an error the screen can show */
  async function timed(url, opt = {}) {
    const ac = typeof AbortController !== "undefined" ? new AbortController() : null; const t = ac && setTimeout(() => ac.abort(), cfg.timeout);
    try { return await fetch(url, Object.assign({}, opt, ac ? { signal: ac.signal } : {})); }
    catch (e) { const x = new Error(ac && ac.signal.aborted ? "Spotify didn't answer. Try again in a moment." : "Couldn't reach Spotify. Check your connection."); x.code = ac && ac.signal.aborted ? "TIMEOUT" : "NET"; throw x; }
    finally { if (t) clearTimeout(t); }
  }
  /* the sign-in's one-time code verifier: kept in this tab, and in this browser too, in case Spotify sends the user back in a new tab */
  const PK = "mixer-sp-pkce";
  const pkSet = v => { for (const st of [ss(), ls()]) try { st && st.setItem(PK, v); } catch {} };
  const pkTake = () => { let v = null; for (const st of [ss(), ls()]) try { if (!v && st) v = st.getItem(PK); st && st.removeItem(PK); } catch {} return v; };
  const rnd = n => { const a = new Uint8Array(n); G.crypto.getRandomValues(a); return [...a].map(x => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~"[x % 66]).join(""); };
  const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  /* the address Spotify sends the user back to: this page, without "index.html" (it must be listed exactly in the developer dashboard) */
  const redirectUri = () => G.location.origin + G.location.pathname.replace(/index\.html$/, "");
  const configure = o => { cfg = Object.assign(cfg, o); };
  const ready = () => !!(cfg.id && cfg.tok && cfg.tok.rt);
  async function connect(back) {
    if (!cfg.id) throw new Error("Add your Spotify Client ID first.");
    const verifier = rnd(64), state = rnd(16), challenge = b64url(await G.crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
    pkSet(JSON.stringify({ verifier, state, back: back || G.location.hash || "#/settings" }));
    const q = new URLSearchParams({ response_type: "code", client_id: cfg.id, scope: SCOPES, redirect_uri: redirectUri(), code_challenge_method: "S256", code_challenge: challenge, state });
    G.location.assign(AUTH + "/authorize?" + q);
  }
  async function tokenCall(body) {
    const r = await timed(AUTH + "/api/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body) });
    const d = await r.json().catch(() => ({})); if (!r.ok) { const e = new Error(d.error_description || d.error || "Spotify didn't accept the sign-in."); e.code = d.error; throw e; }
    const tok = { at: d.access_token, rt: d.refresh_token || (cfg.tok && cfg.tok.rt), exp: Date.now() + (d.expires_in || 3600) * 1000 - 60e3 };
    cfg.tok = tok; cfg.save(tok); return tok;
  }
  /* back from Spotify's sign-in page: ?code=…&state=… before the # */
  async function finish() {
    const u = new URL(G.location.href), code = u.searchParams.get("code"), state = u.searchParams.get("state"), err = u.searchParams.get("error");
    if (!code && !err) return null;
    let saved = null; try { saved = JSON.parse(pkTake() || "null"); } catch {}
    G.history.replaceState(null, "", redirectUri() + ((saved && saved.back) || "#/settings"));
    if (err) return { error: err === "access_denied" ? "Spotify sign-in was cancelled." : err };
    if (!saved || saved.state !== state) return { error: "That sign-in didn't come from this page. Try again." };
    try { await tokenCall({ grant_type: "authorization_code", code, redirect_uri: redirectUri(), client_id: cfg.id, code_verifier: saved.verifier }); return { ok: true }; }
    catch (e) { return { error: e.message }; }
  }
  function disconnect() { cfg.tok = null; cfg.save(null); }
  let refreshing = null;
  async function token(force) {
    if (!cfg.tok) return null; if (!force && Date.now() < cfg.tok.exp && cfg.tok.at) return cfg.tok.at;
    const rt = cfg.tok.rt;
    if (!refreshing) refreshing = tokenCall({ grant_type: "refresh_token", refresh_token: rt, client_id: cfg.id }).finally(() => { refreshing = null; });
    try { return (await refreshing).at; } catch (e) {
      if (e.code !== "invalid_grant") throw e;
      /* another tab may have renewed the sign-in first (Spotify replaces the refresh token each time): use the newest saved one */
      const latest = cfg.fresh ? await cfg.fresh().catch(() => null) : null; if (latest && latest.rt && latest.rt !== rt) { cfg.tok = latest; return token(); }
      disconnect(); throw e; }
  }
  /* a few requests a second; a 429 waits as long as Spotify asks (up to 10 s) once; an expired token is renewed once */
  let next = 0; const gap = 120;
  async function api(path, opt = {}, tries = 0) {
    const at = await token(); if (!at) { const e = new Error("Not connected to Spotify."); e.code = "NOAUTH"; throw e; }
    const now = Date.now(), when = Math.max(now, next); next = when + gap; if (when > now) await sleep(when - now);
    const r = await timed(API + path, { method: opt.method || "GET", headers: Object.assign({ Authorization: "Bearer " + at }, opt.body ? { "Content-Type": "application/json" } : {}), body: opt.body ? JSON.stringify(opt.body) : undefined });
    if (r.status === 401 && !tries) { await token(true); return api(path, opt, 1); }
    if (r.status === 429 && tries < 2) { await sleep(Math.min(10, +r.headers.get("Retry-After") || 2) * 1000); return api(path, opt, tries + 1); }
    if (r.status === 204) return null;
    const d = await r.json().catch(() => null); if (!r.ok) { const e = new Error((d && d.error && d.error.message) || "Spotify answered " + r.status); e.status = r.status; throw e; }
    return d;
  }
  const yearOf = s => +String(s || "").slice(0, 4) || null;
  /* a Spotify track in MIXER's own shape (no preview: Spotify stopped giving them to new apps; Deezer or Apple Music provide those) */
  const parse = x => ({ sp: x.id, t: x.name, a: (x.artists || []).map(a => a.name).join("; "), spA: (x.artists || []).map(a => a.id), isrc: (x.external_ids && x.external_ids.isrc) || null,
    exp: x.explicit ? "explicit" : "", spx: x.explicit == null ? null : x.explicit ? 1 : 0, dur: Math.round((x.duration_ms || 0) / 1000), al: (x.album && x.album.name) || "", y: yearOf(x.album && x.album.release_date),
    cov: (x.album && x.album.images && x.album.images[0] && x.album.images[0].url) || null, link: (x.external_urls && x.external_urls.spotify) || "https://open.spotify.com/track/" + x.id });
  const me = () => api("/me");
  async function searchTracks(q, limit = 10) { const d = await api(`/search?type=track&limit=${Math.min(10, limit)}&q=${encodeURIComponent(q)}`); return ((d && d.tracks && d.tracks.items) || []).filter(Boolean).map(parse); }
  /* matches are remembered per song: [Spotify id, ISRC, explicit] or 0 for "looked, not on Spotify" */
  const MEMO = "mixer-spotify-1"; let memo = null;
  const mget = k => { if (!memo) { memo = new Map(); try { for (const [a, b] of JSON.parse((ls() && ls().getItem(MEMO)) || "[]")) memo.set(a, b); } catch {} } return memo.get(k); };
  let mt = null; const mset = (k, v) => { mget(k); memo.delete(k); memo.set(k, v); if (!mt) mt = setTimeout(() => { mt = null; try { ls() && ls().setItem(MEMO, JSON.stringify([...memo].slice(-5000))); } catch {} }, 2000); };
  const norm = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/\s*[\(\[].*?[\)\]]\s*/g, " ").replace(/[^a-z0-9$ ]+/g, " ").replace(/\s+/g, " ").trim();
  const first = a => String(a || "").split(/;\s*|,\s*| & | feat\.? | ft\.? | x /i)[0];
  const same = (t, x) => { const a = norm(t.t), b = norm(x.t); if (!a || !b || !(a === b || a.startsWith(b) || b.startsWith(a))) return false;
    const fa = norm(first(t.a)), xs = String(x.a).split(/;\s*/).map(norm); return xs.some(y => y === fa || y.startsWith(fa) || fa.startsWith(y)); };
  /* Spotify's "explicit" is a yes or no: yes fills MIXER's Explicit label; no is kept apart (spx 0), since it doesn't mean a clean edit */
  const apply = (t, m) => { t.spid = m[0]; t.spl = "https://open.spotify.com/track/" + m[0]; if (!t.isrc && m[1]) t.isrc = m[1]; if (m[2] != null) { t.spx = m[2]; if (!t.exp && m[2] === 1) t.exp = "explicit"; } return t; };
  /* one song → its Spotify match (by ISRC when known, else title and artist, with the length within a few seconds), or null */
  async function match(t) {
    if (!t || !t.t) return null; if (t.spid) return t; const k = t.id || norm(t.t) + "|" + norm(first(t.a)); const c = mget(k); if (c === 0) return null; if (c) return apply(t, c);
    let hit = null; const rb = t.f && t.f.sp && /track\/([A-Za-z0-9]{22})/.exec(t.f.sp); /* ReccoBeats already named the Spotify song */
    if (rb) hit = await api(`/tracks/${rb[1]}`).then(x => x && x.id ? parse(x) : null).catch(e => { if (e.code === "NOAUTH") throw e; return null; });
    if (!hit && t.isrc) hit = (await searchTracks(`isrc:${t.isrc}`, 1).catch(() => []))[0] || null;
    if (!hit) { const r = await searchTracks(`track:${String(t.t).replace(/"/g, "")} artist:${first(t.a).replace(/"/g, "")}`, 5).catch(e => { if (e.code === "NOAUTH") throw e; return []; });
      hit = r.find(x => same(t, x) && (!t.dur || !x.dur || Math.abs(t.dur - x.dur) <= 6)) || r.find(x => same(t, x)) || null; }
    if (!hit) { mset(k, 0); return null; } const m = [hit.sp, hit.isrc, hit.spx]; mset(k, m); return apply(t, m);
  }
  async function matchAll(tracks, { onProgress, max = Infinity } = {}) { const todo = tracks.filter(t => t && !t.spid).slice(0, max); let i = 0, done = 0;
    const worker = async () => { while (i < todo.length) { const t = todo[i++]; try { await match(t); } catch (e) { if (e.code === "NOAUTH") return; } done++; onProgress && onProgress(done, todo.length); } };
    await Promise.all([worker(), worker(), worker()]); return tracks; }
  /* an artist's genres on Spotify ("trap latino", "corrido tumbado"), by exact name, or null */
  async function artistGenres(name) { const d = await api(`/search?type=artist&limit=5&q=${encodeURIComponent(name)}`); const n = norm(name);
    const a = ((d && d.artists && d.artists.items) || []).find(x => x && norm(x.name) === n); return a && (a.genres || []).length ? a.genres : null; }
  /* the user's own songs */
  const top = (range = "medium_term") => api(`/me/top/tracks?limit=50&time_range=${range}`).then(d => ((d && d.items) || []).map(parse));
  const saved = () => api("/me/tracks?limit=50").then(d => ((d && d.items) || []).map(x => x.track).filter(Boolean).map(parse));
  const recent = () => api("/me/player/recently-played?limit=50").then(d => { const seen = new Set(); return ((d && d.items) || []).map(x => x.track).filter(x => x && !seen.has(x.id) && seen.add(x.id)).map(parse); });
  /* save a playlist to the user's Spotify: a new private playlist, or the one saved before with its songs replaced */
  async function savePlaylist({ name, description, tracks, id }, onProgress) {
    await matchAll(tracks, { onProgress: (d, n) => onProgress && onProgress(`Finding the songs on Spotify… ${d}/${n}`) });
    const uris = tracks.filter(t => t.spid).map(t => "spotify:track:" + t.spid), missing = tracks.filter(t => !t.spid);
    let pid = id, url = null;
    if (pid) { try { await api(`/playlists/${pid}/items`, { method: "PUT", body: { uris: uris.slice(0, 100) } }); } catch (e) { if (e.status === 404 || e.status === 403) pid = null; else throw e; } }
    if (!pid) { const p = await api("/me/playlists", { method: "POST", body: { name: String(name).slice(0, 100), description: String(description || "").slice(0, 300), public: false } }); pid = p.id; url = p.external_urls && p.external_urls.spotify;
      if (uris.length) await api(`/playlists/${pid}/items`, { method: "POST", body: { uris: uris.slice(0, 100) } }); }
    for (let i = 100; i < uris.length; i += 100) { onProgress && onProgress(`Adding songs… ${Math.min(uris.length, i + 100)}/${uris.length}`); await api(`/playlists/${pid}/items`, { method: "POST", body: { uris: uris.slice(i, i + 100) } }); }
    return { id: pid, url: url || "https://open.spotify.com/playlist/" + pid, added: uris.length, missing };
  }
  const SpotifyAPI = { configure, ready, connect, finish, disconnect, redirectUri, me, searchTracks, match, matchAll, artistGenres, top, saved, recent, savePlaylist, parse, SCOPES };
  if (typeof module !== "undefined") module.exports = SpotifyAPI; else G.Spotify = SpotifyAPI;
})(typeof window !== "undefined" ? window : globalThis);
