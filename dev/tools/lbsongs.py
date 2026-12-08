"""Song similarity from ListenBrainz listening data (CC0), computed ahead of time: "listeners who love this song also love…".

Input: recordings.tsv from lbsim_extract (the ListenBrainz statistics dump's recordings_all_time.jsonl, one line per user:
  user_id <TAB> recording_mbid|listen_count|track name|artist credit|artist mbids <TAB> ...   (their all-time top songs, up to 300)
A song is its title without brackets, " - …" or "feat." and its lead artist, so the single, album and remaster versions count as
one; remixes, live, acoustic, sped-up and similar versions are left out. Two songs are similar when the same listeners have both
in their all-time favourites: cosine similarity over listeners, each song weighted by its place in the listener's list
(1/log2(place+1)) and each listener's list scaled to the same total, shrunk when few listeners share them (same method as the
similar-artists table, lbsim.py). Songs by the same lead artist are left out of each other's lists: the app finds an artist's
other songs anyway, and here they would crowd out everything else.

Output (data/songs/):
  k/NNN.json  512 shards keyed by a hash of the song key (as in app/catalog.js): key → [listeners, "id:score id:score …", own id]
              (ids in base 36, scores ×100)
  n/NNN.json  song names by id, 1024 per file, most-listened songs first: [["title", "lead artist"], …]
The lead artist is named by its MusicBrainz ID when artists.tsv (the same dump's top-artist lists) knows it, since credits join
names in many ways ("Eslabón Armado × Peso Pluma").
Run: python3 dev/tools/lbsongs.py recordings.tsv data/songs artists.tsv
"""
import sys, os, re, json, math, time, unicodedata
import numpy as np, scipy.sparse as sp

MIN_USERS = 10     # a song needs this many listeners with it in their top 300
TOP = 40           # neighbours kept per song (in held-out tests, 40 found 30–80% more held-out songs by other artists than 16)
SHRINK = 10        # cosine * shared / (shared + SHRINK)
ASYM = .5          # .5 = plain cosine. Tried (Nov 2026): .65 with POP_PEN .1-.15 found more held-out songs when lists are summed, but
POP_PEN = 0.0      # combined the way the app combines them (each list scaled to its best, rank-discounted) .15 gained nothing and .1 raised
                   # the picks' median popularity just past the 25% limit fixed in advance, so neither ships (see the research log)
TOP1_MEDIAN = None # if set, scores are scaled so the median song's best neighbour scores this much. Off: the plain-cosine table ships
                   # unscaled, exactly as benchmarked (scaling by 1.17 would only move the .015 cut-off, but that is untested)
MIN_SHARED = 3     # listeners two songs must share
PER_USER = 300
NAMES_PER_FILE = 1024
KEY_SHARDS = 512

# the same placement rule as Core.versionTags: words that are also ordinary title words ("Live Forever", "Instrumental") mark a
# version only in brackets or after a dash; the rest anywhere. The word list here is narrower than the app's (no cover, nightcore,
# language or clean versions): those titles stay in the table and the app tells them apart. (Tables built before Dec 2026 dropped
# any title containing live, acoustic, instrumental, demo, extended or unplugged.)
VER = re.compile(r"\b(re-?mix(ed)?|rmx|sped[ -]?up|speed[ -]?up|slowed|karaoke|a ?cap+el+a|8d)\b", re.I)
VER_DECOR = re.compile(r"\b(live|en vivo|ao vivo|acoustic|ac[uú]stic[oa]|unplugged|instrumental|demo|extended)\b", re.I)
def decoration(t):  # as Core's decoration: brackets (full-width too), a ～x～ / -x- / open-bracket tail, and a dash tail
    parts = re.findall(r"[\(\[（［【]([^\)\]）］】]*)[\)\]）］】]", t); bare = re.sub(r"[\(\[（［【][^\)\]）］】]*[\)\]）］】]", " ", t)
    m = re.search(r"\s*[～〜~]([^～〜~]+)[～〜~]\s*$|\s+-(\S[^-]*\S)-\s*$|\s*[\(\[（［【]([^\)\]）］】]*)$", bare)
    if m: parts.append(m.group(1) or m.group(2) or m.group(3) or ""); bare = bare[:m.start()] + " "
    d = re.search(r"\s+[-–—]\s+(.*)$", bare)
    return " | ".join(parts + ([d.group(1)] if d else []))
def is_version(t): return bool(VER.search(t) or VER_DECOR.search(decoration(t)))
FOLD = {"ø": "o", "ß": "ss", "æ": "ae", "œ": "oe", "ł": "l", "đ": "d", "ð": "d", "þ": "th", "ı": "i"}
def fold(s):  # as Core.fold in app/core.js: Latin accents off (only U+0300-036F), lower case, a few letters spelled out
    s = re.sub("[\u0300-\u036f]", "", unicodedata.normalize("NFKD", s)).lower(); return re.sub("[øßæœłđðþı]", lambda m: FOLD[m.group()], s)
