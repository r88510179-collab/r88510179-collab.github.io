# Gameday Edition accuracy corrections — acceptance record, 1 December 2026

**What this is.** The record of one focused release on top of the Gameday Edition checkpoint `d08354d` (shell `pool-center-shell-v44`):
the corrections the Version 5 report left to two owner decisions — **decision 3** (the feed's counts: the Live figure, the Pick
Board's Live filter and spoken names, a postponed game shown as "Upcoming" with its old kickoff) and **decision 7** (the LIVE
vocabulary and the group leader's sentence). The visual identity is the accepted one and was not redesigned. Shell `v45`.

**What it did not touch (and how that is checked).** Scoring, ranks, tiebreaks, the pool's rules, the authority of an official
result, and every fail-closed path are exactly what they were: the weekly page's grading functions are not in the diff, a halted
game is still never graded, and `share-card.js` (the hardened card builder), `swing-card.js`, `public-math.js`,
`contest-rulings.js`, `survivor-math.js`, `survivor-app.js`, `season-record.js`, `insights.js` and `swing-board.js` are byte for
byte what `d08354d` shipped — `service-worker.test.mjs` asserts their SHA-256 (the v45 layer). The Games grid's own markup and
order, Survivor's own status words, the Standings table's columns and the field line are unchanged. One contract was amended:
HDC-11 R4 said a halted game changes nothing but the warning and the sync label; it now also changes the Live figure (see below),
and that figure is pinned on its own.

## The words, after this release

| Where | Before | Now |
| --- | --- | --- |
| The line at the top | `LIVE · data 0s old` — also before kickoff and after the last final | `Updated just now` (freshness only); `INCOMPLETE`, `DELAYED`, `ON HOLD`, `UNDER REVIEW` and the stale states lead it as before; it never says what the games are doing |
| A week (Home's chip, the cards' stamp, the shared text and description) | `LIVE` for any clean unfinished week | `NOT STARTED` until a game has been played (a game canceled and voided before anything was played does not start the week), `IN PROGRESS` until the last is final, `FINAL`; every qualified state keeps its own word |
| The Standings section | `Live Standings` always | `Standings`; `Live Standings` only while the week is in progress; `Final Standings` once it is over |
| The Live figure | the feed's count, a suspended game included | the games being played; a halted game and one the page cannot verify are left out, and a note under it says so (`1 halted`) |
| The group leader's sentence | `Overall #3 of 612 · Top 1% · 1 back · 1ST POSSIBLE · Best-case rank #1 · max 12 wins`, and the same cluster of ranks for every entry before any game was played | until a game is final: `No game is final yet. Standings count final results only.` (Home's rows say what each entry has left; the Overview names the entries as tracked, not as leaders; the kicker says `Tracked entries`). After: `Overall #3 of 612 · best case #1 · up to 12 wins` — two facts, one notation; `ELIMINATED`, `TB PENDING`, `FIELD WINNER`, `NOT VERIFIED` are kept where they say more than a rank |
| A game on the Pick Board | a postponed game: `UPCOMING` and its old kickoff time; a suspended game: counted and filtered as live, spoken as "LAR at SF, LIVE" | the feed's own word (`POSTPONED`, `SUSPENDED`, `CANCELED`, `FORFEIT`) and `NOT GRADED`, no kickoff time, in every status filter and counted apart, spoken the same way; a game last seen in progress that the page can no longer verify says `NOT VERIFIED` |
| A game described by Home's totals and by a card | already said apart (`1 live · 1 halted`) | unchanged; the Pick Board and the Live figure now agree with them |
| Words about the feed | `Live scores are not reaching this page`; `Live scores refresh every 20 sec`; `Live scores · final results` | `Scores are not reaching this page`; `Scores refresh every 20 sec`; `Scores · final results` |

A game is **Upcoming** until it kicks off, **Live** only while it is being played, **Final** once its result is verified, **Void**
or **Hold** where a ruling says so, and **halted** (the feed's word) or **not verified** where the feed or the page says so.
Where LIVE still appears, it is true: the Live figure's label above a count of games being played (0 when there are none), a
card for a game being played, and Survivor's own status (Survivor is out of this release's scope).

