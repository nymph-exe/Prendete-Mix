# Classic and repeated suggestions on long playlists

The change targets one place in Classic. When public playlists give several candidates exactly the same score, their old order depended on which playlist came back first in the search results. For more than 40 manually approved songs, from round four onward, the source changes where it starts within each tie and gives each lead artist one turn before repeating a lead. The 40-candidate limit, stronger votes, cross-source weights, exclusion rules and skip pauses remain unchanged. There are no new requests.

## Question and method

Can an equally scored set supply more distinct songs over six rounds? We used the hidden-track approach in [Chen et al., RecSys 2018](https://www.cp.jku.at/people/schedl/Research/Publications/pdf/chen_recsys_2018.pdf) and the playlist-neighbor approach discussed by [Ludewig et al.](https://web-ainf.aau.at/pub/jannach/files/Workshop_RecSys_Challenge_2018.pdf). These results measure a single retrieval source. They cannot establish a change in listener satisfaction or the final multi-source feed.

- The [TidyTuesday January 2020 snapshot](https://github.com/rfordatascience/tidytuesday/tree/main/data/2020/2020-01-21) has 32,833 rows and 471 playlist IDs. The experiment uses playlist membership and metadata only. No user library or private playlist is involved.
- Group by playlist ID and deduplicate tracks by ID. Partition by the first 32 bits of SHA-256 of the playlist ID modulo 20. Folds 0–9 supply reference lists. Folds 10–12 supply development targets and folds 13–19 supply comparison targets. In the reverse run, folds 0–9 become targets for the first time and 10–19 supply references. Each comparison keeps reference and target IDs disjoint. The reverse run reuses the same corpus.
- Require more than 60 unique tracks per target. Hide the last 20 in file order and, in three separate trials, 20 tracks sampled by deterministic hashes. Keep the remaining 41–80 in their original order. Use up to 30 other playlists in the same genre, matching subgenre first, excluding normalized title matches. This approximates search. The dataset has no Deezer search positions, artist IDs, actual skip events or complete approval history.
- Compare the release at [603a214](https://github.com/nymph-exe/Prendete-Mix/commit/603a21432ee01d72b7e42c7ca2b3a2f75f8aaf92) with the new tie order, using the same Classic seed sampler and vote formula. Simulate a 20-song queue with two rounds off for waiting songs. A song counts as recovered only for the exact hidden track ID. Distinct songs use normalized title and artist. Each target contributes equally after averaging its four masks. Uncertainty uses 10,000 paired bootstrap samples of targets.

## Results

The initial 45-target development comparison gave no convincing gain from changing the overlap weights or expanding the 40-song sample. A familiar-artist boost reduced artist variety. An earlier tie rotation increased variety, but lowered first-round recovery in the 104-target comparison. We then delayed it to round four. The first three rounds now use exactly the existing order. The 104-target results below reflect this refinement, so they are exploratory.

| Targets | Distinct songs per 120 slots | Paired gain, 95% interval | Distinct artists per 20 | Mean nDCG@20 | Mean recall@20 |
|---|---:|---:|---:|---:|---:|
| Development, 45 | 67.57 → 80.72 | +13.15 [9.30, 17.18] | 16.99 → 17.58 | .003384 → .003068 | .002870 → .002546 |
| Comparison, 104 | 70.45 → 79.70 | +9.25 [7.23, 11.43] | 16.76 → 17.34 | .001990 → .001898 | .002083 → .001963 |
| Reverse, 138 | 69.44 → 78.91 | +9.47 [7.87, 11.07] | 16.49 → 17.08 | .005319 → .005327 | .005359 → .005299 |

The evidence supports fewer repeated suggestions from this source. Hidden-track hits were rare. In the reverse run the interval for the nDCG change was [−.000202, +.000214], and recall per round fell by .000060. Unique hidden-track recall across all six rounds went from .017844 to .018207. The 41–60 approval subgroup lost .000347 mean recall per round. Treat relevance as unresolved. A separate offline 230-song stress test covers capacity, skips and duplicate filtering. It provides no relevance estimate.

## Reproduction

Run these commands at the repository root with the original CSV at the indicated path. The Python converter verifies its Git blob ID. The output stays outside the app.

```sh
python3 dev/eval/playlists.py /path/to/spotify_songs.csv > /tmp/mixer-lists.json
for split in dev test reverse
do
  node dev/eval/continuation.cjs /tmp/mixer-lists.json "$split"
done
node dev/tests/crowd.test.js
node dev/tests/rotation.test.js
```

Each block shows the full split or one of the 41–60 and 61–80 approval groups. Columns give the release mean, candidate mean, difference, and lower and upper paired interval bounds. The 120-slot count covers six rounds. The first-round metrics guard against an unintended change before rotation begins.
