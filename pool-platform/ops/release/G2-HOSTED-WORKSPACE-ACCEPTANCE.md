# G2 / W0 — hosted Commissioner Workspace acceptance (owner-run, automated)

**Status: PASSED on 2026-11-29** (22 passed, 0 failed, 0 blocked), run by the owner in a Codespace of
`ccr-c006e390-kfpyou`; evidence `report.html` kept privately in that codespace (`~/g2-evidence-20261129T114730Z`).
Staging read back afterwards agrees (execution record, section 13). G2 is done: it is not to be run again for this
release.

G2 is the Workspace runbook's gate "signed-in checks of the integrated site with real Neon Auth sessions on a protected
preview" (approval package W0). It must pass before W3. This automates it: you sign in when asked, and the routine
does and checks everything else, then writes a report with screenshots.

## Run it (a Codespace, about 15 minutes)

In a GitHub Codespace of branch `ccr-c006e390-kfpyou` (it carries the corrections of 2026-11-29; see the end of this
page), `bash pool-platform/ops/cloud/codespace.sh g2`; the windows to sign in open on the codespace's desktop in your
browser (`CLOUD-OPERATIONS.md`, "G2 in a Codespace"). The Mac route (`MAC-SETUP.md`) checks out branch
`ccr-f3d65e2c-j6t9zd`, which does not have these corrections; use the Codespace until they are merged there.

By hand, on any machine with a desktop:

```sh
# once
npm install --prefix "$HOME/g2-playwright" --no-save --no-audit --no-fund --ignore-scripts playwright@1.63.0
"$HOME/g2-playwright/node_modules/.bin/playwright" install chromium
# each run, from pool-platform/ of this branch
NODE_PATH="$HOME/g2-playwright/node_modules" node tests/e2e/hosted-workspace-acceptance.mjs \
  --commissioner-email <Beta owner> --participant-email <verified participant> --outsider-email <Alpha owner>
```

The three QA addresses can also be set as `G2_COMMISSIONER_EMAIL`, `G2_PARTICIPANT_EMAIL` and `G2_OUTSIDER_EMAIL`; any
still missing are asked for when the run starts. They must be three different addresses.

What you do, when the terminal asks (nothing else):

1. In the first window: the **Netlify team login** only. The terminal says "not to the application yet": wait for the
   prompt that names the account before you sign in to the application.
2. Sign in, with the code mailed to each, in the window the terminal names, as the address it prints on a line of its
   own. That address is already in the window's Email field: press **Send code**, then type the code.
   - window 1, COMMISSIONER: the **Beta synthetic owner** (owns tenant `c99-synthetic-beta-20261102`);
   - window 2, PARTICIPANT: the **verified participant** with an entry in "SYNTHETIC Phase 7 disposable Survivor" (not
     the unverified account, and not the Beta owner, who also has an entry there);
   - window 3, OUTSIDER: the **Alpha synthetic owner** (owns tenant `c99-synthetic-alpha-20261102`).
   If a window ends up signed in as another account, the run signs it out and asks again (three tries), before anything
   is written.
3. Keep every window at **100% zoom**: no Ctrl and + or −, no Ctrl and the mouse wheel, no pinch on a trackpad, while
   the desktop has focus. If the desktop does not fit your screen, use noVNC's own scaling (its side menu → Settings →
   Scaling mode: Local scaling). If a window is zoomed when its layout is measured, the terminal asks you to click into
   it and press **Ctrl+0**; the run goes on by itself (or, after three minutes, records that check as BLOCKED).

It prints one line per check and ends with `PASS`, `FAIL` or `BLOCKED` and the report path. Exit code 0 means every
check passed: that is G2 passed. Send the evidence folder's `report.md` (or `results.json`) back; keep the folder
private, because screenshots show the pages as you saw them.

## What it checks (all through the page and each account's own calls)

