# NFL Pool Center — how it works, start to finish

*A plain-English manual for the owner and for someone maintaining the application.*

## 1. What this app is (and isn't)

The public [Pool Center](https://r88510179-collab.github.io/nfl-pool/) lets you follow **D.C., JC, DJS and Thaddeus** in another organizer's NFL Pick'em pool, compare them with the **entire published pool**, and see real NFL scores. It also has a **historical Survivor archive** for our group, whose tracked members have all been eliminated. The larger Survivor competition may still be running.

The app does **not** collect new participant picks, operate the organizer's contest, determine the organizer's official decisions, charge dues or automatically obtain unpublished pool sheets. Ordinary visitors only **read** public data. The restricted Admin section is used by an authorized publisher to transcribe a legitimate organizer-supplied sheet into the tracker after validating it.

**Live scores and official pool picks are separate things.** NFL games can have live scores even when the organizer has not supplied the corresponding pool picks. Never invent missing weeks, entries, picks or Survivor results.

## 2. How to use the five screens

| Screen | What you see | What to do |
| --- | --- | --- |
| **Home** | The group leader, **the race** in small (the same live picture Standings opens on: our four entries by name against the whole field, first place on the right; it tells a score the same way, more quietly, its lanes run on for four seconds at each score check, and it tours by itself like the full one, with its own **Pause** under it; one press on the picture opens the full one), the standings (titled **Live Standings** while the week is in progress and **Final Standings** once it is over), the games in progress, Pool Alerts, and Survivor archive status | Open the sections you care about; **Share** (top right of the first section) makes a card; **Customize Home** (also in the ••• menu, the only place on a phone) picks a layout or rearranges/hides sections |
| **Standings** (opens first) | **The race:** one picture of the whole field as the games stand now. First place is the finish line on the right and every column to the left is one more win behind; every entry is a dot, our four run in lanes by name, and first place is gold. Pressing a lane or a pile says it in one plain sentence. The race moves, and only as the scores do: when a score check changes a game it is told once, in order (the game on the score line over the picture, the plates running to their places with how many places up or down, the gold passing if first place changed hands, then the sentence), in under four seconds, and a tap ends it. While a game is being played the lanes run under the plates and a line fills until the next check, which says "No change" when nothing changed. **Left alone, the race shows itself round:** every five seconds the picture goes close to one thing and a few large words say the basics about it (who is first and how many share it; each of our four with its place, record and distance, and whether first is still possible; how many entries are still in it; each game being played with its score, the clock as last reported and who of ours needs which team), then it draws back to the whole race and picks the next. Before kickoff it says when the first game starts and who has whom in the games our four disagree on; old scores, a hold and a final result are each called what they are. A new score interrupts it and is told first; a touch or a key hands the picture back to you, whole and still, and it goes on by itself after fifteen seconds. **Pause** stops all motion for the visit (the track, a score being told and the tour, on Standings and on Home alike), and a device that asks for reduced motion gets none, only the new picture and its words, with everything the tour says still read by pressing. Under it, the games still open: who of our four needs which team, and what each result would leave them. Then **every entry** as a list: place, record and distance, with the tiebreak guess, the record in final games and whether first is still possible said in full when an entry is followed. One line at the top of every Pick'em screen says who is first, with a word for live or final. Below it, our entries' wins/losses, group order, published full-field position, wins back, tiebreak and season record on final results; the optional **Field Report** | Choose a week at the top; search, or show only Group, Following or Leaders; tap an entry to follow it; the line above the list leads down to our entries; open the Field Report only if you want the deeper reading |
| **Games** | Verified NFL scores, whether each matchup is upcoming, live, halted or final, what is unresolved or under review, and the **Swing Games** board | Use Refresh to request the latest official-score feed; the line under it jumps to the rooting guide while Swing Games remain |
| **Picks** | Which team each of the four entries chose in each published matchup, correct/incorrect marks, ownership percentages where the full pool was published | Filter tracked entries; use Disagreements only; open/close kickoff slates; scroll the table within its panel |
| **Archive** | Past Survivor selections, attrition and results for our eliminated group, with wider-field historical statistics | Review published old weeks; don't expect new tracked Survivor predictions |

The week dropdown shows **published weeks**, not the entire NFL calendar. A missing Week 9, for example, normally means the external organizer's Week 9 sheet hasn't been published into this tracker yet.

### Appearance, layouts, sharing and the optional insights

- **Appearance** (••• menu): System follows the phone or computer; Light and Dark override it. The choice is kept in this browser and applied before the page is first drawn. Nothing about the pool changes.
- **Customize Home:** four ready-made layouts (Standard, Game day, Analyst, Essentials) or your own order, with sections shown, hidden, expanded or collapsed and a compact or detailed density. Saved in this browser only; **Restore default layout** undoes everything. The Quick Overview can never be hidden.
- **Share (the Share Studio):** five cards — Standings, Weekly Results, Swings, Survivor and Combined — each as a Post (4:5), a Story (9:16) or a Square, on Paper or at Night. A card is a still picture of what the page verified at that moment, so nothing that leaves the page says LIVE: the picture of a week in progress is stamped **AS OF** its time (one that has not started, **NOT STARTED**), the text sent with it, the copied summary and the description read to someone who cannot see the picture say "in progress" and carry the snapshot's date, time and time zone, and the Weekly Results card is made **only once every game is final and verified**: before that its button opens the Studio, which says why there is no card yet. Cards name only our four tracked entries; everything about the rest of the pool is a count or a share. An entry's name is left exactly as written in that text, also when it holds the word (an entry called "Live Wire"). If the phone cannot share an image directly, Download PNG, Copy link and Copy summary still work.
- **Swing Games board (Games):** the games our entries disagree on. The **rooting guide** is one table (games down, entries across, the side each is on and the field's share of it). Each game then shows who is on which side as short marks (DC, JC, DJS, TH; a struck, hollow mark is an entry already out of the race); **What each result does** opens the detail. A dagger (†) marks a pick against the grain: 35% of the field or less made it. A game that is stopped (the score feed reports it suspended, postponed, canceled or forfeit, or the page reports a problem or a hold on it) keeps the feed's own word as its status, and its score as it stood if play had begun, but is never drawn or counted as a game being played by the board or the card: no live fill or rule on the board, in the Games grid, in Home's Game Watch, on its Pick Board card or on the Swings card. Its grade, the standings and the page's own warning are unchanged by that: a halted game is never graded. A card, which leaves the page, says such a game apart in its line of totals ("8 of 14 games final · 1 in progress · 1 halted", or "1 unverified" for a game the page will not count for another reason), and Home's lines of totals say it the same way ("1 live · 1 halted"), because Home and the cards never disagree. The page's own **Live** figure counts the games being played, so it leaves such a game out, and a small note under it ("1 halted") says how many it left out. A card's status line that is too long for one line is broken between two of its facts, never cut.
- **Field Report (Standings, and folded on Home):** how the whole pool's win totals are spread, how the field's favorites have done, and what each open game would do to our entries' full-pool ranks. It is optional, it is drawn only from the validated published sheet, and its projections pause in words whenever the scores, rulings or publication are not verified; a game on hold counts as still open. **Full report** on Home opens it in Standings. The full report is worked out only while it is open on screen.
- **On a phone:** the status at the top (how fresh the scores are, INCOMPLETE, PAUSED and what the page is waiting for) has a line to itself under the nameplate and is never cut short; the week's revision and dates take two lines beside the week selector; the line under the leader breaks between its facts, never inside one. **Standings** shows each entry in two lines instead of a table that scrolls sideways: place, name, overall rank and record, and under them the field outlook, games back and the tiebreak guess. "Left" is not shown there (it is the same number for every entry). Each figure has its label above it (W and L over the record, Back and TB under it). To a screen reader it is still the same nine-column table.
- **Reading the colours:** the page is neutral: paper, ink and one slate, a blue-grey. Slate fills mark only what is in progress and the current leader (none when the group is level). Neither rests on colour alone: a game in progress has a heavy rule above it and its status on a filled label, and the leader's row comes first with a rule at its left. Red is kept for what went wrong: a wrong pick, an entry that is out, a game or scores that cannot be verified, and the dot beside the status when the scores cannot be reached or the week is on hold. Selection and the main button are black (white at night); green is a correct pick or an entry still alive; gold is "against the grain" or a caution, and on the full field it is first place, which also says #1; a blue outline there is an entry you follow, which also has a star. On the Swing Games board and in its key a pick against the grain also carries a dagger (†), so it does not rest on colour alone there. The cards you share use the same colours as the page.

### How to read the numbers

- **W–L:** Wins and losses for the selected week's actual picks, using the game's accepted official outcome. A completed NFL tie counts as a **loss for either team selected** under this pool's accepted rule.
- **Left / Final:** How many selected games are still waiting and how many are complete. A commissioner-confirmed void is separately marked and is not scored as a normal NFL win.
- **Overall / Top %:** Our entry's position among the **stored entries** from the validated full-field publication. This is not necessarily the organizer's entire listed roster: anonymous no-submission names may be omitted. The percentile denominator is the number of stored entries, including any tracked no-submission entry. Otherwise the field position should say unavailable; it does not pretend four participants are the whole pool.
- **Week 9 roster reconciliation (2026):** The final organizer PDF lists **284 names (268 submitted, 16 no submission)**. The app retains **269 stored entries (268 submitted, one tracked no-submission)** and excludes 15 anonymous no-submission roster-only names. Rankings of submitted entries and the winner are unchanged; their displayed Top % is based on the 269 stored entries, not the 284 names on the organizer's roster. No missing picks are invented.
- **Field outlook:** First-place eligibility is evaluated against **every published entry**, not just the four tracked entries. ELIMINATED means the best remaining outcome cannot reach first. TB PENDING means a favorable wins scenario still needs an unresolved tiebreak. NOT VERIFIED means the app is withholding projections until score feed, contest rulings and publication are verified. A no-submission entry is NO PICKS. Best-case rank is not a win guarantee.
- **Full field (live):** A game being played counts as if it ended at its present score; a level one, or one on hold, counts for nobody. Among equal records the closest prediction leads as soon as the designated game is under way, and exactly equal entries share the place. So a place here can differ from the table of our entries, which waits for finals; when the last game is final the two agree and the line at the top changes from **Live projection** to **Final results**. The race is marked **Live** only while a game is being played; between two windows of games it says **So far**. **First undecided** means a path to first is not claimed either way, usually because a game is on hold or the scores are old (**Delayed · last known**). A game that was being played and that the feed no longer lists, or contradicts, counts for nobody until it can be read again. An entry that sent no picks and no prediction is listed, says **No picks**, and is never shown as a leader. When a score is corrected, an entry that read **Out of first** can come back.
- **Group winner / scenarios:** Relative standing or possible outcomes among **our tracked entries**, not control of the actual organizer's contest. A group ALIVE/WINNER status must never be read as eligibility to win the entire field.
- **A game's status:** **Upcoming** until it kicks off, **Live** only while it is being played, **Final** (or **Final tie**) once its result is verified, and **Void** or **Hold** where the commissioner's ruling says so. A game the score feed has halted is said by the feed's own word (**Postponed**, **Suspended**, **Canceled** or **Forfeit**) and **Not graded**; it shows no kickoff time, is never listed as live or upcoming, and stays in every Pick Board status filter. A game that was in progress and that the page cannot verify now says **Not verified**. The Pick Board's cards, filters, counts and spoken names, Home's lines of totals and the cards all say a game the same way.
- **A week's status:** The chip on Home and the stamp on a card say **Not started** until a game has been played (a game canceled and voided before anything was played does not start the week), **In progress** until the last one is final, and **Final**; **Incomplete**, **Delayed**, **On hold**, **Under review** and the stale states take its place when they apply. The Standings section is titled **Live Standings** only while the week is in progress.
- **The group leader's sentence:** Nothing is graded until a game is final, so until then it says only that ("No game is final yet. Standings count final results only.") and Home lists each entry with what it has left. After that it gives two facts in one notation: where the group leader stands in the full field and the best place it can still reach ("Overall #3 of 612 · best case #1 · up to 12 wins"). ELIMINATED, TB PENDING, FIELD WINNER and NOT VERIFIED are kept where they say more than a rank.
- **The Live figure:** The games being played: the feed's games in progress, less one the feed has halted and one the page cannot verify, which a note under the figure names ("1 halted").
- **Tiebreak (TB):** The designated published matchup's combined final points, compared with each entry's prediction, when the contest rules make the tiebreak applicable.
- **The line at the top ("Updated just now", DELAYED, FEED UNAVAILABLE):** How fresh the NFL score feed is and whether its data can be trusted. It never says what the games are doing: a week that has not started, one being played and one that is over all read the same while the feed is fresh. **DELAYED** means the last update is more than 30 seconds old. **PUBLISHED DATA STALE** means the currently installed pool-sheet revision could not be reverified. **ON HOLD** indicates insufficient verified ruling information; do not interpret it as a new loss.
- **Date range in the top strip:** A display summary, not a score or stored official record. The historical-date fix uses verified NFL kickoff instants in **America/New_York**. Until all selected matchups have verified kickoff times, it displays **Kickoff dates unverified** rather than trusting UTC dates from old PDFs. On a stale publication it keeps the PUBLISHED DATA STALE warning and still shows only the verified Eastern range (or Kickoff dates unverified).

The Picks slate grouping already uses kickoff times in Eastern time. The top date-range fix aligns that header with the same validated kickoff evidence. It changes **only displayed text**; not the game day in the database, published revision, SHA-256 fingerprint, picks, rankings, grading or feed.

## 3. Where each piece of information comes from

1. **External pool organizer:** Supplies the actual weekly Pick'em sheet (PDF or spreadsheet), entries, matchups, tiebreak and full-field data if available. Our app does not fetch those sheets automatically.
2. **Restricted Admin publisher:** Signs in with the approved passwordless account, uploads the authentic sheet, validates it against NFL schedule events, reviews the exact four tracked picks and optional anonymized field, then publishes a **locked** weekly revision.
3. **Neon database:** Holds the accepted Pick'em publications, Survivor historical weeks, contest policies and confirmed incident rulings. Public visitors get read-only data through Neon Auth's anonymous-token and Data API/RLS path. The authorized publisher has a separate protected write path.
4. **NFL scores:** The page requests ESPN's scoreboard format; \`score-feed-proxy.js\` routes that request through the public \`nflscores2\` gateway. The app matches games by verified teams, week/season and event identity; bad or contradictory evidence is not silently graded.
5. **Your browser:** Combines the published picks with verified NFL results and the applicable rulings to show scores, standings, ownership and group scenarios. Nothing about viewing a result writes to the production pool database.

### A simple example

If the external organizer has published Week 8 but not Week 9, the app correctly displays **Week 8** even if NFL Week 9 games are underway. The feed can be healthy while the tracker lacks new Week 9 picks. The solution is to receive and validate the real Week 9 sheet, **not** create placeholder picks or edit the database by hand.

### Organizer-issued single-entry corrections

Use **Weekly Admin → Organizer Corrections** for an email/screenshot notice that changes a participant's picks or tiebreaker but provides no replacement full sheet.

1. Sign in as the authorized publisher, choose the published season/week, and load its locked revision.
2. Select **the exact original PDF or Excel workbook** used for that week. It stays in the browser and its SHA-256 must match the published source fingerprint. The page validates the complete field and reconstructs the participant's original name-to-anonymous-ID association locally; names are never saved to the database.
3. Enter the participant name as shown in the original organizer sheet, paste the numbered picks in matchup order, and enter the corrected tiebreaker. For previously verified missing picks, use `0` in the same game position to preserve the missing selection; do not invent a pick. If the published tiebreaker is already blank, leave the field blank to retain its `null` value. A blank input cannot erase an existing number and a new `0` cannot erase a known pick. Select the organizer notice type. The history uses a standard label based on that choice.
4. Preview the precise before/after game changes, then explicitly approve. The protected compare-and-swap update replaces **one anonymous row only**, increments the locked publication revision, retains counts and the original file fingerprint, writes anonymous correction history, and confirms the result by read-back. If the revision/source/identity cannot be verified, the correction fails closed.
5. Confirm the public week and group-versus-field standings. If the organizer issues another correction, reload the new revision; stored anonymous history preserves the previous values needed to reverse a mistake.

**Audit preservation:** Once a week contains individual organizer corrections, the old Weekly Admin whole-sheet replacement action refuses to overwrite that week, because it would discard the correction history and could silently restore superseded picks. Use the individual correction page or separately review a history-preserving full-sheet migration.

**Source file requirement:** A standalone screenshot or notice is not sufficient to map a participant name to an anonymous row. The original full sheet (PDF, XLSX, XLS or XLSM) is required. Existing weekly Excel import uses the same strict local-sheet validator and may refuse incompatible spreadsheet layouts. No correction is automatically published, and no source names/images/workbooks are uploaded or kept by the app.

## 4. Publishing a genuine new Pick'em week — restricted operation

**You need:** The original authorized organizer sheet, access to the existing approved publisher account, and an appropriate backup/recovery position. This is not a normal viewer task.

1. Open [Pick'em Admin](https://r88510179-collab.github.io/nfl-pool/admin/). Sign in through the displayed one-time-code flow. **Never paste codes into AI chats or store them in Git.**
2. Choose the correct NFL season. Add a total-entry count **only if the source supports it**. Leave special absent-game fields blank unless a genuine documented exception exists.
3. Select the organizer's PDF or Excel file and choose **Read & validate sheet**. The file is parsed locally; the source file itself is **not** uploaded as a permanent server attachment.
4. Inspect every matchup/team number, all four tracked entries, the actual tiebreak, and whether anonymized full-field entries are present and complete.
5. Check schedule validation and Eastern kickoff days. If any duplicate team/game, unknown matchup, missing pick, mismatched field count, or ambiguous source exists, **stop and correct the source** before publishing.

   **Automatic PDF recovery:** When the first PDF pass cannot prove the whole field, the Admin attempts a conservative second pass using the verified participant-column positions and the same file still selected in the browser. It can reconnect uniquely aligned name/number rows and preserve missing/invalid picks as explicit no-picks, but it cannot invent a selection or bypass a wrong total. It also proves the table is unbroken: no gap where a row could be missing, every page but the last filled to the same bottom, the first page's rows starting directly under the Pts/W header, and no name without its pick cells. Because a cleanly removed PDF page leaves no trace in the file, recovery also compares the pool size with the previous published week, so **sign in before reading the sheet**. A drop of half a printed page or more is blocked as a possible missing page; if the pool really shrank, type the organizer's total in **Total pool entries** and read the sheet again (a typed total must then match exactly). A successful recovery is named in the review with its anonymized-entry, no-submission and exception counts; the publisher must still review and click Publish. Any refusal names the PDF page and table row to check (never a participant's name), and the publish button stays blocked. The original PDF is *not* retained on the server, so this is upload-time recovery, not a promise that a deleted source can be recreated later.
6. Preview the exact published configuration. Confirm the intended year, week and revision. Then choose the **tiebreak game** and tick the **disclosure permission**; Publish stays off until both are done. Both are asked for again for every review, after signing in again and after each publication, and changing the game clears the tick. Publishing is a protected write, not a harmless refresh; only proceed under the existing release/backup authorization.
7. After publishing, open the public app in a fresh session; verify the chosen week, revision, all four entries, ranks, games, tiebreak, and exact source fingerprint against the reviewed file.

   **Telling someone their field number:** other entries are published only as `field-001`, `field-002` and so on. In Weekly Admin, read the sheet that week was published from, open **Private field number lookup** and type the name as printed. The names stay in that browser tab, and the answer is given only while the published week was made from exactly that file, so it also works after a reload or a replacement. Send the number privately.

   **File names:** a published week stores `week-SEASON-WEEK` (Survivor: `survivor-SEASON-WEEK.pdf`), never the name of the file you uploaded. Weeks published before this release keep the name they were stored with.

8. **Pool Alerts (once deployed):** after the success message, the Admin page's **Pool Alerts** panel notifies everyone who turned phone alerts on and reports "Subscribers notified: N delivered". If it says it could not reach the alert service, do nothing: the hourly check sends the alert (or tap **Notify subscribers now**). Organizer Corrections does the same for official corrections. You no longer need to message the group. Details: [Pool Alerts manual](push/README.md).

A revision is an explicit replacement of the same week. The current system rechecks the previous revision before writing and reads back the result; stale concurrent writes are rejected. Do **not** bypass it with manual SQL or a re-upload guessed from memory.

**Survivor Admin** at \`nfl-pool/admin/survivor.html\` and **Incident Rulings** at \`nfl-pool/admin/rulings.html\` are restricted specialist tools, not ordinary personal tracking. Our tracked Survivor run is archived; don't resume it merely to fill a later-week gap. A ruling needs the organizer/commissioner's documented authority and valid policy, not a guess by the tracker owner.

## 5. The app's moving parts, in ordinary language

| File or folder | Role |
| --- | --- |
| \`index.html\` | The public Pool Center page and controls |
| \`weekly-app.js\` | Loads published Pick'em weeks, checks live NFL facts, computes the current weekly view, handles refresh/week switching |
| \`weekly-field.js\` / \`field-race.js\` / \`field-board.js\` / \`field-track.js\` / \`field-board.css\` | The race and the full field on Standings, the small race on Home and the line above every Pick'em screen: what the page hands over, the ranking, the board, and the race's words and drawing. Nothing is graded, recorded or sent |
| \`score-channel.js\` | The reader of a shared live-score service, switched off: it has no address in this release, so it opens no connection and scores come from the usual feed |
| \`public-math.js\` / \`contest-rulings.js\` | Pick'em scoring, ranks, tiebreaks and documented hold/void decisions |
| \`picks-mobile.js\` / \`home-dashboard.js\` | Mobile Picks filters/cards and the Home dashboard (sections, layouts, saved preferences) |
| \`pool-center.css\` / \`theme.js\` / \`assets/fonts/\` | The design system (loaded last; the older stylesheets keep their bytes), the Appearance choice, and the three self-hosted open-licence typefaces |
| \`app-status.js\` | The one page-level status line (loading, offline, feed unavailable) with its Reload or Refresh button |
| \`share-ui.js\` / \`share-render.js\` / \`share-card.js\` / \`swing-card.js\` / \`results-card.js\` | The Share Studio: what each card may say (checked against the page's own snapshots), and how it is drawn |
| \`insights.js\` / \`swing-board.js\` / \`entry-marks.js\` | The Field Report and the field line, the Swing Games board, and the short marks that stand for our entries. Presentation only: they read snapshots the page already answers, and fetch, grade and rank nothing |
| \`test-support/shell-v43/\` | Exact copies of five files as shipped at shell v43, so the service-worker history tests keep testing what was really shipped |
| \`season-record.js\` | Read-only history across published Pick'em weeks |
| \`week-date-range.js\` | Read-only historical week-header correction from already-verified Eastern kickoff times; no new API request |
| \`survivor-app.js\` / \`survivor-math.js\` | Survivor history, eligibility, reused teams, results and the archive |
| \`score-feed-proxy.js\` / \`score-proxy/\` | ESPN-shaped score requests and the source implementation/tests for the gateway; deployed gateway health is checked separately |
| \`admin/\` | Local sheet parsers, validated publisher screens, Survivor historical publisher and incident rulings |
| \`service-worker.js\` / \`pwa.js\` / \`manifest.webmanifest\` | Installs the web app and caches the app shell for offline opening; **offline does not mean current NFL scores or new publications**. The worker also shows Pool Alerts notifications. |
| \`pool-alerts.mjs\` / \`push-client.mjs\` / \`pool-alerts.css\` | Home → Pool Alerts card: latest official release, history, sharing, and phone-alert controls with Android/iPhone help |
| \`push/\` | Pool Alerts sender (Neon Function), owner tool \`ops.mjs\`, manual, deployment steps, runbook and phone acceptance checklist |
| \`migrations/\` / \`sql-tests/\` | Database schema/security changes and disposable PostgreSQL behavior/race tests |
| \`acceptance/\` | Full acceptance instructions and independent score-reconciliation scripts |
| \`ops/cloud-smoke.mjs\` | Small read-only checks that public websites and the score gateway respond |
| \`.github/workflows/\` | Automatic tests, manual score checks and GitHub-based public endpoint monitor |

**Spreadsheet reader:** Weekly Admin and Organizer Corrections read Excel files in the browser with SheetJS Community Edition 0.20.3, loaded from its publisher's own site, cdn.sheetjs.com (not the npm registry package, which stops at an older, unpatched release). Each of the two pages pins that file's SHA-384 in an import map, so a browser that enforces import-map integrity refuses a changed file: the read stops with an error and nothing is parsed or published. PDF import does not use the reader. If that error persists after a reload, stop and have the pin reviewed; do not remove it to get a sheet through. The recorded address, size and hashes, and the steps for moving to a newer release, are in `acceptance/sheetjs-pinned.mjs`.

## 6. Where it is hosted, and how a release works

- **Public Personal Pool:** GitHub Pages at \`https://r88510179-collab.github.io/nfl-pool/\`, deployed from protected \`main\` after a reviewed merge. Another separately hosted domain or protected Vercel preview may point at the same app, but **do not confuse a Vercel preview with the production GitHub Pages release**.
- **Database:** Production Neon belongs to the Personal Pool. Its tables, identity controls and backups are not equivalent to GitHub's source code, and a green build does **not** back up database records.
- **NFL gateway:** \`nflscores2\` is deployed separately. Modifying the repository's gateway source does not automatically prove that the deployed gateway was updated.
- **Commercial V1/CRM:** Isolated project/branch workflows. Never apply their migrations to the Personal database or merge their staging branches into Personal \`main\`.

**Safe code release sequence:** Create a focused branch from current \`main\` → run code tests and SQL gates → inspect the precise diff for secrets/QA URLs and data changes → validate the actual UI at required mobile widths using synthetic QA or read-only production → obtain merge approval → merge exact tested head SHA → verify GitHub Pages deployment and post-merge CI → independently check the live page read-only. Preserve rollback history and backups.

## 7. Basic checks without asking AI to code

Use **GitHub → Actions** in this repository. Look for:

- **NFL Pool Tests:** 29 approved Node.js test suites (the job label still says “12-suite” for historical branch-protection reasons), SQL behavior/race checks on disposable PostgreSQL 17.11 (including the full-field publication guard that refuses a four-entry-only locked week from any client, even a stale cached Admin page, and the Pool Alerts capture, backup-compatibility and rollback checks), the \`push-alerts-isolated\` end-to-end sender scenarios, and syntax checks. No production database writes.
- **Pool Alerts Browser Acceptance:** the Pool Alerts card and notifications in Chrome at 375, 390 and 430 px (push subscription simulated; real phones are checked with \`push/ACCEPTANCE.md\`).
- **Pool Alerts maintenance:** run by hand for \`status\`, \`notify\`, \`pause\`, \`resume\`, \`retry-failed\`, a device test or the enrollment mode. Needs the \`POOL_ALERTS_OWNER_TOKEN\` secret; changing actions need the confirmation box.
- **Pool live score parity (read-only):** Manually run for the actual season and week range; compares deployed \`nflscores2\` with fresh ESPN final scores. This checks feed parity, not whether ESPN itself is infallible.
- **Organizer Correction Browser Acceptance:** Runs on pull requests that touch the Admin. In Chromium, against in-memory data only, it exercises the organizer-correction workflow and then reads real synthetic XLS, XLSX and XLSM workbooks through Weekly Admin and Organizer Corrections with the pinned spreadsheet reader, served from a verified local copy. No participant data, no production database, and the pages make no CDN request.
- **Smokke Cloud Monitor:** Runs approximately every 15 minutes on GitHub's best-effort cron and checks public availability of multiple websites plus the score function. It is **not** Survivor tracking, authentication testing, a publication scheduler or a backup.

On a machine with Node.js 22, from the repository root you may run:

~~~sh
node nfl-pool/service-worker.test.mjs
node nfl-pool/weekly-app.test.mjs
node nfl-pool/admin/parser-core.test.mjs
node nfl-pool/acceptance/score-reconcile.mjs --season 2026 --weeks 1-9
~~~

These commands test local code or read public scores; the score command needs network access. To run **all 29** approved suites the way the workflow does (each must exit 0):

~~~sh
for suite in $(git ls-files ':(glob)nfl-pool/**/*.test.mjs'); do node "$suite" || break; done
~~~

**Did a change slow the first load on a phone?** `acceptance/mobile-load-compare.mjs` loads the same pages of two checkouts in Chromium on an emulated phone (390 px wide, 4x slower CPU, a 9 Mbps shared link with a 100 ms round trip, synthetic data, no network, service workers blocked) in a rotating order, with the previous checkout measured twice so its noise is visible:

~~~sh
npm install --no-save --no-package-lock playwright@1.63.0   # once, with a Chromium available to it
git archive <previous-commit> --prefix=before/ | tar -x -C /tmp
node nfl-pool/acceptance/mobile-load-compare.mjs --base /tmp/before --candidate . --runs 9
~~~

**Does the full field follow the scores?** `acceptance/live-field-browser.mjs` (add `--engine webkit` for Safari's engine) plays a synthetic week on the real page, with the same Playwright and no network: the tiebreak game goes from 44 to 47 points in fields of 264 and 512 entries, with ties, missing and zero predictions, a suspended and a voided game, late scores, rulings that cannot be read, a week between two windows of games and the finals. Every row is compared with a count of its own. The race is measured at rest, its tour is watched on a small phone, and the keyboard goes through the page both ways.

The results of the accuracy release (2026-12-01) are in `acceptance/GAMEDAY_ACCURACY_2026-12-01.md`. To run **all** approved suites and the disposable PostgreSQL gates, use the existing GitHub Actions **NFL Pool Tests** workflow or its documented local harness. Do not point SQL tests at production.

## 8. Troubleshooting in a few steps

| Symptom | Most likely check / next action |
| --- | --- |
| Site will not load | Open the GitHub Pages build/deploy action and the Cloud Monitor's most recent public-site result |
| App loads but no week | Verify the published-week index; check whether the organizer actually supplied that week's validated file |
| NFL score delayed or unavailable | Refresh; compare \`nflscores2\` with ESPN using the read-only parity action; distinguish a temporary feed error from a data error |
| Pick'em rank or field outlook looks wrong | Check the exact season/week/revision, all 4 picks, complete published field, verified final NFL results, ties and applicable rulings; a stale or incomplete feed must show NOT VERIFIED rather than a winning projection |
| Week date range says “Kickoff dates unverified” | The app has not verified every matchup's kickoff from the live feed. Do not infer dates from stored UTC values |
| Survivor archive is not current | Our tracked Survivor group is intentionally finished. Its historical published weeks remain accessible; the outside contest may continue |
| App offline or stale after an update | Reconnect, reload and let the service worker replace its shell cache. A cached app shell does not include fresh scores. In the first ten minutes after a release, a phone that had the app open just before can show the old page with the new code once: close the app and open it again |
| A publisher is blocked | Stop; check identity, source, publication revision, policy and QA-vs-production target. Never weaken auth/RLS to make it pass |
| A release fails | Restore the last known-good **code** deployment first; for a genuine database problem follow the separate verified backup/restore playbook, never improvise SQL |
| Phone alerts did not arrive | Admin → Pool Alerts panel or Actions → Pool Alerts maintenance → \`status\`; then follow [the Pool Alerts runbook](push/RUNBOOK.md). Publishing is never blocked by alerts |
| Someone's phone gets no alerts | On their phone: Home → Pool Alerts shows the exact reason (blocked, not installed on iPhone, off) with steps; turning alerts off and on again is always safe |

If an investigation needs a developer, include the site URL, page, selected week, exact release commit, what you expected, what actually happened, and relevant console/network evidence. Do **not** include passwords, OTPs or real participant source files.

## 9. Backups, permissions and maintenance

This repository is **not** the backup of the Neon production database. Historical backup/snapshot evidence exists, and an isolated no-compute branch was reported during the November 6 closeout, but **do not assume a current successful restore or new snapshot exists unless the actual maintenance tool confirms it**. The owner Maintenance Center and separately verified backup/restore scripts should be used for changes that could damage data.

Routine maintenance means checking public availability and score parity, viewing legitimate new Pick'em publications once available, and investigating reproducible defects. **No recurring Survivor-group monitoring** is needed; leave already-published Survivor weeks readable. No weekly refactor, new feature, or extra cloud tool is necessary solely because an upstream sheet has not arrived.

## 10. Project status and old branches

The historical PR #31 moved the eliminated Survivor group into an archive and tightened Pick'em validation. PR #32 corrected real mobile touch targets. Earlier PRs provided field rankings, sharing, PWA/mobile layouts and score parity. Test-only PRs #27 and #29 were intentionally closed without merging. Optional publisher UX and Claude config proposals (#26 and #25) were deferred.

For the **actual 28-branch inventory**, why each branch remains, cleanup priorities and the separate CRM work, see [the branch review](ops/BRANCH_REVIEW_2026-11-06.md). Do not treat an open Commercial CRM PR as an unfinished Personal Pool release.

**Documentation rule:** This README describes intended behavior, not a promise that any future code candidate is deployed. Verify the exact commit shown on GitHub \`main\` and its successful Pages deployment before claiming a fix is live.
