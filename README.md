<p align="center">
  <img src=".github/readme/banner.svg" alt="MIXER. Give it a few songs or a few words. It finds the rest." width="100%">
</p>

<p align="center">
  <a href="https://nymph-exe.github.io/Prendete-Mix/"><img src=".github/readme/open.svg" alt="Open MIXER" height="52"></a>
</p>

<p align="center">
  A playlist maker that lives in your browser.<br>
  Start from songs you love, a few artists, or a line like <i>“something to dance to, nothing after 2010”</i>.<br>
  MIXER suggests songs one at a time. Keep what fits, reject what doesn't, and it learns from both.
</p>

<br>

<img src=".github/readme/flow.svg" alt="Start from songs, artists or words. MIXER listens to each song and checks its sound, lyrics and style. You keep or reject, and it learns." width="100%">

<img src=".github/readme/screens.jpg" alt="Two phone screens: a playlist called Night drive, and a suggested song with its reason and Reject, Skip and Approve buttons" width="100%">

<table>
<tr>
<td width="50%" valign="top">

**Song by song, not artist by artist**<br>
Each suggestion is compared with the songs you started from: how it sounds, what it's about, and its style.

</td>
<td width="50%" valign="top">

**Every suggestion says why**<br>
A short reason comes with each song, and MIXER tells you when it couldn't check something.

</td>
</tr>
<tr>
<td valign="top">

**As many playlists as you like**<br>
Each keeps its own direction, size, suggestions and rejections.

</td>
<td valign="top">

**Yours stays yours**<br>
Your playlists and decisions stay in your browser. A backup file moves them to another device.

</td>
</tr>
</table>

<details>
<summary><b>Tips</b></summary>
<br>

- **Add songs:** on the Playlist tab, tap **Add songs** and search by title or artist. Tap a cover to preview, **Add** to keep a song, or **Restore** to bring back a rejected one. Each addition helps guide this playlist’s next round. You can add several before closing the search. Use **Find in playlist** or **Find in rejected** to filter saved tracks locally by title or artist.
- **Reorder or edit playlists:** on the home screen, hold a playlist until they all shake. Keep holding to drag it, or let go and tap one to change its cover, rename it or delete it.
- **Rejected a song?** Tap *Tell Us Why* and the reason counts only for what it's about: too slow, overplayed, wrong version, and so on. The undo arrow brings it back.
- **Skip** pauses a recording in this playlist for the next four rounds. It creates no rating or rejection. You can still add the song manually.
- **Recalibrate** beside Sort on Recommendations replaces the waiting queue. Classic gives those tracks two rounds off. **Random fill** adds songs directly from the Playlist tab. Open **More → Last run** for details.
- **Remove** takes a song off your playlist. Use the optional follow-up to reject it if you also want to keep it out of future suggestions.
- **Never suggest:** in Settings, list artists no playlist should ever suggest. You pick the exact artist, so others with the same name stay allowed.
- **Spotify** is in the playlist’s **More** menu, including while recommendations are running. Select **Save to Spotify** or **Update on Spotify**. Choose **Log in with Spotify** if prompted. MIXER resumes an unchanged save once Spotify confirms access. Only songs on the playlist transfer. An update replaces its contents on Spotify, including changes made there. If MIXER cannot verify a recording, choose **Find** to search by song and artist or paste a Spotify track link. Review the count before saving. Your manual choices apply to that transfer only.
- **If Spotify is busy**, keep MIXER open. It waits for Spotify’s retry time for pauses of up to two minutes and retries up to three times. For longer pauses or an exhausted playlist quota it shows when to try again. If only song lookups are unavailable, review any matching links from ReccoBeats. Select **Use catalog matches** or choose tracks individually, then confirm the song count. These selections apply only to this transfer.

</details>

<details>
<summary><b>How it picks songs</b></summary>
<br>

- **It reads what you write.** Genres (over 2,000 names), moods, tempo, years, languages, artists, songs and things to leave out, in English or Spanish.
- **It knows the scenes.** A map of about 580 music scenes tells it which artists belong together and which belong elsewhere.
- **It looks where listeners look.** Songs come from artists people play together, songs people play together, and artist radios.
- **It can suggest songs for less familiar picks.** When a starting song has no direct listener matches, Classic can try songs with similar listening patterns. Those suggestions still go through the usual recording and style checks.
- **It checks each song.** Sound (energy, mood, tempo, key), what the lyrics are about, the artist's style, the release year and the language. When no database describes an artist, it listens to a song preview right in your browser.
- **It keeps parts apart.** Starting songs from very different worlds become a playlist in parts, so one sound can't crowd out the rest.
- **It learns from your decisions.** Classic uses explicit references, recent approvals and a rotating sample of older picks. Long playlists give the most recent 12 approvals extra weight. Rearranging playback order leaves the approval order intact. Auto-filled songs have less influence unless you mark them as your picks.

