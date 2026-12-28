# Shell v44 baseline (test fixtures)

Exact copies of two Pool Center files as they were at `d08354d` (shell cache `pool-center-shell-v44`, the Gameday Edition
checkpoint), kept with a `.txt` suffix so nothing here is loaded or run by the app:

| Copy | Original |
| --- | --- |
| `picks-mobile.js.txt` | `nfl-pool/picks-mobile.js` |
| `home-dashboard.js.txt` | `nfl-pool/home-dashboard.js` |

**Why they exist.** `service-worker.test.mjs` checks every earlier release against the exact bytes it shipped. The
accuracy release (shell v45) corrected how the Pick Board and Home say a game and a week, so these two files are no
longer small edits of their v44 selves. Every release layer before v45 reads them from here instead, each copy pinned by
its SHA-256 in the test, and the current files are tested on their own in the v45 layer at the end of that suite. The
other files that release changed (`index.html`, `service-worker.js`, `share-ui.js`, `results-card.js`) are small enough
that the test rebuilds their v44 bytes by undoing exactly the v45 edits and checks the result against the v44 SHA-256;
the rest (`weekly-app.js`, `share-render.js`, `pool-center.css`, `app-status.js`) are checked by SHA-256 alone.

**Do not edit these files.** They are history. A later release adds its own layer to the test; it does not change this one.
