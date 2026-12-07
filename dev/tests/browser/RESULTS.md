# Browser runs, 2026-11-29, against the working copy (Chrome, Playwright; Deezer stubbed or blocked where noted in each file)

## browser/stop-storage-restore.js
```
ok   after Stop, a batch that arrives late isn't saved
ok   an artist banned while a run is going isn't added; others are
ok   a Random fill stopped before it saves adds nothing
  no page errors
ok   without IndexedDB the app uses localStorage
ok   a save that fails halfway leaves nothing changed (a, b back, c not written)
  no page errors
ok   restoring a backup with a song missing its details says so before replacing anything
  no page errors
```

## browser/two-tabs.js
```
ok   20 simultaneous approvals from two tabs: none lost
ok   an old Never-suggest list keeps every entry after the upgrade
no errors
```

## browser/seeds-and-lock.js
```
ok   starting songs only: the song table is asked about both
ok   no step failed with an error
ok   Stop pressed while the batch waited for the lock: nothing saved
  no page errors
```

## browser/shortfall.js
```
ok   with Deezer failing, the report says requests failed and songs may have been missed
ok   with nothing failing, the report doesn't mention failures
  no page errors
```

## browser/assessment.js
```
ok   a round is built from six sets
ok   it holds songs from A, B, E, controls and probes
ok   the first song's title is hidden until it's rated
ok   which method found it isn't shown
ok   after the fit answer the title shows
ok   with three answers, Next appears
ok   the three answers are saved for that song
ok   before finishing, no results are shown
ok   rating changed no playlist (songs, states, order, direction)
ok   the round and its ratings survive a reload
ok   results appear when complete, with the sources revealed
ok   a complete round can't be re-rated, and backups carry it
  no page errors
```

## The same checks on the code before each fix

- `stop-storage-restore.js` on 1d3ef81 (before the Nov 2026 fixes): late batch saved, banned artist added, stopped fill added a song, half-failed save left half written, restore gave no warning (5 FAIL); localStorage in use (ok).
- `seeds-and-lock.js` on 6a58c3c: the song table was asked about no starting song, and a batch waiting for the lock was saved after Stop (2 FAIL).
- `shortfall.js` on 2023c9c: with Deezer blocked the report said "No new songs that fit turned up this time" (1 FAIL).

## On the live site, after the push (real Deezer, ListenBrainz and sound lookups)

- `assessment.js` with `REAL=1` (first version, 12 checks): all pass. 6 sets, 82 songs, built in 74 s; each set got 5 songs from A, B and E, A and B
  shared 3–5 of them, A and E 0–2, and every set got its 2 sound probes.
- Three playlists started only from 3 songs each (regional Mexican, alternative R&B, 2000s indie rock), real engine: 40
  recommendations each, the song table found 8 of the 9 starting songs, no request failed.

## After the second review (blind answers kept, sealed backups, shared lookups)

- Locally: 16 unit suites, 424 checks, all pass; browser: stop-storage-restore 6/6, two-tabs 2/2, seeds-and-lock 3/3, shortfall 2/2,
  assessment 14/14 (adds: a changed answer keeps the first one; mid-round backups seal the sources and there's no export).

## Protocol v2 (blinding conditions, answers, credits, build records), 2026-12 (Chrome, Playwright; Deezer stubbed except where noted)

- Unit suites: 16, 564 checks, all pass (assess 146).
- `assessment.js` 27/27: a v2 round with titles shown from the start (no reveal step, enjoyment optional with Skip by default, every
  answer timed, two sittings with a break, sources sealed in storage and backups until the end, results with the t interval and the
  sign-flip test); a v1 round still opens with v1's screens and is analysed as registered; a v2 round restored mid-round stays sealed.
- `assess-hidden.js` 11/11: with titles hidden, no song's title, artist, cover, link or Deezer number is in the page (including every
  node added at any time), the accessibility tree, the document title or the media session before the fit and recognition answers; no
  per-song way round it; once both are in, the song shows and a changed answer is kept apart. Checked the other way too: a title put in
  an aria-label, and a sample request made by script tag, both make it fail.
- stop-storage-restore 6/6, two-tabs 2/2, seeds-and-lock 3/3, shortfall 2/2.
- `assess-buildtime.js` on the pilot round's six sets, its stored seed, real Deezer, headless Chrome on a fast connection:
  v1 (as the pilot was built) 109 s visible, 106 s with the tab hidden, same songs in every list and the same order as the stored round;
  v2 92 s (sound step off), 103 s (on), 150 s one lookup at a time with nothing shared (same lists, order and logs as 92 s), 128 s hidden
  (same lists). 500–700 Deezer calls; no failures or time-outs.