def songkey(s):  # as songNorm in app/catalog.js: folded, "&" as "and", then letters, digits, marks and "$" (marks kept: がっこう ≠ かっこう)
    return "".join(c for c in fold(s).replace("&", "and") if unicodedata.category(c)[0] in "LNM" or c == "$")
def base(t):  # the song table's key title (a bare "with" is part of a title: "Stay With Me"): brackets (full-width too), a ～x～ / -x- /
    # open-bracket tail, a " - " tail and "feat." come off. An en or em dash tail stays: it is usually part of the title ("Of Matter –
    # Proxy"), and a version written after one is left out of the table by is_version anyway
    b = re.sub(r"\s*[\(\[（［【][^\)\]）］】]*[\)\]）］】]", " ", t)
    if songkey(b): t = b  # a title that is all brackets ("【reila】") keeps them
    u = re.sub(r"\s*[～〜~]([^～〜~]+)[～〜~]\s*$|\s+-(\S[^-]*\S)-\s*$|\s*[\(\[（［【][^\)\]）］】]*$", " ", t)
    if songkey(u): t = u  # ... and one that is all tail ("＊〜アスタリスク〜")
    t = re.sub(r"\s+-\s+.*$", "", t); return re.sub(r"\s(feat|ft)\.?\s.*$", "", t, flags=re.I).strip()
SPLIT = r";|,|&| x | feat\.? | ft\.? "  # as Core.firstArtist in the app, so both sides make the same key
def lead(a): return re.split(SPLIT + r"| × | featuring ", a, flags=re.I)[0].strip()
ART = {}  # artist MusicBrainz ID → name, from the same dump's top-artist lists: credits join names many ways ("A × B", "A y B")
def load_artists(path):
    with open(path, encoding="utf8") as f:
        for line in f:
            for p in line.rstrip("\n").split("\t")[1:]:
                mb, _, n = (p.split("|", 2) + ["", ""])[:3]
                if mb and n and mb not in ART: ART[mb] = n
def lead_of(credit, mbids):  # the lead artist: by ID when the dump names it, else split from the credit
    m = mbids.split(",")[0] if mbids else ""
    return re.split(SPLIT, ART[m], flags=re.I)[0].strip() if m in ART else lead(credit)
def song_key(t, a): bt, la = songkey(base(t)), songkey(a); return (bt + "|" + la) if bt and la else None
def shard(k, n):  # FNV-1a, 32-bit (as the app)
    h = 0x811c9dc5
    for ch in k.encode("utf8"): h = ((h ^ ch) * 0x01000193) & 0xffffffff
    return h % n
def b36(n):
    s = "0123456789abcdefghijklmnopqrstuvwxyz"; o = ""
    while True:
        n, r = divmod(n, 36); o = s[r] + o
        if not n: return o

def lists(src):  # each listener's songs: [(key, title, lead artist, place)], each song once
    with open(src, encoding="utf8") as f:
        for line in f:
            parts = line.rstrip("\n").split("\t")[1:PER_USER + 1]
            if len(parts) < 10: continue
            out, seen = [], set()
            for place, p in enumerate(parts):
                x = p.split("|")
                if len(x) < 4 or is_version(x[2]): continue
                la = lead_of(x[3], x[4] if len(x) > 4 else ""); k = song_key(x[2], la)
                if not k or k in seen: continue
                seen.add(k); out.append((k, base(x[2]), la, place))
            if out: yield out

def build_matrix(src, artists=None, t0=None):
    """listener x song weights, as main() uses them. Song ids: most listeners first (the order of the n/ files)"""
    t0 = t0 or time.time(); idx, users, name = {}, [], []
    if artists: load_artists(artists); print(f"{len(ART)} artist names ({time.time() - t0:.0f}s)", flush=True)
    for row in lists(src):  # pass 1: how many listeners each song has, and a name for it
        for k, t, a, _ in row:
            i = idx.get(k)
            if i is None: i = idx[k] = len(users); users.append(0); name.append((t, a))
            users[i] += 1
    users = np.array(users); keep = np.where(users >= MIN_USERS)[0]
    keep = keep[np.argsort(-users[keep], kind="stable")]  # ids: most listeners first, so neighbours' names sit in the first files
    col = -np.ones(len(users), dtype=np.int64); col[keep] = np.arange(len(keep)); A = len(keep)
    print(f"{len(users)} songs, {A} with {MIN_USERS}+ listeners ({time.time() - t0:.0f}s)", flush=True)
    ri, ci, w, nrow = [], [], [], 0
    for row in lists(src):  # pass 2: listener x song weights
        r = [(col[idx[k]], 1 / math.log2(pl + 2)) for k, _, _, pl in row if col[idx[k]] >= 0]
        if r:
            nrm = math.sqrt(sum(v * v for _, v in r))
            for j, v in r: ri.append(nrow); ci.append(j); w.append(v / nrm)
            nrow += 1
    X = sp.csr_matrix((np.array(w, dtype=np.float32), (np.array(ri, dtype=np.int32), np.array(ci, dtype=np.int32))), shape=(nrow, A)); del ri, ci, w
    return X, idx, users, name, keep, A, t0

