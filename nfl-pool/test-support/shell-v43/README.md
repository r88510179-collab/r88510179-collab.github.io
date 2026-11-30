# Shell v43 baseline (test fixtures)

Exact copies of five Pool Center files as they were on `main` at `1a2523f` (shell cache `pool-center-shell-v43`,
Pool Alerts v2), kept with a `.txt` suffix so nothing here is loaded or run by the app:

| Copy | Original |
| --- | --- |
| `index.html.txt` | `nfl-pool/index.html` |
| `service-worker.js.txt` | `nfl-pool/service-worker.js` |
| `weekly-app.js.txt` | `nfl-pool/weekly-app.js` |
| `home-dashboard.js.txt` | `nfl-pool/home-dashboard.js` |
| `share-ui.js.txt` | `nfl-pool/share-ui.js` |

**Why they exist.** `service-worker.test.mjs` checks every earlier release against the exact bytes it shipped. The
Gameday Edition release (shell v44) restyled the page and rewrote the Home panel, the dashboard module and the share
dialog, so these five files are no longer small edits of their v43 selves. The older checks read them from here instead;
each copy is pinned by its SHA-256 in the test, and the current files are tested on their own at the end of that suite.

**Do not edit these files.** They are history. A later release adds its own layer to the test; it does not change this one.
