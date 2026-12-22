# The MIXER discovery catalog

Classic asks for up to 12 normalized song keys together. The Worker selects the matching ListenBrainz rows and resolves their numeric neighbors to names in D1. The client checks the table version, song order fingerprint, keys, IDs and scores. A network error, an invalid response or a 3.5-second timeout sends lookups back to the static files. The browser gives the database two minutes to recover and keeps up to 256 results in memory. The Deezer relay has its own recovery timer. Blind assessment always uses the original table.

## Evidence and limits

The December 2026 snapshot uses the repository's existing ListenBrainz data and 64-dimensional listener vectors. Its 250,999 names include 224,212 songs with direct lists totaling 4,673,707 links. Those direct lists are unchanged. The identifiers are local song numbers. Several releases may share a key. They are unsuitable as recording or streaming-service IDs.

For a missing direct list, the offline job searches the full signed-byte vectors for candidates with direct evidence. It takes at most eight different leads among the nearest 80 results at cosine similarity ≥0.85. It drops the seed artist, ambiguous keys and marked alternate versions. Of 26,786 eligible missing seeds, 16,926 qualified for 97,278 additional suggestions. The other seeds continue to use the rest of Classic's sources. This expands coverage within the snapshot. The embeddings describe listener patterns, with no acoustic or lyrical claims.

Classic gives this source a provisional weight of 0.075 against 0.4 for the direct table. A vector alone cannot waive the style check. Its co-listening bonus is capped at one quarter, and the suggestion names similar listening patterns. The threshold, weight and cap are conservative starting choices. The normal catalog verification, avoidance rules, cooldowns and 28-song lookup budget remain in force.

As a consistency check, hide the direct list for 1,500 deterministic samples with ten listeners. For 1,345 seeds a candidate cleared the threshold. For 526 at least one suggestion reproduced a direct link. Both representations use the same listening data, so these numbers cannot establish listener satisfaction or performance on independent playlists.

A cold comparison used Freak, 34+35, Mayores, HUMBLE., Not Like Us, 7 rings, Cover Me Up, Tití Me Preguntó, 夜に駆ける, Viva la Vida, Fast Car and Lose Yourself. All 457 returned pairs matched the static IDs, titles, artists, scores and positions. The batch was 18,273 bytes of JSON. The corresponding 12 key files and 75 distinct name files totaled 3,367,869 bytes before compression. Caching, transfer compression and network conditions affect actual savings.

## Current releases and privacy

Every two hours a scheduled handler fetches one page of [public ListenBrainz sitewide statistics](https://api.listenbrainz.org/1/stats/sitewide/recordings?range=this_week&count=100). Ten slots walk this week's first thousand entries, then two slots refresh last week's and this month's leaders. The chart may change during the sweep. The cache holds public titles, credits, MusicBrainz recording IDs and source timestamps. The last daily slot removes observations older than 180 days after a successful nonempty response. A failed page leaves the cache intact.

If the live resolver fails or takes over 4.2 seconds, up to six seeds can use a chart hint for similar-recording discovery. Only an exact normalized full title and credit with one observed recording ID can yield a hint. Chart presence alone gives no ranking bonus. Hints never populate the track's saved identity, audio measurements or Spotify transfer choices.

The new endpoints receive a table version and truncated SHA-256 keys. Common song keys can be recognized by comparison with the catalog. Treat them as pseudonymous. No playlist ID, raw playlist, user rating, Spotify token or model key is needed. The earlier Deezer search route still receives public search paths. Public requests cannot write to D1. The allowlist limits browser access and provides no authentication. The server caps input length, batch size and query shape.

## Operations

- [Health](https://prendete-mix.nymph-mixer.workers.dev/health) checks the relay. [Catalog status](https://prendete-mix.nymph-mixer.workers.dev/catalog/status) checks D1, snapshot identity and the latest successful scheduled page.
- Run `node dev/tests/run.js HEAD` with Node 24. The cloud catalog tests use a disposable in-memory SQLite database. Browser checks use Playwright and Chromium.
- The deployment directory is `worker/`. Run `npx wrangler deploy --dry-run` there before deploying. Keep the production binding and cron in sync with `worker/wrangler.toml`. A public D1 database ID identifies a binding and grants no access.
- To disable cloud lookups in an emergency, clear the `mixer-relay` meta value and publish the page. That also disables the Deezer relay. The app retains direct lookups and the static song table.
- The snapshot loader is separate from routine Worker builds. Use a fresh database for each replacement, run `worker/schema.sql` there, load it, verify sample queries, then switch the binding. Preserve the previous database for rollback. A new song order also requires updating the Worker, browser and offline version checks together.

## Rebuild this snapshot

Run from the repository root using Node 24, Python 3 and NumPy. Choose empty output directories outside the repository. The optional diagnostic collects no user activity.

```sh
node dev/tools/catalog-pack.mjs /tmp/mixer-base
python3 dev/tools/catalog-related.py /tmp/mixer-base /tmp/mixer-check.jsonl --check
python3 dev/tools/catalog-related.py /tmp/mixer-base /tmp/mixer-related.jsonl
node dev/tools/catalog-pack.mjs /tmp/mixer-expanded /tmp/mixer-related.jsonl
node dev/tools/catalog-load.mjs /tmp/mixer-expanded
```

For a real import set CLOUDFLARE_ACCOUNT_ID, D1_DATABASE_ID and CLOUDFLARE_API_TOKEN in the operator's environment with access to the intended D1 database. Append `--apply` to the final command. The import is resumable until the snapshot is marked ready. It refuses conflicting rows. Do not put credentials in source control. The optional `dev/tools/catalog-recent.mjs` converts downloaded sitewide chart responses into a parameterized D1 request for initial seeding. The scheduled reader works without that step.

The Worker uses D1 and the existing GitHub Pages files. No paid object store, hosted embedding service, private listening history or Million Playlist Dataset is required for this build.

## Check the scheduled handler under the Worker runtime

The Node tests cover SQL and matching rules. Exercise the built service in the Worker runtime as well, since supported fetch options depend on the compatibility date. With Wrangler 4.176.2 and Miniflare 5.20261217.1 installed locally, run the following from the repository root. Set `MINIFLARE` to the absolute path of that package if installed outside the checkout.

```sh
(cd worker && npx wrangler deploy --dry-run --outdir /tmp/mixer-worker)
node dev/tests/worker-runtime.mjs /tmp/mixer-worker/service.js
```

This check stubs the aggregate chart response, runs the scheduled handler twice and checks the stored row count and refresh marker in an isolated D1 database. The chart request handles redirects manually and rejects any response outside the success range.