def main(src, out, artists=None):
    X, idx, users, name, keep, A, t0 = build_matrix(src, artists)
    B = X.copy(); B.data[:] = 1
    norm = np.sqrt(np.asarray(X.multiply(X).sum(0)).ravel()) + 1e-9; Xn = (X @ sp.diags(1 / norm)).tocsc().astype(np.float32); Bc = B.tocsc()
    XnT, BT = Xn.T.tocsr(), Bc.T.tocsr()
    kn = [name[i] for i in keep]; art = {}; aid = np.array([art.setdefault(songkey(a), len(art)) for _, a in kn], dtype=np.int64)
    print(f"matrix {X.shape}, {X.nnz} entries ({time.time() - t0:.0f}s)", flush=True)
    ku_all = users[keep].astype(np.float64)
    nb = -np.ones((A, TOP), dtype=np.int32); sc = np.zeros((A, TOP), dtype=np.float32); CH = 300
    for s0 in range(0, A, CH):
        s1 = min(A, s0 + CH)
        S = (XnT[s0:s1] @ Xn).tocsr(); Co = (BT[s0:s1] @ Bc).tocsr(); S.sort_indices(); Co.sort_indices()
        assert np.array_equal(S.indptr, Co.indptr) and np.array_equal(S.indices, Co.indices)
        rows = np.repeat(np.arange(s1 - s0, dtype=np.int32), np.diff(S.indptr)); cols = S.indices
        v = S.data * (Co.data / (Co.data + SHRINK)) * np.power(norm[cols] / norm[rows + s0], 2 * ASYM - 1) / np.power(ku_all[cols] + 1.0, POP_PEN)
        v[(Co.data < MIN_SHARED) | (aid[cols] == aid[rows + s0])] = 0  # too few shared listeners, or the same lead artist (and itself)
        for r in range(s1 - s0):
            a, b = S.indptr[r], S.indptr[r + 1]
            if b - a == 0: continue
            vr, cr = v[a:b], cols[a:b]; k = min(TOP, b - a)
            top = np.argpartition(-vr, k - 1)[:k]; top = top[np.argsort(-vr[top])]; top = top[vr[top] > 0]
            nb[s0 + r, :len(top)] = cr[top]; sc[s0 + r, :len(top)] = vr[top]
        if (s0 // CH) % 50 == 0: print(f"  {s1}/{A} ({time.time() - t0:.0f}s)", flush=True)
    if TOP1_MEDIAN: has = sc[:, 0] > 0; c = TOP1_MEDIAN / float(np.median(sc[has, 0])); sc *= c; print(f"scores scaled by {c:.3f}", flush=True)
    os.makedirs(os.path.join(out, "k"), exist_ok=True); os.makedirs(os.path.join(out, "n"), exist_ok=True)
    shards = [dict() for _ in range(KEY_SHARDS)]; ku = users[keep]; inv = {i: k for k, i in idx.items()}
    for j in range(A):
        lst = " ".join(f"{b36(int(n))}:{int(round(float(s) * 100))}" for n, s in zip(nb[j], sc[j]) if n >= 0 and s >= .015)
        if lst: k = inv[keep[j]]; shards[shard(k, KEY_SHARDS)][k] = [int(ku[j]), lst, b36(j)]
    total = 0
    for i, d in enumerate(shards):
        txt = json.dumps(d, ensure_ascii=False, separators=(",", ":")); total += len(txt.encode("utf8"))
        open(os.path.join(out, "k", f"{i:03x}.json"), "w", encoding="utf8").write(txt)
    for f0 in range(0, A, NAMES_PER_FILE):
        txt = json.dumps([list(x) for x in kn[f0:f0 + NAMES_PER_FILE]], ensure_ascii=False, separators=(",", ":")); total += len(txt.encode("utf8"))
        open(os.path.join(out, "n", f"{f0 // NAMES_PER_FILE:03x}.json"), "w", encoding="utf8").write(txt)
    print(f"{sum(len(d) for d in shards)} songs with neighbours, {math.ceil(A / NAMES_PER_FILE)} name files, {total / 1e6:.1f} MB ({time.time() - t0:.0f}s)", flush=True)

if __name__ == "__main__": main(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
