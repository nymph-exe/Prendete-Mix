# Classic retrieval and repeated suggestions

This release changes which songs get a catalog lookup and how recently shown songs return. The baseline is [814cc24](https://github.com/nymph-exe/Prendete-Mix/commit/814cc24ff0d2acf39d2c43612f32157b15283148). The two trials below isolate different sources. Neither estimates an increase in listener satisfaction.

## Can a small local model improve the 28 song lookups?

Classic already collects ListenBrainz neighbors of each reference and manual pick. We kept that candidate set, the source weights and the 28-lookup limit. The [two-stage playlist continuation paper](https://www.cs.utoronto.ca/~mvolkovs/recsys2018_challenge.pdf) motivated a separate test of the order of the shortlist.

For a short request, reconstruct a unit vector for each distinct indexed seed from the existing 64-dimensional ListenBrainz model. Let `c` be the normalized sum of those vectors. For a neighbor with table score `s` and unit vector `v`, replace only its table contribution with `max(0.1s, s + max_score × dot(c, v))` before source normalization. Other sources keep their weights. Defer the fourth and subsequent lookups for one lead, then backfill from those rows when needed. The development sample favored a three-song cutoff for retaining both recall and artist variety. Scores here measure the combined change.

The original model takes 16,063,936 bytes. Two 256-entry residual codebooks and two bytes per song reduce this to 633,094 bytes, including the header. The new file is fetched once on demand, only for 2–12 references and manual picks with at least two indexed seeds. Data Saver, a late response, an invalid digest, missing web crypto or a version mismatch preserves the previous scoring. The blind assessment retains its independent baseline and full vectors.

### Evaluation

We used [Art of the Mix 2011](https://brianmcfee.net/data/aotm2011.html), described by Brian McFee and Gert Lanckriet in *Hypergraph Models of Playlist Dialects*, ISMIR 2011. These playlists date from 1998–2011, so this is evidence about continuation on older material. MIXER's vectors came from ListenBrainz and were not fit to the test playlists. Songs in the two catalogs may overlap.

Group by a hash of the supplied author name, falling back to mix ID for missing names. Use the first eligible list per key. One residue modulo three was for development (4,591 lists), the other two for evaluation (9,419). Deduplicate by the table's normalized title and first artist, drop marked versions, require at least ten tracks and at least two indexed seeds. Show the first 5–12 songs and hide the next five. Recall is the fraction of those five recovered, counting missing catalog coverage as a miss. The matching key distinguishes songs less precisely than recording IDs. Use the same sample, candidate pool and score normalization for both arms. Intervals are paired percentile intervals with 5,000 resamples of playlist keys.

| Measure | Before | After | 95% interval for the change |
|---|---:|---:|---:|
| nDCG at 20 | 0.008443 | 0.009341 | +0.000579 to +0.001209 |
| Recall at 20 | 1.181% | 1.334% | +0.093 to +0.210 percentage points |
| Recall at 28 | 1.501% | 1.697% | +0.130 to +0.263 percentage points |
| Distinct leads at 20 | 14.26 | 14.71 | +0.41 to +0.49 |
| Lookup slots used | 27.52 | 27.52 | 0 |

Recall at 28 rose about 13% relative to a low baseline. This does not predict a similar change in the final feed. In a length check on TidyTuesday playlists with ten hidden songs, recall at 28 changed from 4.89% to 5.54% at 40 seeds (186 lists), and from 4.00% to 3.71% at 60 (140 lists). Both intervals include zero. Keep the model off above 12 seeds. The length check reuses a public dataset from earlier experiments and is exploratory.

## How many different songs reach the listener over repeated rounds?

A skipped song stays out for four rounds and an unreviewed one for two. After that, the recording remains eligible. A temporary priority adjustment fades linearly over twenty rounds. Skips carry no taste, artist or genre penalty. A manual selection clears the pause. Only compact playlist-local identifiers and expiry rounds persist. Each rotation map is bounded at 4,096 keys. [Research on repeated exposure](https://arxiv.org/abs/2405.11764) motivated testing this behavior. The window length is a MIXER parameter.

The [public-playlist trial](continuation.md) supplies the same hidden tracks, playlist-level partitions and four masks per target. With `rotation` both arms use the deployed artist tie-breaking policy. Both exclude the previous two rounds. Only the new arm discounts returning tracks using the actual expiration logic. Each round represents 20 unreviewed suggestions. We compared 6, 12 and 20 rounds of gradual re-entry on 45 development targets. The respective distinct counts were 101.1, 105.2 and 106.2 against 80.7 previously. We selected 20 for the larger gain over many rounds in the fixed-catalog regression.

| Six rounds of 20 | Before | After | Paired 95% interval for the change |
|---|---:|---:|---:|
| Distinct songs, 104 test playlists | 79.70 | 106.08 | +24.87 to +27.83 |
| Distinct songs, 138 reverse-split playlists | 78.91 | 105.13 | +24.90 to +27.52 |
| Hidden songs recovered at least once, test | 0.781% | 1.118% | +0.108 to +0.709 percentage points |
| Hidden songs recovered at least once, reverse | 1.821% | 2.111% | +0.154 to +0.444 percentage points |

All four arms returned 20 songs per round. First rounds were unchanged. The tradeoff was lower repeated-hit credit on the reverse split. Mean per-round recall went from 0.530% to 0.474% and nDCG from 0.00533 to 0.00470. On the main split, the per-round changes were inconclusive. We prioritize finding more distinct hidden tracks over the session. This proxy uses file order and genre neighbors, with no listener judgments or live provider rankings.

A separate synthetic stress test runs Classic with 230 manual picks, fixed catalogs and ten suggestions per round. With the same random draw fixed at 0.41 and every song skipped, the first five rounds both produced 50 distinct songs. Over 20 rounds the count rose from 75 to 192 of 200. This is a regression test for cycling under repeated inputs. Real catalogs can run out of suitable songs.

## Other checks

- A partial perfect sound match now receives a positive bonus proportional to measured coverage. Unknown traits contribute no extra positive evidence. Measured conflicts and hard exclusions keep their existing checks.
- The lookup queue advances by the number of song-level candidates it can inspect per group. An empty or incompatible Deezer song hit can use a bounded Apple Music fallback. Both results must match the requested title, lead and version class.
- The next measure of intent fit should come from blinded, song-level judgments, including mixed-language and low-coverage requests. Neither offline benchmark measures how the music feels to a particular listener.

## Reproduce from the repository root

Use Node 24 and Python 3. Download the unmodified AOTM archive above and [TidyTuesday spotify_songs.csv](https://github.com/rfordatascience/tidytuesday/tree/main/data/2020/2020-01-21) to `/tmp`. The converters verify the source files. Keep generated playlists outside the repository.

```sh
python3 dev/eval/aotm.py /tmp/aotm2011_playlists.json.gz > /tmp/art.jsonl
PART=dev node dev/eval/shortlist.cjs /tmp/art.jsonl
PART=test node dev/eval/shortlist.cjs /tmp/art.jsonl
python3 dev/eval/playlists.py /tmp/spotify_songs.csv > /tmp/tidy.json
DATA=tidy N=40 PART=test node dev/eval/shortlist.cjs /tmp/tidy.json
DATA=tidy N=60 PART=test node dev/eval/shortlist.cjs /tmp/tidy.json
node dev/eval/continuation.cjs /tmp/tidy.json dev rotation
node dev/eval/continuation.cjs /tmp/tidy.json test rotation
node dev/eval/continuation.cjs /tmp/tidy.json reverse rotation
node dev/tests/context.test.js
node dev/tests/rotation.test.js
```

Both evaluators print means before and after, the paired difference and its 95% interval. To rebuild the compact model, run `python3 dev/tools/compact.py` with NumPy (2.3.5 used here). Floating-point libraries can affect quantization. If the digest changes, verify the table order and rerun the trials before changing the pinned digest in `app/context.js`.
