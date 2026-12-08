# MIXER

A playlist maker that runs entirely in the browser: https://nymph-exe.github.io/Prendete-Mix/

Internally it's still the Préndete app, named after the playlist that started it (Préndete 🔥).

On the home screen, hold a playlist until they all shake: keep holding and drag to reorder, or let go and tap one to change its cover, rename or delete it. Each playlist has its own direction, capacity, recommendations, rejections and status. Nothing is shared between playlists. Data lives in this browser (IndexedDB), and a new browser starts empty: Settings → Backup keeps a copy or moves your playlists to another device.

## Recommendations

- **Classic**: no AI service and no keys. It runs on public music data and rules, plus one small audio model that runs in your browser for songs no database describes (see `app/sound.js`). Described below.
- **AI**: Google Gemini or OpenRouter with your own free key. Every suggestion is looked up on Deezer / Apple Music before it's added. Claude and ChatGPT subscriptions are a work in progress.
- **Never suggest** lists hold real artists, not text: you search and pick the one you mean. Each is matched by its IDs on Deezer, MusicBrainz and Apple Music (linked through Wikidata and MusicBrainz, with duplicate profiles confirmed by recording codes), so other artists who share the name stay allowed.

## How Classic works

**Reading the request.** A typed description (English or Spanish, and genre or language words in Japanese, Korean, Chinese, Russian, Arabic and Hindi script) is read with built-in rules: 2,000+ genre names (the MusicBrainz genre list), moods, tempo, years ("nothing after 2010"), languages, artists, songs and exclusions. Song lists pasted as "Title - Artist" are read as songs. It can start from anything: genres, moods, artists, songs, a year, a language or an occasion, and it says when parts of a request pull in opposite directions.

**The scene map** (about 580 scenes, 11,000 artists):
- *Curated core* (`data/scenes.js`, IDs in `data/scenes.ids.js`): 184 scenes, from emo, tango and gospel to deutschrap, Michigan street rap, Monterrey cumbia, jazz rap and cumbia rap, each with the artists who define it and the newer or deeper names that carry it, how scenes connect, and novelty acts to skip. Subgenre scenes need to be named, so a plain "rock" means the broad scenes; regional scenes answer a plain "hip hop" only when the request points there.
- *Wide tier* (`data/scenes.wide.js`): 3,900 more artists Deezer relates to several of a scene's core artists. It widens the search but never decides which scenes a request is about.
- *Auto tier* (`data/scenes.auto.js`): a small scene for 399 genres the core doesn't cover (acid house, psychobilly, cumbia peruana, chicano rap…), from the artists behind songs ListenBrainz listeners tagged with the genre. Used only when a request names the genre.

**Shape of the playlist.** Starting points far apart (three songs from three different worlds) are built in parts, each with its share, so one world can't crowd out another. A fusion ("jazz-influenced hip hop") stays one playlist: a genre that names the mix leads, and songs whose artists carry both sounds rank first. Several named styles take turns. A starting song by an artist no service knows brings in their other songs and any artist named in their titles or credits; niche starting songs keep the picks niche.

**Finding and checking songs.** Songs come from Deezer (related artists, artist radios, playlists) and ListenBrainz (similar artists, songs played together, songs tagged with a genre). Similar artists come first from a table built ahead of time from ListenBrainz's listening data (`data/similar/`, below), so no request is needed for 98,000 artists. Every artist is checked against MusicBrainz/ListenBrainz tags, Wikidata and Discogs styles so picks stay in the requested style; MusicBrainz's genre family tree says which genres are kinds of others ("jazz rap" is hip hop, "cubatón" is reggaeton). Artists no database knows yet are heard instead: a model trained on 400 Discogs styles listens to a song preview in the browser. Release years come from first releases, since Deezer often gives a compilation's year; style-named compilation acts and generic sleep or spa music are never picked. Energy, tempo and mood come from ReccoBeats, or for songs too new for it, from **Listen**: the app analyzes the 30-second preview with Meyda (MIT) and a small model fitted on 426 songs (energy r = 0.82). LRCLIB lyrics tell each song's language (read with franc, by parts, so a song in two languages shows both); without lyrics, the artist's country, scene and song titles stand in. A local scene stays local, and artists from a scene sung in another language rank lower unless the request points there. Each playlist's approvals and rejections tune what comes next.

**Matching the starting songs, not just their artists.** An artist's radio or best-known songs say little about one particular song of theirs, so when a playlist starts from songs (or has approved songs), every candidate is compared with each of them song by song, and the closest comparison counts:
- *Sound*: energy, danceability, mood, acousticness, how much is rapped or spoken, tempo (half and double time count as the same), major or minor, and how close the keys are on the Camelot wheel.
- *Lyrics*: what the words are about (sex, partying, flexing, love, heartbreak, the street, drugs, faith, raw language), from LRCLIB lyrics in English, Spanish and Portuguese (`app/themes.js`). A song with a sharp theme weighs this more.
- *Listener tags*: how ListenBrainz (and Last.fm, with a key) listeners tag that song.
- *Explicit or not*, from Deezer, Apple Music or Spotify.

Songs that listeners play with the starting songs (ListenBrainz, Last.fm) and playlists built around the starting songs' theme are searched as songs, beside the artist-level sources. For each batch of candidates, the checks above, the release year and the Spotify match run together rather than one after another.

