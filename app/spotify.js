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
  async function searchTracks(q, limit = 10) { const d = await api(`/search?type=track&limit=${Math.min(10, limit)}&q=${encodeURIComponent(q)}`);
    if (!d || !d.tracks || !Array.isArray(d.tracks.items)) throw new Error("Incomplete search response from Spotify.");
    return d.tracks.items.filter(Boolean).map(parse); }
  /* Old cached IDs had no track metadata to verify. Retain the matching fields with each new ID. */
  const MEMO = "mixer-spotify-3"; let memo = null;
  const mget = k => { if (!memo) { memo = new Map(); try { for (const [a, b] of JSON.parse((ls() && ls().getItem(MEMO)) || "[]")) memo.set(a, b); } catch {} } return memo.get(k); };
  let mt = null; const mset = (k, v) => { mget(k); memo.delete(k); memo.set(k, v); if (!mt) mt = setTimeout(() => { mt = null; try { ls() && ls().setItem(MEMO, JSON.stringify([...memo].slice(-5000))); } catch {} }, 2000); };
  const C = G.Core || (typeof require !== "undefined" ? (() => { try { return require("./core.js"); } catch { return null; } })() : null);
  /* names in any script, Latin accents folded (as Core.norm) */
  const norm = s => (C ? C.norm(s) : String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim());
  const first = a => String(a || "").split(/;\s*|,\s*| & | feat\.? | ft\.? | x /i)[0];
  const base = t => (C ? C.baseTitle(t) || norm(t) : norm(String(t || "").replace(/\s*[\(\[].*?[\)\]]\s*/g, " ")));
  const ver = t => (C ? C.versionTags(t).join() : "");
  const code = x => String(x || "").toUpperCase().replace(/[\s-]/g, "");
  // Check every source, even an ISRC lookup or a saved link. A guest in common isn't enough.
  const same = (t, x) => {
    if (!t || !x || !base(t.t) || base(t.t) !== base(x.t) || ver(t.t) !== ver(x.t)) return false;
    const lead = norm(first(t.a));
    if (!lead || lead !== norm(first(x.a))) return false;
    if (t.isrc && x.isrc && code(t.isrc) !== code(x.isrc)) return false;
    if (C && C.recordingClash({ ...t, isrc: null }, x)) return false;
    if ((t.exp === "clean" && x.spx === 1) || (t.exp === "explicit" && x.spx === 0)) return false;
    return !(t.dur && x.dur && Math.abs(t.dur - x.dur) > 6);
  };
  const verified = t => !!(t && t.spv === 3 && t.spid && t.spProof && t.spid === t.spProof.sp && same(t, t.spProof));
  function attach(t, x) {
    if (!x || !x.sp || !same(t, x)) return null;
    const { sp, t: title, a, dur, isrc, spx } = x;
    t.spProof = { sp, t: title, a, dur, isrc, spx };
    t.spid = sp; t.spv = 3; t.spl = "https://open.spotify.com/track/" + sp;
    if (!t.isrc && isrc) t.isrc = isrc;
    if (spx != null) { t.spx = spx; if (!t.exp && spx === 1) t.exp = "explicit"; }
    return t;
  }
  async function match(t, strict = false) {
    if (!t || !t.t) return null;
    if (verified(t)) return t;
    delete t.spid; delete t.spl; delete t.spv; delete t.spProof;
    const k = t.id || norm(t.t) + "|" + norm(first(t.a)), c = mget(k);
    const key = JSON.stringify([t.t, t.a, t.isrc, t.exp, t.dur]);
    if (c && c.missing === key && c.until > Date.now() && !strict) return null;
    if (attach(t, c)) return t;
    let hit = null, failed = false;
    const miss = e => { if (e.code === "NOAUTH" || e.code === "invalid_grant") throw e; failed = e; return null; };
    const rb = t.f && t.f.sp && /track\/([A-Za-z0-9]{22})/.exec(t.f.sp);
    if (rb) {
      const x = await api(`/tracks/${rb[1]}`).then(x => x && x.id ? parse(x) : null).catch(miss);
      if (same(t, x)) hit = x;
    }
    if (!hit && t.isrc) {
      const results = await searchTracks(`isrc:${code(t.isrc)}`, 5).catch(miss);
      hit = (results || []).find(x => x.sp && code(x.isrc) === code(t.isrc) && same(t, x));
    }
    if (!hit) {
      const results = await searchTracks(`track:${String(t.t).replace(/"/g, "")} artist:${first(t.a).replace(/"/g, "")}`, 10).catch(miss);
      const diff = x => t.dur && x.dur ? Math.abs(t.dur - x.dur) : 7;
      hit = (results || []).filter(x => x.sp && same(t, x)).sort((x, y) => diff(x) - diff(y))[0];
    }
    if (attach(t, hit)) { mset(k, t.spProof); return t; }
    if (!failed) mset(k, { missing: key, until: Date.now() + 3600000 });
    else if (strict === true) throw failed;
    return null;
  }
  async function matchAll(tracks, { onProgress, max = Infinity, strict = false } = {}) { const todo = tracks.filter(t => t && !verified(t)).slice(0, max); let i = 0, done = 0;
    const worker = async () => { while (i < todo.length) { const t = todo[i++]; try { await match(t, strict); } catch (e) {
        if (strict) { i = todo.length; throw e; }
        if (e.code === "NOAUTH") return;
      } done++; onProgress && onProgress(done, todo.length); } };
    await Promise.all([worker(), worker(), worker()]); return tracks; }
  /* an artist's genres on Spotify ("trap latino", "corrido tumbado"), by exact name, or null */
  async function artistGenres(name) { const d = await api(`/search?type=artist&limit=5&q=${encodeURIComponent(name)}`); const n = norm(name);
    const a = ((d && d.artists && d.artists.items) || []).find(x => x && norm(x.name) === n); return a && (a.genres || []).length ? a.genres : null; }
  /* the user's own songs */
  const top = (range = "medium_term") => api(`/me/top/tracks?limit=50&time_range=${range}`).then(d => ((d && d.items) || []).map(parse));
  const saved = () => api("/me/tracks?limit=50").then(d => ((d && d.items) || []).map(x => x.track).filter(Boolean).map(parse));
  const recent = () => api("/me/player/recently-played?limit=50").then(d => { const seen = new Set(); return ((d && d.items) || []).map(x => x.track).filter(x => x && !seen.has(x.id) && seen.add(x.id)).map(parse); });
  /* save a playlist to the user's Spotify: a new private playlist, or the one saved before with its songs replaced */
  async function savePlaylist({ name, description, tracks, id, confirmPartial, current }, onProgress) {
    try { await matchAll(tracks, { strict: true, onProgress: (d, n) => onProgress && onProgress(`Finding the songs on Spotify… ${d}/${n}`) }); }
    catch (err) {
      if (err.code === "NOAUTH" || err.code === "invalid_grant") throw err;
      throw new Error("Some Spotify lookups failed. Nothing was written. Try again when Spotify is available.");
    }
    const ok = tracks.filter(verified), uris = ok.map(t => "spotify:track:" + t.spid), missing = tracks.filter(t => !ok.includes(t));
    if (!uris.length) throw new Error("No songs matched on Spotify. Nothing was written.");
    if (missing.length && (id || confirmPartial)) {
      if (!confirmPartial || !await confirmPartial(missing, ok.length))
        throw Object.assign(new Error("Save cancelled. Nothing was written."), { code: "CANCELLED" });
    }
    if (current && !await current()) throw new Error("The playlist changed. Review the songs and try again.");
    let pid = id, url = null, done = 0;
    /* if Spotify stops answering halfway, the error says which playlist and how many songs it has, so it's saved once and finished by updating it */
    try {
      if (pid) { try { await api(`/playlists/${pid}/items`, { method: "PUT", body: { uris: uris.slice(0, 100) } }); done = Math.min(100, uris.length); } catch (e) { if (e.status === 404 || e.status === 403) pid = null; else throw e; } }
      if (!pid) { const p = await api("/me/playlists", { method: "POST", body: { name: String(name).slice(0, 100), description: String(description || "").slice(0, 300), public: false } }); pid = p.id; url = p.external_urls && p.external_urls.spotify;
        if (uris.length) { await api(`/playlists/${pid}/items`, { method: "POST", body: { uris: uris.slice(0, 100) } }); done = Math.min(100, uris.length); } }
      for (let i = 100; i < uris.length; i += 100) { onProgress && onProgress(`Adding songs… ${Math.min(uris.length, i + 100)}/${uris.length}`); await api(`/playlists/${pid}/items`, { method: "POST", body: { uris: uris.slice(i, i + 100) } }); done = Math.min(uris.length, i + 100); }
    } catch (e) { if (pid && (done || !id || pid !== id)) Object.assign(e, { pid, url: url || "https://open.spotify.com/playlist/" + pid, added: done, total: uris.length }); throw e; }
    return { id: pid, url: url || "https://open.spotify.com/playlist/" + pid, added: uris.length, missing };
  }
  const SpotifyAPI = { same, verified, attach, configure, ready, connect, finish, disconnect, redirectUri, me, searchTracks, match, matchAll, artistGenres, top, saved, recent, savePlaylist, parse, SCOPES };
  if (typeof module !== "undefined") module.exports = SpotifyAPI; else G.Spotify = SpotifyAPI;
})(typeof window !== "undefined" ? window : globalThis);
