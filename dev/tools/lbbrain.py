"""Song brain, part 1: a 64-number vector per song in the built-in song table, from ListenBrainz listening data (CC0).

Songs the same listeners keep among their favourites end up close together: the listener x song matrix of lbsongs.py (place
weights, each listener's list scaled to the same total, each song scaled to unit length) is reduced to its 64 strongest patterns
(randomized SVD) and each song's row is scaled to unit length. Vectors use the table's song ids (most-listened first), so the app
reads them next to the names: data/songs/v/NNN.bin, 1024 songs per file, 64 signed bytes each (x127).

--eval holds out one listener in ten before anything is built, gives each method the first k of a held-out listener's favourites and
counts how many of the rest it finds among 50 picks by other artists:
  table  the 40 nearest songs by other artists of each given song (as data/songs), summed
  brain  the same candidates, ordered by closeness to the given songs' combined vector (each given song weighted by how close it is
         to the others, so one odd song doesn't steer)
  both   table + brain
Result (Nov 2026, 600 held-out listeners, new-artist recall@50): 64 numbers: table .0454 / .0541 (3 / 10 given songs), table + brain
.0470 / .0535; 128 numbers: table + brain .0475 / .0559. About 4% better at best, for 16–32 MB more to download, and reordering by the
vectors alone was worse than the table; so the app doesn't ship them. Kept to try other ways of learning the vectors.
Run: python3 dev/tools/lbbrain.py recordings.tsv data/songs artists.tsv [--eval]   (DIM=128 for 128 numbers)
"""
import sys, os, math, time, numpy as np, scipy.sparse as sp
from sklearn.utils.extmath import randomized_svd
sys.path.insert(0, os.path.dirname(__file__)); import lbsongs as L

DIM = int(os.environ.get("DIM", 64))

def build(src, artists, hold=None):
    t0 = time.time(); L.load_artists(artists); idx, users, name = {}, [], []
    for row in L.lists(src):
        for k, t, a, _ in row:
            i = idx.get(k)
            if i is None: i = idx[k] = len(users); users.append(0); name.append((t, a))
            users[i] += 1
    users = np.array(users); keep = np.where(users >= L.MIN_USERS)[0]; keep = keep[np.argsort(-users[keep], kind="stable")]
    col = -np.ones(len(users), dtype=np.int64); col[keep] = np.arange(len(keep)); A = len(keep)
    ri, ci, w, lists_test, nrow, u = [], [], [], [], 0, -1
    for row in L.lists(src):
        u += 1; r = [(col[idx[k]], 1 / math.log2(pl + 2)) for k, _, _, pl in row if col[idx[k]] >= 0]
        if not r: continue
        if hold is not None and u % 10 == hold: lists_test.append([j for j, _ in r]); continue
        nrm = math.sqrt(sum(v * v for _, v in r))
        for j, v in r: ri.append(nrow); ci.append(j); w.append(v / nrm)
        nrow += 1
    X = sp.csr_matrix((np.array(w, dtype=np.float32), (np.array(ri, dtype=np.int32), np.array(ci, dtype=np.int32))), shape=(nrow, A))
    norm = np.sqrt(np.asarray(X.multiply(X).sum(0)).ravel()) + 1e-9; Xn = (X @ sp.diags(1 / norm)).tocsr().astype(np.float32)
    aid = np.array([hash(L.simkey(name[i][1])) for i in keep])
    print(f"{nrow} listeners, {A} songs ({time.time() - t0:.0f}s)", flush=True)
    U, S, VT = randomized_svd(Xn, DIM, n_iter=6, random_state=7)
    V = (VT.T * S).astype(np.float32); V /= np.linalg.norm(V, axis=1, keepdims=True) + 1e-9
    print(f"vectors {V.shape} ({time.time() - t0:.0f}s)", flush=True)
    return dict(V=V, Xn=Xn, X=X, aid=aid, keep=keep, names=[name[i] for i in keep], tests=lists_test, A=A)

def neighbours(Xn, Xc, Bc, n_t, s, aid, top=40, shrink=10):  # as lbsongs.py, for one song, on the fly
    ps = Xc.indices[Xc.indptr[s]:Xc.indptr[s + 1]]
    sim = np.asarray(Xn[ps].T @ Xc.data[Xc.indptr[s]:Xc.indptr[s + 1]]).ravel()  # cosine (columns are unit length)
    co = np.bincount(Bc[ps].indices, minlength=Xn.shape[1]).astype(np.float32)
    sim = sim * co / (co + shrink); sim[(co < 3) | (aid == aid[s])] = 0
    nb = np.argpartition(-sim, top)[:top]; nb = nb[sim[nb] > 0]; return nb, sim[nb]

def evaluate(m):
    V, Xn, aid = m["V"], m["Xn"], m["aid"]; Xc = Xn.tocsc(); B = Xn.copy(); B.data[:] = 1; Bc = B.tocsr()
    rng = np.random.default_rng(3); tests = [t for t in m["tests"] if len(t) >= 40]; tests = [tests[i] for i in rng.choice(len(tests), min(600, len(tests)), replace=False)]
    res = {}
    for k in (1, 3, 10):
        acc = {n: [] for n in ("table", "brain", "brain plain", "both", "both .25", "both .5")}
        for lst in tests:
            seeds, hidden = lst[:k], lst[k:]; sa = set(aid[s] for s in seeds); H = set(h for h in hidden if aid[h] not in sa)
            if not H: continue
            cand = {}
            for s in seeds:
                nb, sc = neighbours(Xn, Xc, Bc, None, s, aid)
                for j, x in zip(nb, sc): cand[j] = cand.get(j, 0) + x
            for s in seeds: cand.pop(s, None)
            if not cand: [acc[n].append(0) for n in acc]; continue
            ids = np.array(list(cand)); tab = np.array([cand[i] for i in ids])
            Vs = V[seeds]; cen0 = Vs.sum(0)
            if k > 1: G = Vs @ Vs.T; c = (G.sum(1) - 1) / (k - 1); wts = np.exp(c / .1); wts /= wts.sum(); cen = (Vs * wts[:, None]).sum(0)
            else: cen = cen0
            br, br0 = V[ids] @ (cen / np.linalg.norm(cen)), V[ids] @ (cen0 / np.linalg.norm(cen0))
            for n, sc in (("table", tab), ("brain", br), ("brain plain", br0), ("both", tab / tab.max() + br0), ("both .25", tab / tab.max() + .25 * br0), ("both .5", tab / tab.max() + .5 * br0)):
                top = ids[np.argsort(-sc)[:50]]; acc[n].append(len(H & set(top.tolist())) / len(H))
        res[k] = {n: float(np.mean(v)) for n, v in acc.items()}
        print(f"k={k}: " + "  ".join(f"{n} {v:.4f}" for n, v in res[k].items()), flush=True)
    return res

def write(m, out):
    os.makedirs(os.path.join(out, "v"), exist_ok=True); q = np.clip(np.round(m["V"] * 127), -127, 127).astype(np.int8)
    for f0 in range(0, m["A"], L.NAMES_PER_FILE): q[f0:f0 + L.NAMES_PER_FILE].tofile(os.path.join(out, "v", f"{f0 // L.NAMES_PER_FILE:03x}.bin"))
    print(f"{m['A']} vectors written, {q.nbytes / 1e6:.1f} MB", flush=True)

if __name__ == "__main__":
    src, out, artists = sys.argv[1], sys.argv[2], sys.argv[3]
    if "--eval" in sys.argv: evaluate(build(src, artists, hold=3))
    else: write(build(src, artists), out)
