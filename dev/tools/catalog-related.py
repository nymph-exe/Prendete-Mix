"""Cosine candidates for missing song rows only. No model training or user data.
Run after catalog-pack.mjs with the pack directory and a JSONL output path.
Use --check for a deterministic diagnostic on low-listener seeds with known edges.
"""
import argparse
import json
from pathlib import Path

import numpy as np

DATA = Path(__file__).resolve().parents[2] / 'data'
FLOOR = .85
TOP = 8


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pack', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()

    def read(name):
        return json.loads((args.pack / (name + '.json')).read_text())

    artists = read('artists')
    candidates = np.array(read('eligible'))
    seeds = read('missing')
    truth = {}
    if args.check:
        # Same listener floor as many of the unindexed songs. The training data
        # overlap, so this is a consistency check, not an independent trial.
        for path in sorted((DATA / 'songs/k').glob('*.json')):
            for count, edges, key in json.loads(path.read_text()).values():
                if count == 10:
                    truth[int(key, 36)] = {int(x.split(':')[0], 36) for x in edges.split()}
        seeds = np.random.default_rng(742).choice(sorted(truth), 1500, replace=False).tolist()

    rows = np.concatenate([np.fromfile(f, dtype='i1').reshape(-1,64)
                           for f in sorted((DATA / 'emb').glob('???.bin'))]).astype('f')
    assert len(rows) == len(artists) == read('state')['songs']
    rows /= np.maximum(1, np.linalg.norm(rows, axis=1))[:, None]
    corpus = rows[candidates].T
    kept, found, links = 0, 0, 0
    with args.output.open('x') as out:
        for start in range(0, len(seeds), 128):
            block = seeds[start:start+128]
            scores = rows[block] @ corpus
            for i, score in zip(block, scores):
                best = np.argpartition(score, -80)[-80:]
                by_artist, pairs = set(), []
                for j in best[np.lexsort((candidates[best], -score[best]))]:
                    if score[j] < FLOOR:
                        break
                    n = int(candidates[j])
                    if not artists[n] or artists[n] == artists[i] or artists[n] in by_artist:
                        continue
                    pairs.append([n, min(100, round(float(score[j])*100))])
                    by_artist.add(artists[n])
                    if len(pairs) == TOP:
                        break
                if not pairs:
                    continue
                kept += 1
                links += len(pairs)
                if args.check and truth[i].intersection(n for n, _ in pairs):
                    found += 1
                print(json.dumps([i, pairs], separators=(',', ':')), file=out)
    print('seeds', len(seeds), 'with candidates', kept, 'links', links)
    if args.check:
        print('seeds with at least one direct link recovered', found)


if __name__ == '__main__':
    main()
