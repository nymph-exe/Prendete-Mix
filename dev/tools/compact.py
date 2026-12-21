"""Compress MIXER's CC0 ListenBrainz vectors for optional Classic reranking.

From the repository root run python3 dev/tools/compact.py. Requires NumPy.
Each song stores two byte indices. The second codebook approximates the
residual after the first pass. Only the base vectors are used to fit them.
"""
import hashlib
import json
import os
import struct
from pathlib import Path

os.environ["OPENBLAS_NUM_THREADS"] = "1"
import numpy as np

root = Path(__file__).resolve().parents[2] / "data/emb"


def quantize(x, rng):
    centres = x[rng.choice(len(x), 256, replace=False)].copy()
    for step in range(14):
        norm = np.sum(centres**2, axis=1)
        ids = np.concatenate([
            np.argmin(norm - 2 * part @ centres.T, axis=1)
            for part in np.array_split(x, 64)
        ])
        counts = np.bincount(ids, minlength=256)
        for d, column in enumerate(x.T):
            centres[:, d] = np.bincount(ids, column, minlength=256) / np.maximum(1, counts)
    return centres, ids.astype("u1")


def main():
    meta = json.loads((root / "meta.json").read_text())
    n, d = meta["songs"], meta["dims"]
    rows = np.concatenate([np.fromfile(root / f"{i:03x}.bin", dtype="i1")
                           for i in range(meta["files"])]).reshape(n, d).astype("f4")
    names = [item for f in sorted((root.parent / "songs/n").glob("*.json"))
             for item in json.loads(f.read_text(encoding="utf8"))]
    sample = names[:1000] + names[n // 2:n // 2 + 1000] + names[-1000:]
    order = hashlib.sha256("\n".join(t + "|" + a for t, a in sample).encode()).hexdigest()[:16]
    if (len(names), order, d) != (n, meta["order2"], 64):
        raise ValueError("Unexpected song order or dimensions")
    rows /= np.maximum(np.linalg.norm(rows, axis=1, keepdims=True), 1e-9)
    rng = np.random.default_rng(42)
    first, a = quantize(rows, rng)
    second, b = quantize(rows - first[a], rng)
    with (root / "compact.bin").open("wb") as out:
        out.write(struct.pack("<4sI16s", b"MXC1", n, order.encode()))
        np.vstack([first, second]).astype("<f4").tofile(out)
        np.column_stack([a, b]).tofile(out)


if __name__ == "__main__":
    main()
