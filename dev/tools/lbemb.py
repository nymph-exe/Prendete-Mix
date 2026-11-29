"""Song embedding for the blind assessment (an opt-in research mode in the app), from the same ListenBrainz data (CC0) as the song table.

A 64-dimension SVD of the listener x song matrix that dev/tools/lbsongs.py builds (each listener's songs weighted by place,
1/log2(place+1), the listener's list scaled to length 1, then each song's column scaled to length 1). A song's vector is its row of
V*S, scaled to length 1, so the dot product of two vectors is their cosine. This is the "svd" embedding the Nov 2026 benchmarks
tested (randomized SVD, 6 iterations, seed 7).

Song ids are the song table's own (most listeners first, as in data/songs/n/), so the table and the embedding name songs alike; build
both from the same input. Output (data/emb/):
  NNN.bin    16,384 songs per file, 64 signed bytes per song (the vector scaled so its largest part is 127, rounded; only its
             direction matters), song id = NNN * 16384 + row
  meta.json  dimensions, songs, files, and fingerprints of the song order ("order2": 1,000 names at the start, middle and end,
             "title|artist" per line, as in data/songs/n/) that the app checks against the table
Run: python3 dev/tools/lbemb.py recordings.tsv data/emb artists.tsv
(To refresh only the fingerprints for an existing build: python3 dev/tools/lbemb.py --meta data/emb data/songs)
"""
import sys, os, json, time, hashlib
import numpy as np, scipy.sparse as sp
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lbsongs

DIMS = 64
PER_FILE = 16384

def order_sample(n):  # as orderSample in app/assess.js: 1,000 names at the start, the middle and the end
    k, mid = min(1000, n), n // 2
    return list(range(k)) + list(range(mid, min(n, mid + k))) + list(range(max(0, n - k), n))
def order2(names):  # the app checks this against the song table's names before using the embedding
    return hashlib.sha256("\n".join(names[i][0] + "|" + names[i][1] for i in order_sample(len(names))).encode("utf8")).hexdigest()[:16]

def main(src, out, artists=None):
    X, idx, users, name, keep, A, t0 = lbsongs.build_matrix(src, artists)
    norm = np.sqrt(np.asarray(X.multiply(X).sum(0)).ravel()) + 1e-9; Xn = (X @ sp.diags((1 / norm).astype(np.float32))).tocsr()
    print(f"matrix {X.shape} ({time.time() - t0:.0f}s)", flush=True)
    from sklearn.utils.extmath import randomized_svd
    U, Sg, VT = randomized_svd(Xn, DIMS, n_iter=6, random_state=7)
    V = (VT.T * Sg).astype(np.float32); V /= np.linalg.norm(V, axis=1, keepdims=True) + 1e-9
    print(f"svd {V.shape} ({time.time() - t0:.0f}s)", flush=True)
    # each song's vector stretched to fill the byte range before rounding (a cosine doesn't change when one vector is scaled)
    Q = np.clip(np.round(V / (np.abs(V).max(axis=1, keepdims=True) + 1e-12) * 127), -127, 127).astype(np.int8)
    # how much rounding to bytes changes the closest songs (cosine to random songs, top 50)
    r = np.random.default_rng(3); probe = r.choice(A, 200, replace=False); Vq = Q.astype(np.float32); Vq /= np.linalg.norm(Vq, axis=1, keepdims=True) + 1e-9; ov = []
    for p in probe:
        a = np.argpartition(-(V @ V[p]), 51)[:51]; b = np.argpartition(-(Vq @ Vq[p]), 51)[:51]; ov.append(len(set(a) & set(b)) / 51)
    print(f"top-50 overlap after rounding to bytes: mean {np.mean(ov):.3f}, min {np.min(ov):.3f}", flush=True)
    os.makedirs(out, exist_ok=True)
    for f0 in range(0, A, PER_FILE):
        open(os.path.join(out, f"{f0 // PER_FILE:03x}.bin"), "wb").write(Q[f0:f0 + PER_FILE].tobytes())
    fp = hashlib.sha256("\n".join(t + "|" + a for t, a in (name[keep[j]] for j in range(min(2000, A)))).encode("utf8")).hexdigest()[:16]
    fp2 = order2([name[keep[j]] for j in range(A)])
    json.dump({"v": 1, "dims": DIMS, "songs": int(A), "perFile": PER_FILE, "scale": "row", "files": -(-A // PER_FILE), "order": fp, "order2": fp2,
               "source": "ListenBrainz statistics dump (CC0), all-time top recordings", "built": time.strftime("%Y-%m-%d")},
              open(os.path.join(out, "meta.json"), "w"))
    print(f"{A} songs, {-(-A // PER_FILE)} files, {Q.nbytes / 1e6:.1f} MB, order {fp} ({time.time() - t0:.0f}s)", flush=True)

def refresh_meta(emb, songs):
    names = []
    for f in sorted(os.listdir(os.path.join(songs, "n"))): names += json.load(open(os.path.join(songs, "n", f), encoding="utf8"))
    m = json.load(open(os.path.join(emb, "meta.json")))
    if m["songs"] != len(names): raise SystemExit(f"the embedding has {m['songs']} songs, the table {len(names)}: rebuild both")
    m["order2"] = order2(names); json.dump(m, open(os.path.join(emb, "meta.json"), "w")); print("order2", m["order2"])

if __name__ == "__main__":
    if sys.argv[1] == "--meta": refresh_meta(sys.argv[2], sys.argv[3])
    else: main(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