## Service worker and caches (the targeted review)

Eight shell files changed and each is requested at exactly one new version: `weekly-app.js` `weekly-v28→v29`,
`home-dashboard.js` `3→4`, `share-ui.js` `4→5`, `share-render.js` `1→2`, `results-card.js` `1→2`, `picks-mobile.js` `5→6`,
`pool-center.css` `1→2`, `app-status.js` `1→2`; the shell cache rolls `v44→v45`. Every other file the v44 shell held kept its
bytes and its version, no asset is new, and the worker differs from v44 only in its cache name and precache list (the Pool Alerts
push handling and the typeface route are byte for byte what v44 shipped). Every importer of `share-render.js` and `results-card.js`
names the new version, and `index.html` names every changed asset once, at its new version. Network-first fetching with
`cache:'reload'` is unchanged, so a stale cached module is never preferred to the network. `service-worker.test.mjs` proves this
with a v45 layer; its earlier layers keep testing their own historical bytes through `test-support/shell-v44/` (see its README)
and SHA-256-certified rebuilds of the four small files.

## Evidence

What follows is what the tools printed on 1 December 2026, in a Linux container with 4 CPUs, Node 22.23.5 and a pre-installed
Chromium 158.0.8127.36 (Playwright 1.63.0). The tools' own output is not committed; every figure can be regenerated with the
commands under **Reproduce**. Results that are simulated, or that were not obtained, are kept apart under **Not verified here**.

### The 26 suites, before and after

| | `d08354d` (the checkpoint, run here before any change) | this release (the committed tree) |
| --- | --- | --- |
| Approved suites passing | 26 of 26 | 26 of 26 |
| Sum of the suites' own run times | 116 s | 110 s |
| Suite inventory (the CI guard) | 26 files, none added, `nfl-pool-tests.yml` unchanged | 26 files, none added, `nfl-pool-tests.yml` unchanged |

The new tests are in existing suites; no suite file was added, so the inventory guard is untouched. The disposable-PostgreSQL
gate in the same workflow is not run locally (see **Not verified here**).

### Targeted regression tests: where each corrected state is pinned

The new assertions use the page's own answers (the page is built against stub score and Neon data and asked for its snapshots),
not stand-in values.

| Suite | What it pins |
| --- | --- |
| `weekly-app.test.mjs`, "Game and week status words" | a table of fourteen weeks (not started; a game being played; between games; final; a game postponed, canceled or forfeited; a game suspended beside one being played and with none other; a postponed game with nothing yet final; a game canceled and voided before anything was played; a game suspended mid-game and then voided; a void beside a final and beside a game being played), each with its chip, tone, Standings title, Live figure, note and kicker; the feed line never says what the games are doing; the leader sentence before and after the first final, and Home's rows with it; each of the feed's halt words (`Postponed`, `Canceled`, `Forfeit`, `Suspended`) reaching the Pick Board's snapshot, its spoken name, its pill and its details; a game last seen in progress that the page cannot verify; the Live figure for halted and unverified games |
| `picks-mobile.test.mjs` | the effective kind of a game and its precedence (void and hold, then a halt, then a game in progress with a data fault); a halted game's own word aloud and drawn, with no kickoff and `NOT GRADED`; every status filter keeps it, and the counts and pills count it apart; the note under the filters names only the states that are there; a slate counts a halted game once; an older snapshot without the two new fields reads exactly as before; a hostile word from the feed is text in every place it is drawn |
| `home-dashboard.test.mjs` | the week's chip words and tones, `Standings` / `Live Standings` / `Final Standings`, the note under the Live figure (`1 halted`), the field box not calling an in-progress or not-started week delayed, the Overview naming `Tracked` entries until a game is final, a void-only week that says nothing was played |
| `share-studio.test.mjs` | the cards, their text and their description say `NOT STARTED` / `IN PROGRESS` and never `LIVE`; the combined card changes only Pick'em's status and Survivor keeps its own; a week that has not started is refused for the results card in the same words; the helper that decides it |
| `app-shell.test.mjs` | the page's static copy and the feed-failure text no longer say live scores; the stylesheet and module versions |
| `service-worker.test.mjs` | a v45 layer: all 46 files of the v44 shell judged by SHA-256, exactly eight changed and each requested at its one new version, no other bump, no asset new or dropped; nine modules stated outright to be byte for byte v44's (`share-card.js`, `swing-card.js`, `public-math.js`, `contest-rulings.js`, `survivor-math.js`, `survivor-app.js`, `season-record.js`, `insights.js`, `swing-board.js`); the page, the modules and the stylesheet name every asset at exactly its precached version; the worker differs from v44 only in its cache name and precache list (the push block and the typeface route byte for byte); the worker run in a VM: install precaches exactly the v45 shell from the origin and not the HTTP cache, activation removes the v42 to v44 shells, a changed module is fetched network first at the version the page asks for, and offline the page and every changed module are served from the shell. The earlier layers still test their own historical bytes |