You can also switch a playlist to an AI model with your own Gemini or OpenRouter key; every song it suggests is looked up before it's added.

</details>

<details>
<summary><b>For developers</b></summary>
<br>

The site is plain HTML and JavaScript, published by GitHub Pages from `main`. Nothing to build.

| Folder | What's inside |
|---|---|
| `app/` | The app: playlist rules, catalogs, the description reader, the recommendation engines, the interface |
| `data/` | Genre lists, the scene map, similar artists and the song table |
| `worker/` | Cloudflare catalog, public recording updates and Deezer relay |
| `vendor/` | Third-party libraries and the audio model, unchanged |
| `dev/tests/` | Tests. `node dev/tests/run.js` runs them all offline with Node alone |
| `dev/eval/` | [Classic continuation trial](dev/eval/continuation.md) and description reader evaluation |
| `dev/tools/` | Scripts that rebuild the files in `data/` |

**Cloud catalog.** [Coverage, data flow, tests and rebuild instructions](dev/eval/cloud-catalog.md) describe the batched song lookup, listener vectors, scheduled ListenBrainz updates and automatic fallback to the static files. The new endpoints receive hashed song keys. Playlist decisions and Spotify sign-in stay on the device. [Catalog status](https://prendete-mix.nymph-mixer.workers.dev/catalog/status) reports the live snapshot and the latest successful chart refresh.

**Classic regression checks.** The design draws on research on [short and long-term music interests](https://research.atspotify.com/2022/2/modeling-users-according-to-their-slow-and-fast-moving-interests) and [repeated exposure in recommendation](https://arxiv.org/abs/2405.11764). The weights and pause lengths are MIXER settings chosen for this release. The 230-song test exercises twenty rounds of skips against a fixed catalog. It checks repetition and eligibility. Listening tests are still needed to measure musical fit.

**Classic trials.** [Results and reproduction steps](dev/eval/classic-context.md) cover short-seed song retrieval, repeated suggestions and missing evidence. Manually added songs count as picks. A skip remains neutral. After the pause, a recently shown track gradually regains priority over 20 rounds and stays eligible if alternatives run out.

**Spotify request limits.** Classic reuses existing Spotify matches and artist evidence locally, leaving new Spotify lookups for the songs you choose. The importer restores verified matches before requesting track details, checks each batch before requesting the next one and shares cooldowns across tabs. A batch lookup still counts once per track toward Spotify’s catalog quota. See [Spotify quotas and rate limits](https://developer.spotify.com/personal/documentation/web-api/concepts/rate-limits-personal). Run `node dev/tests/spotify-limits.test.js` for throttled transfers, partial progress, cancellation, review and retry timing.

**Recording identity.** [Catalog collision and release recovery trial](dev/eval/recording-identity.md) documents how MIXER verifies provider links, audio measurements and Spotify matches.

**Spotify deployment.** The public Client ID belongs in the `spotify-client-id` meta tag in `index.html`. For a fork, register the exact site directory URL, including its trailing slash, in the Spotify dashboard. MIXER uses [authorization code with PKCE](https://developer.spotify.com/documentation/web-api/tutorials/code-pkce-flow). Never publish a client secret or access token. Spotify controls which accounts can use the app. Check the dashboard’s User Management settings if authorization succeeds but the API denies access.

**Browser checks.** With Playwright and Chromium installed, run `node dev/tests/browser/regressions.js`. It uses isolated browser profiles, mocks the network and covers two-tab races, recovery, Spotify requests, mobile controls and search. Run `node dev/tests/browser/exclusion.js` separately with a local server and live catalog access. An unavailable provider is reported separately from a failed assertion.

**Branches.** `main` is the live site. `research/…` branches hold experiments that aren't live; a change reaches `main` only after it passes its tests and an independent review.

</details>

<details>
<summary><b>Credits and licenses</b></summary>
<br>

- **MusicBrainz and ListenBrainz** (MetaBrainz Foundation): genre list, genre family tree and listening statistics, CC0.
- **Discogs-EffNet** © Music Technology Group, Universitat Pompeu Fabra, CC BY-NC-ND 4.0, used unchanged. Because of this license MIXER is non-commercial; a commercial version would need MTG's proprietary license or a different model. essentia.js (AGPL) isn't used: the app prepares the model's input itself.
- **ONNX Runtime Web**, **Meyda** and **franc**: MIT. Their licenses are in `vendor/`.
- **Deezer, Apple Music, MusicBrainz, ListenBrainz, Wikidata, Discogs, ReccoBeats and LRCLIB** are asked about songs as you use the app.
- **Last.fm** (optional, your own free key): similar artists, similar songs and artist tags, under Last.fm's API terms (non-commercial, credited with a link).
- **Spotify** is optional and subject to Spotify’s Developer Terms.
- Keys and sign-ins stay in your browser and are never included in backups.

</details>
