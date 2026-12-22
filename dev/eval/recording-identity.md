# Which recording reaches Classic and Spotify?

## A reproducible catalog collision

On December 21, 2026 the [ReccoBeats track search](https://api.reccobeats.com/v1/track?ids=USUG12400910) and [audio search](https://api.reccobeats.com/v1/audio-features?ids=USUG12400910) both returned two rows for `USUG12400910`. [Deezer](https://api.deezer.com/track/isrc:USUG12400910) returned the 274-second Kendrick Lamar recording.

| Track in the response | Seconds | Tempo | Popularity | Spotify track ID |
|---|---:|---:|---:|---|
| Not Like Us · Kendrick Lamar | 274.192 | 101.061 | 87 | [6AI3ezQ4o3HUoP6Dhudph3](https://open.spotify.com/track/6AI3ezQ4o3HUoP6Dhudph3) |
| not like cheddar · Bellamy ranger, Aiden Smith | 48.018 | 69.471 | 27 | [3DuwWefONx2FEgFafeHObv](https://open.spotify.com/track/3DuwWefONx2FEgFafeHObv) |

Replaying the responses against [6627d9e](https://github.com/nymph-exe/Prendete-Mix/commit/6627d9e826def3ff66a5de51b5b804d302e7dd37) showed how the last response row overwrote the first one's link, measurements and popularity. That build already checked the link again during Spotify transfer, but Classic still saw the other track's audio. The replay identifies a concrete path for this mix-up. There are no logs from the original user transfer.

MIXER now keeps the releases separate, pairs audio and metadata by provider ID or Spotify URL, and refuses conflicting joins. It checks title, edition, artist credits and time against the requested song before choosing among releases. A known verified link wins, then available audio, matching title, nearest duration and popularity. The direct Spotify transfer checks its own service response even after this step. Old unverified catalog measurements are discarded on load, while locally estimated preview measurements survive.

## Release recovery trial

Given a Deezer song, can the catalog lookup recover the exact Spotify release ID sampled from a public playlist? This is a strict proxy. Multiple releases can legitimately carry the same recording. An unmatched candidate here can still be found by the independent Spotify search or selected in review. The trial measures neither the success rate of authorized playlist writes nor parity with a commercial importer.

| Measure | Development | Independent check |
|---|---:|---:|
| Starting public playlist IDs | 240 | 240 |
| Distinct eligible recording codes | 145 | 137 |
| Codes also resolved on Deezer | 142 | 132 |
| Codes with multiple ReccoBeats rows | 87 | 80 |
| Exact source ID, last row | 73 / 142 | 75 / 132 |
| Exact source ID, revised selection | 107 / 142 | 100 / 132 |
| Gained / lost exact IDs | 45 / 11 | 35 / 10 |
| No safe automatic selection | 5 | 6 |
| Results altered by reversing both responses, revised selection | 0 | 0 |

On the independent set, exact release recovery increased from 56.8% to 75.8%. The paired difference was +18.9 percentage points, with a percentile interval of +9.8 to +28.0 points from 10,000 paired resamples by code. This interval describes sampling variation within the available catalog. Missing catalogs, regional restrictions and future changes in provider data can affect the result. The six unresolved cases include differing artist names, transliteration and version labels. These are reasons to offer a review choice.

### Reproduction

1. Use the unmodified [TidyTuesday January 2020 playlist CSV](https://github.com/rfordatascience/tidytuesday/tree/main/data/2020/2020-01-21), Git blob `ee61502c75c7e9a3c68ecf689a9604c834d02139`. Sort rows by SHA-256 of `mixer-import-1/` followed by `track_id`, ignoring duplicate IDs and missing titles or artists. Take 80 each from three categories in priority order. First use titles containing the whole words `feat`, `ft`, `featuring` or `with`, case insensitive. Next take remaining titles containing ` - `, `(` or `[`. Then take plain titles.
2. Query the ReccoBeats track endpoint with those IDs in groups of 40. Keep unique 12-character uppercase alphanumeric ISRCs whose returned Spotify IDs are in the sample. Resolve each code on Deezer and require that Deezer return that same code. Repeat with `mixer-import-2/` after fixing the selection rules, excluding the first sample's IDs and recording codes.
3. Request the track and audio rows by code in groups of 40. Replay the identical responses on both builds. Compare the baseline `map.get(code).sp` with `map.forTrack(Catalog.Deezer.parse(row))?.sp`. Count a match when the chosen URL contains a starting release ID for that code. Keep unassigned songs in the denominator. Reverse each response array and run again. Provider catalogs can change.
4. Run `node dev/tests/recording-identity.test.js` for the deterministic collision, cache migration, wrong-row, missing metadata and simulated Save and Update checks. Run `node dev/tests/health.test.js` to check how concurrent runs and delayed replies affect Deezer availability. Both tests run offline.