**Every catalog at once.** A song search asks Deezer, Apple Music and Spotify (when connected) together and merges what each knows about a song into one result: Deezer's record (preview, popularity) is the base, Apple Music adds songs Deezer doesn't carry, Spotify adds exact links, recording codes (ISRC) and explicit flags, and songs only Spotify found are looked up on Deezer by their code.

**Spotify** (optional, `app/spotify.js`). Settings → Spotify takes the Client ID of your own free Spotify app and signs in with Spotify (PKCE: no secret in the browser). It's used for exact song matching, explicit flags and artist genres in Classic, starting a playlist from your top, saved or recently played songs, and Save / Update on Spotify. Spotify closed recommendations, related artists, audio features and artists' top songs to new apps, so those still come from the other services. Apps in development mode work only with Premium accounts, for up to 5 users added in the Spotify dashboard, and need the app's address added as a Redirect URI there exactly as Settings shows it.

## Repo layout

GitHub Pages publishes `index.html`, `app/`, `data/` and `vendor/`. `dev/` stays in the repo and off the live site (`_config.yml`).

| Path | What it is |
|---|---|
| `index.html` | The app's page |
| `app/core.js` | Playlist rules: song states, capacity, operations, identity, invariants |
| `app/catalog.js` | Deezer, Apple Music, MusicBrainz, ListenBrainz, Last.fm, Discogs, Wikidata, ReccoBeats, LRCLIB, and the merged search |
| `app/spotify.js` | Spotify sign-in (PKCE), song matching, your songs, saving playlists |
| `app/themes.js` | What a song's lyrics are about, from built-in English, Spanish and Portuguese word lists |
| `app/reader.js` | Classic's description reader |
| `app/artists.js` | "Never suggest": finds the artist on each service and matches songs by artist ID |
| `app/engines.js` | Classic and AI recommendation engines |
| `app/listen.js` | Listen: energy, danceability, mood and tempo estimated from a song's preview |
| `app/sound.js` | Styles heard from a song's preview: Discogs-EffNet on ONNX Runtime Web, loaded only when needed |
| `app/ui.js`, `app/views.js`, `app/main.js` | Interface, storage, jobs |
| `data/genres.js` | MusicBrainz genre list (CC0) |
| `data/genretree.js` | MusicBrainz genre family tree: subgenres, fusions, other spellings (CC0) |
| `data/similar/` | Similar artists for 98,000 artists from ListenBrainz listening data (CC0), 256 files by name; a lookup loads one |
| `data/songs/` | The song table: for 224,212 songs, the songs by other artists their listeners love too, from ListenBrainz listening data (CC0). It names 250,999 songs in all (those that only appear as someone's neighbour too), numbered as in `data/emb/` |
| `data/emb/` | A song embedding from the same data (CC0), 16 MB, loaded only by the opt-in blind assessment (Settings → Research) |
| `data/scenes*.js` | The scene map: curated core, Deezer IDs, wide tier, auto tier |
| `vendor/meyda.min.js` | Meyda 5.6.3 audio features (MIT) |
| `vendor/franc.min.js` | franc 6.2.0 language detection (MIT) |
| `vendor/ort/` | ONNX Runtime Web 1.31.1, single-threaded WebAssembly build (MIT) |
| `vendor/models/` | Discogs-EffNet (MTG, Universitat Pompeu Fabra), CC BY-NC-ND 4.0: non-commercial use only |
| `dev/tests/` | `node dev/tests/run.js` runs them all offline with Node alone (add a git ref, e.g. `main`, to also check that every changed app script got a new `?v=`); one file: `node dev/tests/<name>.test.js`. Core rules, reader, genre matching, robustness, "Never suggest", similar artists, Last.fm, Spotify, lyric themes, Listen (with the vendored Meyda), the song table, the blind assessment, the run trace. `dev/tests/browser/`: Playwright runs against a local copy (how-to in `lib.js`) |
| `dev/tools/kbwide.js` | `node dev/tools/kbwide.js` rebuilds the wide tier from Deezer's related artists |
| `dev/tools/kbauto.js` | `node dev/tools/kbauto.js` rebuilds the auto tier from ListenBrainz genre tags and Deezer |
| `dev/tools/lbsim.py` | Rebuilds `data/similar/` from the ListenBrainz statistics dump (how-to in the file) |
| `dev/tools/lbsongs.py`, `lbemb.py` | Rebuild `data/songs/` and `data/emb/` from the same dump; build both from the same input so they number songs alike |
| `dev/tools/genretree.py` | Rebuilds `data/genretree.js` from five tables of the MusicBrainz database dump (how-to in the file) |

## Data and licenses

- MusicBrainz and ListenBrainz data (genre list, genre tree, listening statistics) are CC0, from the MetaBrainz Foundation.
- Discogs-EffNet is © Music Technology Group, Universitat Pompeu Fabra, under CC BY-NC-ND 4.0 and used unchanged. Because of that license the app is non-commercial; a commercial version would need MTG's proprietary license or a different model. essentia.js itself is AGPL and isn't used: the app computes the model's input in its own code.
- franc, Meyda and ONNX Runtime Web are MIT; their licenses are in `vendor/`.
- Last.fm is optional: with your own free API key (Settings), Classic also uses Last.fm listeners' similar artists, similar songs and artist tags, under Last.fm's API terms (non-commercial use, credited with a link). The key stays in the browser and isn't included in backups.
- Spotify is optional too, under Spotify's Developer Terms, with your own app's Client ID. The Client ID and sign-in stay in the browser and aren't included in backups.
