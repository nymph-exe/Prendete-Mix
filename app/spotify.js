/* Site-configured Spotify app, Authorization Code with PKCE. No client secret.
   A catalog result is a candidate until its recording metadata checks out. */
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
  let session = 0;
  const configure = o => {
    if (("id" in o && o.id !== cfg.id) || ("tok" in o && o.tok?.rt !== cfg.tok?.rt)) session++;
    cfg = Object.assign(cfg, o);
  };
  const ready = () => !!(cfg.id && cfg.tok && cfg.tok.rt);
  async function connect(back, intent = null) {
    if (!cfg.id) throw new Error("Spotify sign-in isn’t available on this site yet.");
    const verifier = rnd(64), state = rnd(16), challenge = b64url(await G.crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
    pkSet(JSON.stringify({ verifier, state, intent, id: cfg.id, at: Date.now(), back: back || G.location.hash || "#/settings" }));
    const q = new URLSearchParams({ response_type: "code", client_id: cfg.id, scope: SCOPES, redirect_uri: redirectUri(), code_challenge_method: "S256", code_challenge: challenge, state });
    G.location.assign(AUTH + "/authorize?" + q);
  }
  async function tokenCall(body, stage = false) {
    const start = session;
    const r = await timed(AUTH + "/api/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body) });
    const d = await r.json().catch(() => ({})); if (!r.ok) { const e = new Error(d.error_description || d.error || "Spotify didn't accept the sign-in."); e.code = d.error; throw e; }
    if (session !== start) throw Object.assign(new Error("Spotify account changed."), { code: "NOAUTH" });
    const tok = { at: d.access_token, rt: d.refresh_token || body.refresh_token, exp: Date.now() + (d.expires_in || 3600) * 1000 - 60e3 };
    if (!tok.at || !tok.rt) throw new Error("Incomplete sign-in from Spotify.");
    if (!stage) { cfg.tok = tok; cfg.save(tok); }
    return tok;
  }
  /* back from Spotify's sign-in page: ?code=…&state=… before the # */
  async function finish({ checkAccount = false } = {}) {
    const u = new URL(G.location.href), code = u.searchParams.get("code"), state = u.searchParams.get("state"), err = u.searchParams.get("error");
    if (!code && !err) return null;
    let saved = null; try { saved = JSON.parse(pkTake() || "null"); } catch {}
    G.history.replaceState(null, "", redirectUri() + ((saved && saved.back) || "#/settings"));
    if (err) return { error: err === "access_denied" ? "Spotify sign-in was cancelled." : "Spotify couldn’t sign you in. Please retry." };
    if (!saved || !saved.state || saved.state !== state || !saved.verifier || saved.id !== cfg.id || !(Date.now() - saved.at < 600000))
      return { error: "That sign-in is invalid or expired. Try again." };
    const start = session;
    try {
      const tok = await tokenCall({ grant_type: "authorization_code", code, redirect_uri: redirectUri(), client_id: cfg.id, code_verifier: saved.verifier }, true);
      // Authorization can succeed for an account that cannot use the Web API.
      // Do not expose this token to catalog jobs before verifying access.
      let profile;
      if (checkAccount) {
        profile = await api("/me", { staged: tok.at });
        if (!profile?.account_id && !profile?.id) return { error: "Couldn’t verify this Spotify account. Try again." };
      }
      if (start !== session) return { error: "Spotify account changed. Try again." };
      if (checkAccount) return { ok: true, profile, intent: saved.intent, tok, id: saved.id };
      session++; cfg.tok = tok; cfg.save(tok);
      return { ok: true };
    } catch (e) {
      if (e.status === 403) return { error: "Spotify hasn’t granted this account access to MIXER." };
      return { error: e.status === 429 ? e.message : "Couldn’t sign in to Spotify. Try again." };
    }
  }
  function disconnect() { session++; cfg.tok = null; cfg.save(null); }
  let refreshing = null;
  async function token(force) {
    if (!cfg.tok) return null; if (!force && Date.now() < cfg.tok.exp && cfg.tok.at) return cfg.tok.at;
    const rt = cfg.tok.rt, active = session;
    if (!refreshing) refreshing = tokenCall({ grant_type: "refresh_token", refresh_token: rt, client_id: cfg.id }).finally(() => { refreshing = null; });
    try { return (await refreshing).at; } catch (e) {
      if (e.code !== "invalid_grant" || active !== session) throw e;
      /* another tab may have renewed the sign-in first (Spotify replaces the refresh token each time): use the newest saved one */
      const latest = cfg.fresh ? await cfg.fresh().catch(() => null) : null;
      if (active !== session) throw changed();
      if (latest && latest.rt && latest.rt !== rt) { cfg.tok = latest; return token(); }
      disconnect(); throw e; }
  }
  // One dispatch at a time. A queued request must see the preceding response's
  // Retry-After, even when separate workers (or tabs) started at the same time.
  let queue = Promise.resolve(), next = 0;
  const holds = new Map(), gap = 220, maxWait = 120000;
  const changed = () => Object.assign(new Error("Spotify account changed. Try again."), { code: "NOAUTH" });
  const cancelled = () => Object.assign(new Error("Save cancelled."), { code: "CANCELLED" });
  const bucket = path => /^\/(?:search|tracks)(?:[/?]|$)/.test(path) ? "catalog" :
    /^\/(?:me\/)?playlists(?:[/?]|$)/.test(path) ? "playlists" : "profile";
  const holdKey = type => "mixer-sp-limit:" + cfg.id + ":" + type;
  function until(type) {
    const k = holdKey(type);
    let local = 0;
    try { local = Number(ls()?.getItem(k)) || 0; } catch {}
    return Math.max(holds.get(k) || 0, local);
  }
  function hold(type, ms) {
    const k = holdKey(type), time = Math.max(until(type), Date.now() + ms);
    holds.set(k, time);
    try { ls()?.setItem(k, String(time)); } catch {}
    return time;
  }
  const clock = time => new Date(Math.ceil(time / 1000) * 1000).toLocaleString(undefined, {
    ...(new Date().toDateString() === new Date(time).toDateString() ? {} : { month: "short", day: "numeric" }),
    hour: "numeric", minute: "2-digit", second: "2-digit"
  });
  function limited(type, time) {
    const subject = { catalog: "Spotify song lookups", playlists: "Spotify playlist saves", profile: "Spotify account requests" }[type];
    return Object.assign(new Error((subject ? subject + " are paused." : "Spotify is busy.") + " Try again at " + clock(time) + "."),
      { status: 429, quota: type !== "rate", bucket: type, retryAt: time });
  }
  function waitFor(ms, ctx) {
    if (!ctx?.signal) return sleep(ms);
    const { signal } = ctx;
    if (signal.aborted) throw cancelled();
    return new Promise((resolve, reject) => {
      const stop = () => { clearTimeout(timer); reject(cancelled()); };
      const timer = setTimeout(() => { signal.removeEventListener("abort", stop); resolve(); }, ms);
      signal.addEventListener("abort", stop, { once: true });
    });
  }
  function api(path, opt = {}, ctx) {
    const active = session, group = bucket(path);
    const run = async () => {
      const read = !opt.method || opt.method === "GET";
      let retriedRead = false, renewed = false, throttles = 0;
      for (;;) {
        if (active !== session || (ctx && ctx.owner !== session)) throw changed();
        if (ctx?.signal?.aborted) throw cancelled();
        if (ctx?.stop) throw ctx.stop;
        const quota = until(group);
        if (quota > Date.now()) throw limited(group, quota);
        const time = until("rate"), pause = time - Date.now();
        if (pause > 0) {
          if (pause > (ctx ? maxWait : 10000)) throw limited("rate", time);
          if (ctx && pause >= 1000) ctx.onWait?.("Spotify is busy. Retrying at " + clock(time) + ".");
          try { await waitFor(pause, ctx); }
          finally { if (ctx && pause >= 1000) ctx.onWait?.(null); }
          continue;
        }
        if (next > Date.now()) { await waitFor(next - Date.now(), ctx); continue; }
        const at = opt.staged || await token();
        if (!at) throw Object.assign(new Error("Not connected to Spotify."), { code: "NOAUTH" });
        // A delayed save must still refer to the same playlist, order and destination.
        if (!read && ctx?.current && !await ctx.current()) throw new Error("The playlist changed. Review the songs and try again.");
        if (active !== session) throw changed();
        if (ctx?.signal?.aborted) throw cancelled();
        next = Date.now() + gap;
        let r;
        try {
          r = await timed(API + path, { method: opt.method || "GET",
            headers: { Authorization: "Bearer " + at, ...(opt.body ? { "Content-Type": "application/json" } : {}) },
            body: opt.body ? JSON.stringify(opt.body) : undefined });
        } catch (e) {
          if (active !== session || !read || retriedRead) throw e;
          retriedRead = true; await sleep(350); continue;
        }
        if (active !== session) throw changed();
        if (r.status === 429) {
          const delay = Number(r.headers.get("Retry-After"));
          const body = await r.json().catch(() => null);
          const wait = Number.isFinite(delay) && delay > 0 ? delay * 1000 : 0;
          if ((body?.error?.reason || body?.reason) === "QUOTA_EXCEEDED") {
            // No automatic retries. An exhausted lookup quota must not prevent
            // writing a playlist whose recordings are already verified.
            throw limited(group, hold(group, wait || 60000));
          }
          const retry = hold("rate", Math.max(wait, (wait ? 1000 : 2000) * 2 ** throttles));
          if (++throttles > 3) throw limited("rate", retry);
          continue;
        }
        if (read && !retriedRead && r.status >= 500) { retriedRead = true; await sleep(350); continue; }
        if (r.status === 401 && !renewed && !opt.staged) { renewed = true; await token(true); continue; }
        if (r.status === 204) return null;
        const d = await r.json().catch(() => null);
        if (!r.ok) throw Object.assign(new Error(d?.error?.message || "Spotify answered " + r.status), { status: r.status });
        return d;
      }
    };
    const dispatch = () => G.navigator?.locks?.request ? G.navigator.locks.request("mixer-spotify:" + cfg.id, run) : run();
    const p = queue.then(dispatch);
    queue = p.catch(e => { if (ctx && fatal(e)) ctx.stop = e; });
    return p;
  }
  const yearOf = s => +String(s || "").slice(0, 4) || null;
  /* a Spotify track in MIXER's own shape (no preview: Spotify stopped giving them to new apps; Deezer or Apple Music provide those) */
  const parse = x => ({ sp: x.id, playable: x.is_playable !== false && !x.is_local && !x.restrictions?.reason, t: x.name, a: (x.artists || []).map(a => a.name).join("; "), spA: (x.artists || []).map(a => a.id), isrc: (x.external_ids && x.external_ids.isrc) || null,
    exp: x.explicit ? "explicit" : "", spx: x.explicit == null ? null : x.explicit ? 1 : 0, dur: Math.round((x.duration_ms || 0) / 1000), al: (x.album && x.album.name) || "", y: yearOf(x.album && x.album.release_date),
    cov: (x.album && x.album.images && x.album.images[0] && x.album.images[0].url) || null, link: (x.external_urls && x.external_urls.spotify) || "https://open.spotify.com/track/" + x.id });
  const me = () => api("/me");
  const trackId = id => typeof id === "string" && /^[a-zA-Z0-9]{22}$/.test(id);
  const searches = new Map();
  async function searchTracks(q, limit = 10, ctx) {
    const path = `/search?type=track&limit=${Math.min(10, limit)}&q=${encodeURIComponent(q)}`;
    const key = session + "|" + path;
    if (!searches.has(key)) searches.set(key, (async () => {
      // Optional on older deployments. Always keep ordinary results, even
      // when Spotify suggests a best match that belongs to another recording.
      const d = await api(path + "&best_match=true", {}, ctx).catch(e => {
        if (e.status !== 400) throw e;
        return api(path, {}, ctx);
      });
      if (!Array.isArray(d?.tracks?.items)) throw new Error("Incomplete search response from Spotify.");
      const rows = d.tracks.items.filter(x => trackId(x?.id) && x.name && x.artists?.length);
      const best = d.best_match?.items?.[0];
      if (best?.type === "track" && trackId(best.id) && best.name && best.artists?.length && !rows.some(x => x.id === best.id)) rows.push(best);
      return rows.map(parse);
    })().finally(() => searches.delete(key)));
    return (await searches.get(key)).map(x => ({ ...x }));
  }
  async function findTracks(query) {
    const link = /^(?:spotify:track:|https:\/\/open\.spotify\.com\/(?:intl-[a-z]+\/)?track\/)([a-zA-Z0-9]{22})(?:[/?#].*)?$/.exec(query.trim());
    const items = link ? [parse(await api("/tracks/" + link[1]))] : await searchTracks(query);
    return items.filter(x => x.playable && trackId(x.sp) && x.t && x.a);
  }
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
  // A song-level base title drops subtitles, including distinct movements
  // and mixes. For transferring a recording keep those words. Only strip
  // descriptive catalog labels and credits that are verified separately.
  function recording(t) {
    const label = /^(?:(?:(?:19|20)\d\d )?remaster(?:ed)?(?: (?:19|20)\d\d)?|explicit(?: version)?|clean(?: version)?)$/;
    const strip = (m, words) => label.test(norm(words)) || /^(?:feat(?:uring)?|ft)\.?\s+/i.test(words.trim()) ? " " : m;
    return norm(String(t || "").replace(/[\(\[（［【]([^\)\]）］】]*)[\)\]）］】]/g, strip)
      .replace(/\s+[-–—]\s+(.+)$/, strip).replace(/\s(?:feat(?:uring)?|ft)\.?\s+.+$/i, ""));
  }
  const lead = a => String(a || "").split(/;|\s+(?:feat(?:uring)?|ft)\.?\s+/i)[0].trim();
  const sameArtist = (a, b) => {
    const left = norm(lead(a)), right = norm(lead(b));
    if (!left || !right) return false;
    if (left === right) return true;
    // Apple sometimes joins several credits, Spotify separates them.
    // Require every component in order. "Earth" alone cannot identify
    // "Earth, Wind & Fire".
    const parts = s => String(s).split(/;\s*|,\s*| & | feat\.? | ft\.? | x /i).map(norm).filter(Boolean);
    return parts(a).join("|") === parts(b).join("|");
  };
  const same = (t, x) => {
    if (!t || !x || x.playable === false || ver(t.t) !== ver(x.t)) return false;
    const isrc = code(t.isrc), other = code(x.isrc);
    if (isrc && other && isrc !== other) return false;
    if (!sameArtist(t.a, x.a)) {
      // A joint release can list its co-leads in opposite order. Require the
      // whole credit list, the same recording code and the same running time.
      const credits = a => String(a || "").split(";").map(norm).filter(Boolean).sort();
      const left = credits(t.a), right = credits(x.a);
      if (!/^[A-Z0-9]{12}$/.test(isrc) || isrc !== other || !t.dur || !x.dur || Math.abs(t.dur - x.dur) > 2 ||
          left.length < 2 || left.join("|") !== right.join("|")) return false;
    }
    const left = recording(t.t), right = recording(x.t);
    if (!left || !right) return false;
    // Only a matching recording code plus time can bridge word breaks
    // (e.g. an apostrophe in one catalog and no punctuation in another).
    if (left !== right && !(isrc && isrc === other && t.dur && x.dur && Math.abs(t.dur - x.dur) <= 2 &&
        left.replace(/ /g, "") === right.replace(/ /g, ""))) return false;
    const explicit = s => /(?:\(|\[| - )explicit(?: version)?(?:\)|\]|$)/i.test(s);
    if (explicit(t.t) && x.spx === 0 || explicit(x.t) && t.exp === "clean") return false;
    const clean = s => /(?:\(|\[| - )clean(?: version)?(?:\)|\]|$)/i.test(s);
    if ((clean(t.t) && x.spx === 1) || (clean(x.t) && t.exp === "explicit")) return false;
    if (C && C.recordingClash({ ...t, isrc: null }, x)) return false;
    if ((t.exp === "clean" && x.spx === 1) || (t.exp === "explicit" && x.spx === 0)) return false;
    return !(t.dur && x.dur && Math.abs(t.dur - x.dur) > 6);
  };
  const verified = t => !!(t && t.spv === 3 && trackId(t.spid) && t.spProof && t.spid === t.spProof.sp && same(t, t.spProof));
  function attach(t, x) {
    if (!x || !trackId(x.sp) || !same(t, x)) return null;
    const { sp, t: title, a, dur, isrc, spx } = x;
    t.spProof = { sp, t: title, a, dur, isrc, spx };
    t.spid = sp; t.spv = 3; t.spl = "https://open.spotify.com/track/" + sp;
    if (!t.isrc && isrc) t.isrc = isrc;
    if (spx != null) { t.spx = spx; if (!t.exp && spx === 1) t.exp = "explicit"; }
    return t;
  }
  const memoKey = t => t.id || norm(t.t) + "|" + norm(first(t.a));
  const restore = t => verified(t) || !!attach(t, mget(memoKey(t)));
  const linkedId = t => /(?:track\/|spotify:track:)([A-Za-z0-9]{22})(?:[/?#]|$)/.exec(t.f?.sp || "")?.[1];
  // ReccoBeats often already supplied a Spotify URL. Retrieve those IDs in
  // batches, but subject every row to exactly the same recording checks.
  async function linkedTracks(tracks, ctx, progress) {
    const unknown = tracks.filter(t => !linkedId(t) && t.isrc && t.dur);
    if (ctx?.catalogLinks && unknown.length >= 5 && until("catalog") <= Date.now()) {
      // Restore missing provider links in groups before doing per-song searches.
      // These are hints only. Every ID still goes through Spotify verification.
      ctx.hints = await ctx.catalogLinks(unknown, ctx.rejected).catch(() => new Map());
    }
    const key = t => linkedId(t) || ctx?.hints?.get(t)?.sp;
    const ids = [...new Set(tracks.map(key).filter(Boolean))], found = new Map();
    if (ids.length < 2) return found;
    for (let i = 0; i < ids.length; i += 100) {
      const page = ids.slice(i, i + 100);
      try {
        const d = await api("/tracks?ids=" + page.join(","), {}, ctx);
        if (!Array.isArray(d?.tracks) || d.tracks.length !== page.length) break;
        d.tracks.forEach((row, j) => {
          if (!row) found.set(page[j], null);
          else if (row.id === page[j] || row.linked_from?.id === page[j]) found.set(page[j], parse(row));
        });
        // Keep successful pages even if a later one hits a quota.
        for (const t of tracks) {
          if (verified(t)) continue;
          const row = found.get(key(t));
          if (row && attach(t, row)) { mset(memoKey(t), t.spProof); progress(); }
          else if (found.has(key(t))) ctx?.rejected.add(key(t));
        }
      } catch (e) {
        if (fatal(e)) throw e;
        break; // Older endpoints and temporary errors fall back to single lookups.
      }
    }
    return found;
  }
  async function match(t, strict = false, suggestions, links, ctx) {
    if (!t || !t.t) return null;
    if (verified(t)) return t;
    delete t.spid; delete t.spl; delete t.spv; delete t.spProof;
    const k = memoKey(t), c = mget(k);
    const key = JSON.stringify([t.t, t.a, t.isrc, t.exp, t.dur]);
    if (c && c.missing === key && c.until > Date.now() && !strict) return null;
    if (attach(t, c)) return t;
    let hit = null, failed = null;
    const miss = e => {
      if (fatal(e)) throw e;
      // A rejected long query or a deleted provider link can be recovered by a simpler search.
      if (e.status !== 400 && e.status !== 404) failed = e;
      return null;
    };
    const linked = linkedId(t) || ctx?.hints?.get(t)?.sp;
    if (linked) {
      const x = links?.has(linked) ? links.get(linked) :
        await api(`/tracks/${linked}`, {}, ctx).then(x => x?.id ? parse(x) : null).catch(miss);
      if (trackId(x?.sp) && same(t, x)) hit = x;
      else if (!failed) ctx?.rejected.add(linked);
    }
    const title = String(t.t).replace(/"/g, "").trim(), artist = first(t.a).replace(/"/g, "").trim();
    const fullArtist = lead(t.a).replace(/"/g, "");
    const queries = new Set(), candidates = new Map();
    if (code(t.isrc)) queries.add("isrc:" + code(t.isrc));
    queries.add(`track:${title} artist:${fullArtist}`);
    // Broaden retrieval only on a direct transfer. Keep the same recording checks
    // even if a plain title/artist search ranks a lookalike first.
    if (strict) {
      queries.add(`${title} ${fullArtist}`.trim());
      if (artist !== fullArtist) queries.add(`${title} ${artist}`.trim());
      if (recording(title) !== norm(title)) queries.add(`track:${recording(title)} artist:${fullArtist}`);
      if (base(title) !== norm(title) || /[^\p{L}\p{N}\s]/u.test(title))
        queries.add(`${base(title)} ${artist}`.trim());
    }
    const rank = x => (t.isrc && code(x.isrc) === code(t.isrc) ? 100 : 0)
        + (norm(t.t) === norm(x.t) ? 10 : 0) + (t.al && norm(t.al) === norm(x.al) ? 3 : 0)
        - (t.dur && x.dur ? Math.abs(t.dur - x.dur) : 7);
    for (const q of queries) {
      if (hit) break;
      const results = await searchTracks(q, 10, ctx).catch(miss);
      if (!results) continue;
      if (ctx) for (const x of results) if (x.playable === false) ctx.rejected.add(x.sp);
      if (suggestions) for (const x of results) {
        if (x.playable && trackId(x.sp) && (base(t.t) === base(x.t) || sameArtist(t.a, x.a)))
          candidates.set(x.sp, x);
      }
      hit = results.filter(x => x.sp && same(t, x)).sort((a, b) => rank(b) - rank(a))[0];
    }
    if (attach(t, hit)) { mset(k, t.spProof); return t; }
    if (suggestions && candidates.size) suggestions.set(t, [...candidates.values()].sort((a, b) => rank(b) - rank(a)).slice(0, 10));
    if (!failed) mset(k, { missing: key, until: Date.now() + 3600000 });
    else if (strict === true) throw failed;
    return null;
  }
  const fatal = e => ["NOAUTH", "invalid_grant", "CANCELLED"].includes(e.code) || [401, 403, 429].includes(e.status);
  async function matchAll(tracks, { onProgress, max = Infinity, strict = false, failures, suggestions, ctx } = {}) {
    const todo = tracks.filter(t => t && !restore(t)).slice(0, max);
    let i = 0, done = 0, consecutive = 0, stopped = null;
    const progress = () => { done++; if (!stopped && onProgress) onProgress(done, todo.length); };
    const links = strict ? await linkedTracks(todo, ctx, progress) : null;
    const worker = async () => {
      while (!stopped && i < todo.length) {
        const t = todo[i++];
        if (verified(t)) continue;
        try { await match(t, strict, suggestions, links, ctx); consecutive = 0; }
        catch (e) {
          if (fatal(e) || (strict && !failures)) { stopped = e; return; }
          // Allow a person to resolve isolated misses. Stop on a service outage.
          if (failures) {
            failures.add(t);
            if (++consecutive >= 3) { stopped = e; return; }
          }
        }
        progress();
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    if (strict && stopped) throw stopped;
    return tracks;
  }
  /* an artist's genres on Spotify ("trap latino", "corrido tumbado"), by exact name, or null */
  async function artistGenres(name) { const d = await api(`/search?type=artist&limit=5&q=${encodeURIComponent(name)}`); const n = norm(name);
    const a = ((d && d.artists && d.artists.items) || []).find(x => x && norm(x.name) === n); return a && (a.genres || []).length ? a.genres : null; }
  /* the user's own songs */
  const top = (range = "medium_term") => api(`/me/top/tracks?limit=50&time_range=${range}`).then(d => ((d && d.items) || []).map(parse));
  const saved = () => api("/me/tracks?limit=50").then(d => ((d && d.items) || []).map(x => x.track).filter(Boolean).map(parse));
  const recent = () => api("/me/player/recently-played?limit=50").then(d => { const seen = new Set(); return ((d && d.items) || []).map(x => x.track).filter(x => x && !seen.has(x.id) && seen.add(x.id)).map(parse); });
  /* save a playlist to the user's Spotify: a new private playlist, or the one saved before with its songs replaced */
  async function savePlaylist({ name, description, tracks, id, confirmPartial, review, current, onWait, signal, catalogLinks }, onProgress) {
    const owner = session, failures = review ? new Set() : null, suggestions = review ? new Map() : null;
    const ctx = { owner, current, onWait, signal, catalogLinks, rejected: new Set() };
    let limit;
    if (until("playlists") > Date.now()) throw limited("playlists", until("playlists"));
    try { await matchAll(tracks, { strict: true, failures, suggestions, ctx, onProgress: (d, n) => onProgress && onProgress(`Finding songs on Spotify… ${d}/${n}`) }); }
    catch (err) {
      if (err.quota && err.bucket === "catalog" && catalogLinks && review) {
        limit = err;
        ctx.stop = null;
      } else if (fatal(err)) throw err;
      else throw new Error("Some Spotify lookups failed. Nothing was written. Try again when Spotify is available.");
    }
    // Keep the review and the write on one snapshot, even during a background recommendation job.
    const matched = new Map(tracks.filter(verified).map(t => [t, t.spid]));
    const unresolved = tracks.filter(t => !matched.has(t));
    // Manual choices apply to this transfer only and never become automatic catalog matches.
    let choices = new Map();
    if (unresolved.length && review) {
      if (limit) {
        const catalog = new Map();
        for (const t of unresolved) {
          const hint = ctx.hints?.get(t);
          if (hint && !ctx.rejected.has(hint.sp) && same(t, hint)) catalog.set(t, hint);
        }
        const remaining = unresolved.filter(t => !ctx.hints?.has(t));
        if (remaining.length) {
          const extra = await catalogLinks(remaining, ctx.rejected).catch(() => new Map());
          for (const [t, hint] of extra) if (!ctx.rejected.has(hint.sp) && same(t, hint)) catalog.set(t, hint);
        }
        if (!catalog.size && !matched.size) throw limit;
        if (owner !== session) throw changed();
        choices = await review(unresolved, matched.size, failures, suggestions, { limit, catalog });
      } else choices = await review(unresolved, matched.size, failures, suggestions);
      if (!choices) throw cancelled();
    }
    const uris = [], missing = [];
    for (const t of tracks) {
      const choice = choices.get(t);
      if (matched.has(t)) {
        if (!verified(t) || t.spid !== matched.get(t)) throw new Error("A match changed. Review the songs and try again.");
        uris.push("spotify:track:" + matched.get(t));
      }
      else if (choice) {
        if (choice.playable === false || !trackId(choice.sp)) throw new Error("Invalid Spotify selection. Try again.");
        uris.push("spotify:track:" + choice.sp);
      }
      else missing.push(t);
    }
    if (!uris.length) throw new Error("No songs matched on Spotify. Nothing was written.");
    if (missing.length && !review && (id || confirmPartial)) {
      if (!confirmPartial || !await confirmPartial(missing, uris.length)) throw cancelled();
    }
    const write = (path, options) => {
      if (session !== owner) throw changed();
      return api(path, options, ctx);
    };
    let pid = id, url = null, done = 0;
    /* if Spotify stops answering halfway, the error says which playlist and how many songs it has, so it's saved once and finished by updating it */
    try {
      if (pid) { try { await write(`/playlists/${pid}/items`, { method: "PUT", body: { uris: uris.slice(0, 100) } }); done = Math.min(100, uris.length); } catch (e) { if (e.status === 404) pid = null; else throw e; } }
      if (!pid) { const p = await write("/me/playlists", { method: "POST", body: { name: String(name).slice(0, 100), description: String(description || "").slice(0, 300), public: false } }); pid = p.id; url = p.external_urls && p.external_urls.spotify;
        if (uris.length) { await write(`/playlists/${pid}/items`, { method: "POST", body: { uris: uris.slice(0, 100) } }); done = Math.min(100, uris.length); } }
      for (let i = 100; i < uris.length; i += 100) { onProgress && onProgress(`Adding songs… ${Math.min(uris.length, i + 100)}/${uris.length}`); await write(`/playlists/${pid}/items`, { method: "POST", body: { uris: uris.slice(i, i + 100) } }); done = Math.min(uris.length, i + 100); }
    } catch (e) { if (pid && (done || !id || pid !== id)) Object.assign(e, { pid, url: url || "https://open.spotify.com/playlist/" + pid, added: done, total: uris.length }); throw e; }
    return { id: pid, url: url || "https://open.spotify.com/playlist/" + pid, added: uris.length, missing };
  }
  const SpotifyAPI = { same, verified, restore, attach, configure, ready, connect, finish, disconnect, redirectUri, me, searchTracks, findTracks, match, matchAll, artistGenres, top, saved, recent, savePlaylist, parse, SCOPES };
  if (typeof module !== "undefined") module.exports = SpotifyAPI; else G.Spotify = SpotifyAPI;
})(typeof window !== "undefined" ? window : globalThis);