**Existing assertions that changed.** Changing a contract is the only reason an existing assertion was touched, and each one still
asserts something. `weekly-app.test.mjs` (57 lines): the feed line `LIVE · data Ns old` is now `Updated …` (its order, qualifiers
and dot colours are asserted as before), the "never LIVE" checks now assert "never a clean feed", the HDC-11 R5 wording, and the
two Live-figure expectations that had repeated the feed's count (a game suspended beside one being played, and a game the page
cannot verify, each counted as live: 2 becomes 1). **HDC-11 R4** said a halted game "changes nothing but the warning and the sync label"; it now
says "the warning, the sync label and the Live figure", the page equality leaves out only that figure, and the figure is pinned
on its own (a game halted mid-game is not one being played). `home-dashboard.test.mjs` (16 lines): the Standings title,
`1 halted` for `incl. 1 halted`, the chip and the section summaries (Survivor's own `LIVE` is asserted unchanged), the
Overview's `Tracked`, and the Share dialog's sentence. `share-studio.test.mjs` (2): an import list and the results refusal
sentence. `app-shell.test.mjs` (4): the feed-failure words and two version strings. `picks-mobile.test.mjs` (1): an import
list; **no pre-existing Pick Board assertion was changed**. `share-card`, `season-record` and `survivor-app` (1–2 lines each):
shell version strings. No hunk of any test file only deletes lines (each removed line sits in a hunk that replaces it), and no
scoring, rank, tiebreak or fail-closed assertion was changed.

### Mutation checks: the tests are not vacuous

Thirty-one deliberate breakages, each applied to a throwaway copy of the tree (never the working tree) as one exact textual
replacement that had to match exactly once; the suite had to fail, and the values it failed on were read to see that it failed
for the intended reason.

| # | What was broken | Suite that caught it |
| --- | --- | --- |
| 1 | the feed line says `LIVE` again | `weekly-app` |
| 2 | the Live figure counts a halted game | `weekly-app` |
| 3 | rank is claimed before any final (the gate forced open) | `weekly-app` |
| 4 | the Pick Board's snapshot forgets which game was halted | `weekly-app` |
| 5 | the leader sentence alone claims a rank before any final | `weekly-app` |
| 6 | Home's rows alone claim a rank before any final | `weekly-app` |
| 7 | the Live figure counts a game the page cannot verify | `weekly-app` |
| 8 | the kicker names tracked entries as leaders before any final | `weekly-app` |
| 9 | a void-only week never learns that nothing was played | `weekly-app` |
| 10 | a game suspended mid-game and then voided is called not started | `weekly-app` |
| 11 | the Pick Board ignores the halt | `picks-mobile` |
| 12 | the Pick Board counts an unverified game as live | `picks-mobile` |
| 13 | the Pick Board prints the old kickoff for a halted game | `picks-mobile` |
| 14 | a status filter hides halted games | `picks-mobile` |
| 15 | a card speaks the wrong state aloud | `picks-mobile` |
| 16 | the note under the filters forgets the halted games it shows | `picks-mobile` |
| 17 | a halted word from the feed is not escaped in the status | `picks-mobile` (**first missed, see below**) |
| 18 | …not escaped in the spoken name | `picks-mobile` |
| 19 | …not escaped in the card details | `picks-mobile` |
| 20 | the warning text of a halted game is not escaped in the details | `picks-mobile` |
| 21 | a card calls a week that has not started in progress | `share-studio` |
| 22 | `notStarted` ignores that nothing was played in a void-only week | `share-studio` |
| 23 | `notStarted` treats any void as nothing played | `share-studio` |
| 24 | Home's chip says `LIVE` for Pick'em | `home-dashboard` |
| 25 | the field box calls an in-progress week delayed | `home-dashboard` |
| 26 | the Overview names tracked entries as leaders before any final | `home-dashboard` |
| 27 | the Standings title says `Live` whatever the week | `home-dashboard` |
| 28 | a feed failure says "Live scores" again | `app-shell` |
| 29 | `index.html` keeps an old module version | `service-worker` |
| 30 | a changed module forgets its roll in the precache list | `service-worker` |
| 31 | `share-card.js` is touched | `service-worker` |

**One was missed, and that was a test bug, not a product bug.** Removing the escaping of a halted word in the card's status
did not fail `picks-mobile`: the word is capitalised there, and the assertion looked for a lower-case tag and was satisfied by
the already-escaped spoken name. The product code was escaping correctly; the assertion could not have noticed if it stopped.
It now counts every place the word is drawn (the card, its summary and its details) in any letter case and requires each to be
text, and all four escaping breakages (17 to 20) fail it.

### Real-browser pass (Chromium, synthetic data, no network)

`acceptance/gameday-accuracy-browser.mjs` serves the real files of a checkout at the production origin through request
interception and answers Neon, the score feed and the logos from `acceptance/synthetic-week.mjs` (a seeded week of 14 games,
four tracked entries and a field of 120). It opens the page on an emulated phone (390 × 844, device scale factor 2, touch) and,
once, at desktop width in the dark theme, and in ten checks across five states of the week it checks what the feed line, Home,
the Pick Board (its cards, spoken names, filters and counts) and the Share dialog say, that nothing is wider than the screen, and
that there are no page errors. **10 of 10 passed.** axe-core 4.10.2 (not a dependency of this repository) ran its `wcag2a`, `wcag2aa`, `wcag21a`,
`wcag21aa` and `wcag22aa` rules on seven of those pages (Home not started, between games, halted and final; the Pick Board not started and halted;
Home halted at desktop width in the dark theme) with **no violation**.

| State of the week | What the pass asserts |
| --- | --- |
| Not started | the feed line says `Updated …` and never `LIVE`; the week says `NOT STARTED`; the Live figure is 0; no rank is claimed; every Pick Board game is upcoming and none is live; the shared card says `NOT STARTED` |
| Between games | `IN PROGRESS` and `Live Standings`; the Live figure is 0; the sentence gives two facts |
| One game being played beside a suspended and a postponed one | `INCOMPLETE`; the Live figure counts the one game being played and names the rest; the board says each halted game by the feed's word, aloud and drawn, with no kickoff, never live or upcoming, in every filter and counted apart; the shared card says `INCOMPLETE` and says the game apart |
| A game last seen in progress that the page cannot verify | `NOT VERIFIED`, never `LIVE`, on the board and in the Live figure |
| Every game final | `FINAL`, `Final Standings`, nothing live; the sentence says the final place |

Screenshots were taken to a scratch directory for a person to look at and are not part of any result or of the commit. This is
a Chromium viewport, a touch flag and a user agent, not a phone and not Safari.

### Mobile load, against the previous checkpoint

`acceptance/mobile-load-compare.mjs`, Chromium 158.0.8127.36 (Playwright 1.63), synthetic data, no network. An emulated phone
(390 × 844 CSS px, device scale factor 2, touch, a Pixel user agent), CPU 4× slower, a 100 ms round trip and a 9 Mbps downlink
shared by every request, service workers blocked so each load is a first load. Every file is served from a checkout at the
production origin; the score feed and Neon are answered from a seeded synthetic week of 14 games with four tracked entries and a
field of 600. Each round loads three conditions once, in a rotating order: the previous checkpoint (`d08354d`), this release,
and the previous checkpoint again (an A/A control: a difference smaller than the one between two copies of the same code is
noise). Round 0 is a warm-up and is discarded; the figures are the medians of 9 measured rounds per condition, and no load had
a page error.

**Home, a week that has not started** (`home-pre`)

| metric | previous checkpoint | this release | difference | A/A control (base again − base) |
| --- | ---: | ---: | ---: | ---: |
| First Contentful Paint (ms) | 564 | 556 | −8 | −20 |
| Largest Contentful Paint (ms) † | 4160 | 4620 | +460 | +128 |
| Standings on screen (ms) | 4581 | 4757 | +175 | −316 |
| Load event (ms) | 1106 | 1079 | −27 | −55 |
| Total Blocking Time (ms) | 2944 | 3212 | +268 | −218 |
| Script time (ms) | 733 | 802 | +70 | −59 |
| Layout time (ms) | 73 | 76 | +2 | −7 |
| Layout shift | 0.4383 | 0.4150 | −0.0232 | 0.0000 |
| JS heap (MB) | 6.6 | 6.6 | +0.0 | −0.7 |
| Requests | 59 | 59 | 0 | 0 |
| Bytes transferred (uncompressed) | 909439 | 921248 | +11809 | 0 |

Page errors during these loads: 0.

**Home, a week in play (finals, one game being played, one suspended, one postponed)** (`home-live`)

| metric | previous checkpoint | this release | difference | A/A control (base again − base) |
| --- | ---: | ---: | ---: | ---: |
| First Contentful Paint (ms) | 544 | 556 | +12 | +4 |
| Largest Contentful Paint (ms) † | 3164 | 3216 | +52 | +48 |
| Standings on screen (ms) | 3128 | 3177 | +48 | +46 |
| Load event (ms) | 1038 | 1075 | +37 | +24 |
| Total Blocking Time (ms) | 1622 | 1640 | +18 | +54 |
| Script time (ms) | 365 | 385 | +20 | +11 |
| Layout time (ms) | 69 | 67 | −1 | +1 |
| Layout shift | 0.4949 | 0.4717 | −0.0232 | 0.0000 |
| JS heap (MB) | 5.7 | 5.9 | +0.2 | +0.0 |
| Requests | 65 | 65 | 0 | 0 |
| Bytes transferred (uncompressed) | 909557 | 921366 | +11809 | 0 |

Page errors during these loads: 0.

**Pick Board, the same week in play** (`picks-live`)

| metric | previous checkpoint | this release | difference | A/A control (base again − base) |
| --- | ---: | ---: | ---: | ---: |
| First Contentful Paint (ms) | 548 | 548 | 0 | −4 |
| Largest Contentful Paint (ms) † | 900 | 3164 | +2264 | +4 |
| Standings on screen (ms) | 3062 | 3139 | +77 | +137 |
| Pick Board on screen (ms) | 3062 | 3139 | +77 | +137 |
| Load event (ms) | 1018 | 1045 | +27 | +9 |
| Total Blocking Time (ms) | 1560 | 1652 | +92 | +132 |
| Script time (ms) | 365 | 405 | +40 | +37 |
| Layout time (ms) | 85 | 91 | +6 | +6 |
| Layout shift | 0.7642 | 0.7642 | 0.0000 | 0.0000 |
| JS heap (MB) | 5.6 | 5.9 | +0.3 | −0.4 |
| Requests | 69 | 69 | 0 | 0 |
| Bytes transferred (uncompressed) | 909837 | 921646 | +11809 | 0 |

Page errors during these loads: 0.

† Largest Contentful Paint reports whichever text block is largest when it is painted, which makes it a poor yardstick on a page
whose text is replaced when its data arrives. Both differences in the table were checked rather than taken at face value:

- *Home before kickoff* alternates between two blocks in **both** trees. In 10 further interleaved loads of each, the final
  LCP was the Pool Alerts note at about 1 s in 3 of the previous checkpoint's loads and 2 of this release's, and the leader's
  name at 4.1–4.7 s in the rest (previous checkpoint 4064–4736 ms, this release 4164–4648 ms). The 9-round medians differ
  because of which loads happened to fall in which group, not because anything arrives later. `pool-alerts.mjs` is unchanged.
- *The Pick Board of a week in play* differs for a real reason that is not a slower load. This release adds one sentence that
  was missing, `All 4 entries · 14 of 14 games · 2 HALTED shown in every status filter` (the board now names the halted games
  it keeps in every filter), and it is the largest block painted, together with the board's first render: 3.46–3.65 s in the
  three loads examined, where the cards are in the page by a median of 3062 ms (previous checkpoint) and 3139 ms (this
  release). In the previous checkpoint nothing larger than a legend line was painted, at about 0.9 s, so its LCP stayed there.

**What the numbers say, and do not.** The page makes the same number of requests and transfers **11,809 bytes more** (+1.3 %;
the harness serves files uncompressed). First Contentful Paint, the load event, and the moment the standings and the board are on
screen differ by less than the A/A control does, or by a few tens of milliseconds. Script time is higher by 20 to 70 ms (5–11 %)
at the 4× slowdown, with the same sign in all three scenarios; the A/A control moved by −59, +11 and +37 ms, so two of the three
increases are inside its range and the largest (Home before kickoff, +70 ms) is just outside it. Treat that as a probable small
increase, plausibly the extra work in each render (not isolated further), that did not show in any paint or readiness metric.
Total Blocking Time differs by +268, +18 and +92 ms (Home before kickoff, Home in play, the Pick Board) against controls of
−218, +54 and +132 ms: the same direction as script time, and as noisy as the controls (one control pair is one sample of the
noise, not a bound on it). Layout shift is no worse. This is Chromium on an emulated phone, not a device, and not the production
network: it shows no first-load regression of a size this harness can resolve apart from that small script-time increase, not the
absence of any.

## The independent review, and what was done with it

A reviewer who had not seen the author's reasoning was given a snapshot of the working tree, the baseline checkpoint and the
acceptance criteria. It was told to be adversarial, to report only what it could demonstrate, and to cover: every game state
against every surface, regressions in scoring and competition logic, the fragility of the not-started text rewrite, and version
and cache coherence. It built the page against stubbed score and Neon data. It reported no blocker, two should-fix findings and
three nits, and no regression in scoring or competition logic. `service-worker.test.mjs` was still being rebuilt when the
snapshot was taken and was outside its brief; the service-worker review is the section "Service worker and caches" above, with the v45 layer of that suite.

| # | Finding | Disposition |
| --- | --- | --- |
| 1 (should-fix) | A week with a void and nothing played read `IN PROGRESS` / `Live Standings` (a game canceled and voided while the rest had not begun; also a game suspended mid-game and then voided) | **Fixed for the first case.** A void-only week now reads `NOT STARTED` / `Standings`: the share snapshot carries an optional fact, `started:false`, only when a void is all that was decided and the feed shows no game final, in progress or completed. **Not changed for the second case, on purpose:** a game suspended in the middle was in progress, so the week has started and stays `IN PROGRESS`. That differs from the reviewer's expected reading and is pinned by a test, so it is a decision the owner can overturn, not an oversight. |
| 2 (should-fix) | Home still named leaders before any game was final (the Overview's fact read `Leader …`) | **Fixed.** Until a game is final the fact reads `Tracked …`; Home's per-entry rows, the leader sentence and (while entries are tied) the kicker already followed that gate in this release. The collapsed Standings summary lists the entries and their 0–0 record and never uses the word *leader*; it is unchanged. |
| 3 (nit) | On the combined dashboard card of a week that has not started, an entry named exactly like the header text (`Pick'em Week 5 LIVE`) keeps `LIVE`, because the page cannot tell the status text from the name | **Left, stated.** It needs an entry named exactly like the card's own header. The reviewer confirmed that other names, including `Live Wire`, `Pick'em LIVE` and `X LIVE Y`, are kept correctly, and the card builder stays byte-pinned. |
| 4 (nit) | Three test assertion messages still said `never LIVE` where the regular expression now asserts "never a clean feed" | **Fixed** (messages only; the assertions were already right). |
| 5 (nit) | The kicker read `Tracked leaders` for a void-only week while the sentence said "No game is final yet" | **Fixed** with finding 1: the kicker follows the same gate as the sentence. |

Between the reviewed snapshot and this commit, the production files that differ are `weekly-app.js`, `home-dashboard.js` and
`share-render.js`, and only by what the table says: the kicker's gate, the `started:false` fact, the Overview's label and the
`notStarted` clause that reads the fact. Each has tests and mutation checks of its own (below).

The reviewer also checked, and found correct: version and cache coherence (every `?v=` reference changed only where a file did,
the new `share-render.js?v=2` used by all three importers, the push-notification block of `service-worker.js` byte for byte
unchanged, `share-card.js` and every file outside the stated list unchanged); the Pick Board's precedence (void and hold first,
then the feed's halt, then in progress with a data fault) and its escaping of hostile feed text; agreement of the Live figure, the
Home chip, the cards and the board on suspended, postponed, canceled, forfeit and unverified games; the `graded` gate in the
all-void, voids-plus-final and on-hold cases; and that the existing tests were changed mechanically, with one deliberate
loosening (the Live figure leaves the halted-game page equality) that is pinned on its own.

## Reproduce

From the repository root, on Node.js 22:

~~~sh
# 1. The 26 approved suites, as the workflow runs them (each must exit 0)
for suite in $(git ls-files ':(glob)nfl-pool/**/*.test.mjs'); do node "$suite" || break; done

# 2. The real-browser pass (needs Playwright 1.63.0 with a Chromium; axe-core's axe.min.js is optional and is not a dependency)
node nfl-pool/acceptance/gameday-accuracy-browser.mjs --axe <path-to>/axe.min.js --screenshots <scratch-dir>

# 3. The load comparison against the previous checkpoint (an A/B/A' run: about 8 minutes at --runs 9 on the machine above, when nothing else is running)
git archive d08354daca0ebf42a762f1ebe4f3021dacd05284 --prefix=before/ | tar -x -C /tmp
node nfl-pool/acceptance/mobile-load-compare.mjs --base /tmp/before --candidate . --runs 9 --out /tmp/load.json
~~~

The README's testing section has the install line for Playwright. Screenshots and the JSON of a load run are for a person to
read; they are not results and are not committed. The mutation checks were run with a throwaway script (copy the tree, replace
one expression, require the suite to fail); the table above names every breakage, so it can be repeated by hand.

## Not verified here, and the release gates that remain

- **Continuous integration.** The *NFL Pool Tests* workflow runs on every push. Its disposable-PostgreSQL harness (HDC-13) was
  not run here. This file cannot hold the result of the run on its own commit; it is on the commit.
- **WebKit, Safari, real phones and a screen reader.** None was available or used here (no WebKit is installed). Any WebKit
  evidence from the Version 5 report belongs to `d08354d` and cannot cover the words this release changed. Spoken names are
  checked as strings and by axe-core, not heard. The load figures are Chromium on an emulated phone with synthetic data, not a
  device and not the production network.
- **Not merged, not deployed, no pull request.** The work is on its branch only. `main`, the live site, the Commercial
  repository, the databases and notifications were not touched. When it is merged and deployed, an installed copy moves to shell
  v45 through the worker (fetched network first; the old shell is removed on activation), which a simulated worker verifies
  and a device has not.
- **A decision the owner can overturn.** A game suspended in the middle and then voided keeps the week at `IN PROGRESS`
  (the game had been in progress), while a game canceled and voided before anything was played leaves it `NOT STARTED`.
- **Left as they were, deliberately.** They are outside the scope this release was given, and each is true as written:
  Survivor's own status words (`LIVE` for a Survivor week in play); the Season Record's note counting "live or upcoming
  games not graded yet" (`season-record.js` is byte for byte `d08354d`); the Standings table's own Outlook column (`1ST POSSIBLE`
  and the others, which the leader's sentence no longer repeats); the field line, which shows the group at `T-1` before any game
  is played, because every entry then ties.
- **Merge overlap, for the person who merges (open pull requests on 1 December 2026).** PR #44 (a draft: the Personal Pool
  spreadsheet parser) also edits `nfl-pool/README.md`, the only file it shares with this branch; PR #43 edits the root
  `README.md`, and PR #45 touches only `nfl-pool/acceptance/score-reconcile*`. No other file overlaps.