| ID | Check |
| --- | --- |
| U1 | The commissioner window is exactly the expected account (address, verified, issued by the branch's Auth) and manages the pool |
| U2 | The participant window is exactly the expected account, a different one, with an entry in the pool and refused its commissioner view |
| U3 | The outsider window is exactly the expected account, a third one, managing a pool of its own and with no entry in this one |
| X0 | What an earlier, interrupted run left behind is undone: its announcements, the outsider's View only invitation and View only or Roster assistant role, open invitations of entries it added. Any other role or invitation of the outsider fails X0 and is left as it is |
| C1 | The commissioner opens the pool; the Workspace names the role and shows all six sections |
| C2 | The Workspace fits at 375, 390, 430 and 1280 CSS px, at 100% zoom: no sideways scrolling, nothing cut off, every control 44 px |
| A1 | An announcement is posted, and the page says alerts are paused (group sending stays off) |
| P0, A2 | The participant opens the pool page and sees the announcement |
| A3 | The commissioner withdraws it; the participant no longer sees it |
| P1 | The participant page fits at the same widths, at 100% zoom |
| I1 | Another tenant's commissioner can neither open, read nor write the pool (page and direct calls) |
| S1 | A View only invitation: the page shows exactly "Nothing is sent: …"; nothing is granted before acceptance |
| S2 | Only the invited person is offered it; accepting gives exactly the View only view; it is used once |
| R1, R2, R3 | As Roster assistant: add and rename an entry with a reason, issue and withdraw a participant invitation; scores and roles refused |
| V1 | The role is removed; that account's open page loses the pool without a reload |
| I2 | Afterwards the account is refused again |
| K1 | In "SYNTHETIC PR24 Capacity 6c76b7a" (512 counted entries): one more is refused (page and direct call); a paused entry frees a place; reactivating needs one; the season ends at 512 |
| X1 | Nothing this run wrote is left behind: whatever a blocked or failed check did not undo is undone (this run's own announcement and entries only; runs only after X0) |
| Z1 | Every account signs out |

Nothing is written before U1–U3 have passed, and nothing else before X0 has: every check after them needs them, X1
included. If a sign-in code sent to the expected address signs a window in as another account, the run stops there
(IDENTITY MISMATCH, a possible application defect): nothing more is done and every window is left signed in, so the
sessions stay as evidence.

## Safety

- Target fixed: the staging site on QA branch `br-frosty-math-bde1lr4y` (`shy-sea-71585123`). Before any sign-in, the
  page must be built for that branch's Data API; a page that names Commercial production is refused (exit 70).
  Every session token must be issued by that branch's own Auth.
- Every window is its own browser context with its own application session. Of the first window's cookies only the
  staging site's own Netlify team-login cookie is carried to the others, in memory: never the application's session
  cookie, never cookies of other hosts (your Netlify account), never local or session storage. A window that is already
  signed in to the application before anyone signed in there stops the run (U1–U3).
- It never reads, prints or saves a code, a cookie value or a token. The QA addresses are printed only in the terminal's
  sign-in prompts; they are scrubbed from results.json, report.md and report.html.
- Writes only synthetic staging data (the announcement, one role invitation and its audit trail, one added entry, one
  invitation issued and withdrawn, and three status changes in the capacity season). Group sending on staging is off.
  Staging allows 12 announcements per pool per day, withdrawn ones included: at most a few runs a day.
- Layout: a window not at 100% zoom is not measured (BLOCKED, never FAIL or PASS). Netlify's HUD (`#nl-hud-frame`), which
  Netlify's own script puts into the page, is hidden while measuring and reported; no file of the
  application uses that id (a test holds this), so nothing of the application can be hidden.

## The run of 2026-11-29 (Codespaces): 4 passed, 3 failed, 10 blocked — and what changed

- **P0 and I1 failed because the runner shared the commissioner's session.** It waited for the first window with
  `locator('#authCard,#signOut').first()`. In the page `#signOut` comes before `#authCard`, so `.first()` is the hidden
  Sign out button, and the wait for "the Netlify login is done" ended only once the commissioner had signed in to the
  application in that window. The browser storage state taken then (meant to carry the Netlify login) held the
  commissioner's application session, and it was given to the participant's and the outsider's windows, which were
  therefore never asked to sign in. Fixed: the wait ends at whichever element is shown; only the site's host-login cookie
  is carried; each window must start signed out; and each is proved to be its expected account (U1–U3). The browser
  suite reproduces the old wait and shows the storage state carrying the session.
- **C2 failed because the commissioner's window was zoomed to 90%.** 375, 390 and 430 CSS px laid out at 416, 433 and
  477: exactly what headed Chromium gives at 90% zoom (reproduced, `tests/g2-layout-guard.test.mjs`). Fixed: the width
  and pixel ratio are checked before measuring, the person is asked to press Ctrl+0, and an unreset window is BLOCKED.
  **Netlify's HUD** reached past the screen: it is now hidden while measuring and reported, and an application element
  that overflows is still found. No application layout defect was shown by that run.
- **The announcement it posted stayed up** (A3 was blocked). Withdrawn on staging on 2026-11-29 at 10:27:52 UTC (see the
  execution record); reruns now undo leftovers first (X0) and their own writes last (X1).
- K1's changes were as designed (512 counted entries). From now on K1 frees the place of the entry an earlier run added,
  so the fixture's own entries stay counted run after run.

## Verified before handing over

The same routine (`tests/e2e/workspace-acceptance-core.mjs`) runs against the browser suite's stand-in backend with real
migrations (`final-results.e2e.test.mjs`, the checks named "G2: …", PostgreSQL 18.7, Chromium):

- every check passes, and the suite reads back that it did what it reported: 512 counted entries at the end, the
  invitation claimed by the invited account, the role trail viewer → assistant → removed, the announcement withdrawn;
- a window signed in with the wrong address is signed out and asked again; while one account is not proved, nothing at
  all is written, not even the cleanup of an earlier run's leftovers (Workspace fingerprint, announcements and capacity
  season unchanged);
- a code sent to the expected address that signs in another account stops the run with both windows still signed in;
- an outsider role this routine never gives (Scorekeeper) fails X0 and is left as it is, with nothing written;
- a rerun after an interrupted one undoes the announcement, the open View only invitation, the Roster assistant role
  still held and the open participant invitation it left; with Netlify's HUD in every page, the zoomed window set back is measured and the one
  left zoomed is BLOCKED; the earlier run's capacity entry is the one retired;
- the hosted runner's own windows (`hostedWindows`, the code you run) with a simulated person: each prompt names the
  exact address, the form already holds it, and the person's one wrong sign-in is caught and asked again;
- only the host-login cookie crosses windows: a window given the filtered cookies is signed out of the application.

Staging's 51 Workspace and core functions matched the approved `6c76b7a` fingerprints exactly when read on 2026-11-28
(not read again since). Its fixtures were read on 2026-11-28 and again on 2026-11-29 after the cleanup: capacity season
at 512 counted entries, no announcement up, no pool role or open role invitation, staging group sending off; the three
QA accounts the runner expects (the Beta owner, the verified participant without a tenant role, the Alpha owner) are
present and verified.
