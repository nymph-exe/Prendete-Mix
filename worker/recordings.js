// An exact title and complete credit can be a discovery hint. It cannot prove
// recording identity and is never used to transfer a track or label its audio.
export const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const clean = s => typeof s === "string" && s.length <= 400 ? s.normalize("NFKC").trim().toLowerCase() : "";
export async function recordingKey(t,a) {
  const title = clean(t), credit = clean(a);
  if (!title || !credit) return null;
  const bytes = new TextEncoder().encode(JSON.stringify(["r1", title, credit]));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest, 0, 16), x => x.toString(16).padStart(2, "0")).join("");
}

export async function chartRows(payload) {
  if (!Number.isSafeInteger(payload?.last_updated) || payload.last_updated <= 0 ||
      !Array.isArray(payload.recordings) || payload.recordings.length > 1000) throw Error("Bad chart");
  const pairs = await Promise.all(payload.recordings.map(async r => {
    if (!MBID.test(r?.recording_mbid)) return null;
    const k = await recordingKey(r.track_name, r.artist_name);
    return k && [k,r.recording_mbid,r.track_name,r.artist_name,payload.last_updated];
  }));
  return pairs.filter(Boolean);
}
export const UPSERT = `INSERT INTO chart_recordings(k,rec,title,artist,observed)
  SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]'),
         json_extract(value,'$[3]'),json_extract(value,'$[4]') FROM json_each(?) WHERE 1
  ON CONFLICT(k,rec) DO UPDATE SET observed=excluded.observed
  WHERE excluded.observed > chart_recordings.observed`;
export const HINTS = `SELECT k, min(rec) AS rec FROM chart_recordings
  WHERE k IN (SELECT value FROM json_each(?)) GROUP BY k HAVING count(*) = 1`;

// Stagger the first thousand tracks over ten invocations per day. The two
// remaining slots refresh the previous week and the current month's leaders.
export async function refresh(env, time) {
  const slot = Math.floor(new Date(time).getUTCHours()/2);
  const range = slot === 11 ? "this_month" : slot === 10 ? "week" : "this_week";
  const offset = slot < 10 ? slot*100 : 0;
  const url = "https://api.listenbrainz.org/1/stats/sitewide/recordings?range="+range+"&count=100&offset="+offset;
  const res = await fetch(url, { headers: { accept: "application/json", "user-agent": "MIXER/1.0 (https://github.com/nymph-exe/Prendete-Mix)" },
    redirect: "manual", signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw Error("Chart request failed " + res.status);
  const {payload} = await res.json();
  if (payload?.range !== range || payload.offset !== offset || !Array.isArray(payload.recordings) ||
      payload.recordings.length > 100 || payload.last_updated > time/1000 + 3600) throw Error("Wrong chart page");
  const rows = await chartRows(payload);
  if (!rows.length) return;
  const db = env.CATALOG;
  const statements = [db.prepare(UPSERT).bind(JSON.stringify(rows))];
  if (slot === 11) statements.push(db.prepare("DELETE FROM chart_recordings WHERE observed < ?").bind(Math.floor(time/1000)-180*86400));
  statements.push(db.prepare("INSERT OR REPLACE INTO catalog_state(key,value) VALUES ('refresh',?)")
    .bind(JSON.stringify({at:time,range,offset,records:rows.length})));
  await db.batch(statements);
}
