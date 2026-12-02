# Phone acceptance, automated — Personal and Commercial Pool Alerts

*Prepared 2026-11-29. One procedure for both apps and both phones. It sends the four check alerts (test, release, repeat,
correction) to each phone you enrolled, reads back what the phone itself reported (received, opened), records the verdict
and writes a pass/fail report. You enroll each phone once, allow notifications, and tap each check notification. Nothing
else. $0, no Mac, no paid device service, and group sending stays off throughout.*

## 1. What you do, and what runs by itself

| Step | Who | Where |
| --- | --- | --- |
| Install (iPhone: Safari → Share → Add to Home Screen; open from the icon) and allow notifications | you, once per phone | the phone |
| *Ask for a device check* (shows a code such as `7BBP-SBWX`; lasts 24 hours) | you, once per run | the phone (Personal: Home → Pool Alerts; Commercial: participant page → Pool alerts card, signed in) |
| Enroll the phone: find its code under *Phones that asked for a check*, tick **I am holding this phone** for that code, then press **This is my Android phone** or **This is my iPhone** (remembered in that browser, with the time you said so) | you, once per phone | Maintenance Center → Pool Alerts → operations → 03 Phone acceptance |
| **Run acceptance**: send test → release → repeat → correction to every enrolled phone; wait for each phone's receipt | automatic (one press) | Maintenance Center (or the command line, section 5) |
| Tap each check notification when the page asks (four per phone; Android and iPhone at the same time) | you | the phones |
| Verdict per check, per platform and overall; report as Markdown and JSON. At the end, once, the outcomes are recorded on the sender as your verdicts (note `auto:`): passes only if the whole run passed, fails always, nothing for a stopped run, never over a verdict you recorded by hand (untick **Record the results as my verdicts at the end** to leave the sender untouched) | automatic | Maintenance Center |

Tapping is the verdict: tap a notification only if it reads as expected. A notification you do not tap within the time
limit fails that check. The verdicts the run records are what each release's `activate` reads (Personal:
`nfl-pool/push/release.mjs`; Commercial: `alerts-sender/release.mjs`, section 4 of `docs/POOL_ALERTS.md`). Production runs
need the typed confirmation `acceptance-production` (on the page, and `--confirm acceptance-production` on the command line).

## 2. What counts as physical acceptance — and what never does

A check passes only when **all** of these hold (the Maintenance Center's evaluation, mirrored by Commercial `activate`):

1. **Enrolled phone, in your hand.** You enrolled its code as an Android phone or an iPhone and stated that you are holding
   that phone. A computer never counts; a code you did not enroll is ignored, even if it asked for a check.
2. **Platform agrees.** The phone's own browser reported that platform when it asked (no user agent or model is stored).
3. **Its own push service.** Android over Google's (`fcm.googleapis.com`), iPhone over Apple's (`web.push.apple.com`). A
   "phone" whose push address belongs to the other platform fails. A desktop browser that claims to be a phone and uses the
   same push service (a Mac's Safari uses Apple's, desktop Chrome Google's) cannot be told apart by any server: rule 1, your
   statement, is what excludes it. (Commercial reports the push service; the Personal sender in production does not, and the
   report says so for each Personal check.)
4. **This run.** Sent after the run started; older checks never count. Commercial `activate` applies the same rule to the
   sender's records: one phone's four checks must have been sent within 60 minutes of one another, in the last 48 hours.
5. **Accepted.** The push service answered 2xx. This alone proves nothing about the phone.
6. **Received.** The phone's service worker decrypted the check's one-time value (only that phone holds the key) and sent it
   back when it showed the notification. Only the value's SHA-256 is stored.
7. **Opened.** You tapped the notification on the phone; its service worker sent the value back again.
8. **Repeat recognized.** For the repeat check, the phone reported that it had already shown an identical alert (one
   notification, not two). For the correction, a phone with corrections turned off is "not tested", never a pass.

A platform passes when at least one enrolled phone of that platform passes all four checks in the run. The run passes
when Android **and** iPhone pass. A platform with no enrolled phone is "not tested", and the run fails.

**Simulated delivery never counts.** The existing browser suites (section 4) push to the real service workers through a
stand-in push service or the DevTools protocol, emulate phones by user agent, and never reach Google's or Apple's push
service. Their results appear in the report under their own heading, "Simulated — never counts as physical acceptance",
and no verdict reads them; a test pins that an all-pass simulation with no physical check is a FAIL.

## 3. What was reused, and what was added

| Existing | Reused as |
| --- | --- |
| Personal device checks (`nfl-pool/migrations/007`, `push/app.mjs` `/v1/owner/devices`, `/check`, `/checks`, `/check-confirm`; the service worker's receipts) | unchanged; the contract both apps now share |
| Commercial test alerts and receipts (`20261128`, `/v1/test`, `/v1/ack`, the card's test button) | unchanged; the device checks build on the same one-time-value receipt |
| Maintenance Center Pool Alerts page and API (`alerts.html`, `api/pool-alerts-ops.js`: target switch, tokens from the control key, code-only device list, verdict action) | extended with enrollment, the automatic run and the report; the manual per-check buttons remain |
| Notification telemetry (`status`: `tests7d`/`checks7d`, `latency7d`, `expiredDevices7d`) | copied into each report |
| Existing Playwright suites (Personal `acceptance/pool-alerts-browser.mjs`; Commercial `tests/e2e/final-results.e2e.test.mjs`, `tests/pool-alerts-device.test.mjs`) | run unchanged by the command line's `simulate` step and reported as simulated |

Added, for Commercial only: `migrations/20261129_pool_alerts_device_checks.sql` and its rollback; the sender's four owner
check routes (same fields as Personal); receipts for check alerts and repeat recognition in `service-worker.js`; *Ask for a
device check* on the card (an account that belongs to a pool; the owner's list shows at most 3 devices per account and 50
in all); `activate` now needs, per platform, one phone that passed all four scenarios in one run, instead of two
platform-blind test alerts. Personal needs no change: it already serves the contract.

## 4. Simulated stage (optional, before the phones)

These are the existing suites, run unchanged; their results go into the report as simulated only.

| Suite | Command | Needs |
| --- | --- | --- |
| Personal Pool Alerts in Chrome (Pixel and iPhone user agents, pushes through DevTools) | `node nfl-pool/acceptance/pool-alerts-browser.mjs` | Playwright with Chromium |
| Commercial card, service worker, check receipts | `node --test tests/pool-alerts-device.test.mjs tests/pool-alerts-core.test.mjs` (in `pool-platform/`) | Node 22 |
| Commercial alert card on a simulated iPhone (WebKit) | `E2E_BROWSERS=webkit E2E_DEVICE="iPhone 15" node --test tests/e2e/final-results.e2e.test.mjs` | PostgreSQL and Playwright WebKit |

## 5. Running it

**Maintenance Center (recommended, works from a phone):** Pool Alerts → choose app and environment → Phone acceptance.
Details and every message: smokke-dashboard `docs/POOL_ALERTS_ACCEPTANCE.md`.

**Command line (any Linux, Windows or macOS computer, or a Codespace; Node 20+, no dependencies):** from a smokke-dashboard
checkout, with `POOL_ALERTS_CONTROL_KEY` set in that shell only:

    node scripts/pool-alerts-acceptance.mjs devices --app personal --env staging
    node scripts/pool-alerts-acceptance.mjs run --app personal --env staging --attest-physical-phones \
      --device 7BBP-SBWX=android:"Pixel 9" --device M3DK-BUJE=ios:"iPhone 15" --out ./acceptance-report
    node scripts/pool-alerts-acceptance.mjs simulate --personal-repo ../r88510179-collab.github.io \
      --commercial-repo ../commercial-v1-audit-sandbox --out ./simulated.json

It prints the same *Tap the notification on …* prompts, writes `pool-alerts-acceptance-<app>-<env>-<time>.md` and `.json`,
and exits 0 only on PASS. `--attest-physical-phones` is your statement that every `--device` code is shown on a phone in
your hand; production also needs `--confirm acceptance-production` (`--no-verdict`, `--received-timeout`, `--opened-timeout`,
`--simulated <file>`: smokke-dashboard `docs/POOL_ALERTS_ACCEPTANCE.md`).

## 6. Before it can run against each target

| Target | Ready? | What is missing |
| --- | --- | --- |
| Personal staging and production | yes, once the Maintenance Center change is published | nothing in the Personal app or sender |
| Commercial staging | yes, since 2026-11-29 19:35 UTC | nothing: 20261129 applied and bundle `75b5a947…0184` deployed with `release.mjs upgrade` (catalog `9f3e52c1…`, your token digests kept, group sending off), the Data API's schema cache refreshed, the hosted staging app republished from `0917ec8` (Netlify team login). Each phone signs in with a staging account that belongs to a synthetic pool |
| Commercial production | no | the same, inside the Commercial release (C2), after W7 |

The Maintenance Center change itself is published only on your word (fast-forward of smokke-dashboard `main`, as before).

## 7. Firebase Test Lab and Appium (evaluated, not adopted)

| Question | Finding | Source |
| --- | --- | --- |
| Test Lab on the free Spark plan | 15 test runs a day, of which 5 on physical devices and 10 on virtual devices; no billing account needed | [usage and quotas](https://firebase.google.com/docs/test-lab/usage-quotas-pricing) |
| Can it test a web page or PWA? | No URL mode: every run uploads an app (instrumentation, Robo or game loop); a PWA would need a wrapper APK plus a UI Automator test | [gcloud firebase test android run](https://docs.cloud.google.com/sdk/gcloud/reference/firebase/test/android/run), [troubleshooting](https://firebase.google.com/docs/test-lab/troubleshooting) |
| Chrome web push on Test Lab devices | not documented; devices are wiped after each run, so a phone would have to install, allow and enroll inside every run | [Android get started](https://firebase.google.com/docs/test-lab/android/get-started) |
| iPhone on Test Lab | XCTest only, built with Xcode (`xcodebuild … build-for-testing`): needs a Mac; Appium is not supported on iOS there | [run XCTest](https://firebase.google.com/docs/test-lab/ios/run-xctest), [troubleshooting](https://firebase.google.com/docs/test-lab/troubleshooting) |
| Its future | deprecated; fully shut down on 30 September 2027; the replacement (Developer Device Platform) requires billing | [migration guide](https://firebase.google.com/docs/test-lab/migrate), [migration FAQ](https://firebase.google.com/docs/test-lab/migrate-faq) |
| Appium on iPhone without a Mac | Linux/Windows support is limited: real devices only, iOS 18+, and WebDriverAgent must be prebuilt and signed; free signing goes through Xcode (7-day profiles, 3 devices) | [non-macOS hosts](https://appium.github.io/appium-xcuitest-driver/latest/guides/non-macos-hosts/), [provisioning](https://appium.github.io/appium-xcuitest-driver/latest/getting-started/provisioning-profile/), [Apple memberships](https://developer.apple.com/support/compare-memberships/) |
| Automating Add to Home Screen, the iPhone permission prompt, or tapping its notification | no supported route found; Safari's Web Inspector needs a Mac; push permission must come from a user tap | [WebKit: web push for web apps](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/), [Apple: inspecting iOS](https://developer.apple.com/documentation/safari-developer-tools/inspecting-ios) |
| Appium on Android from Linux | works over USB or Android 11+ wireless debugging: opens Chrome, taps Allow, reads and taps notifications; free (Apache-2.0) | [UiAutomator2 driver](https://appium.github.io/appium-uiautomator2-driver/latest/getting-started/), [execute methods](https://appium.github.io/appium-uiautomator2-driver/latest/reference/execute-methods/), [adb](https://developer.android.com/tools/adb) |
| Does either prove delivery better than the phone's own receipt? | no: the receipt already proves the phone decrypted and showed it; Test Lab would test Google's phones, not yours; an automated tap proves the automation, not that a person saw it | [Notifications standard](https://notifications.spec.whatwg.org/) |

**Decision.** Neither is adopted. Test Lab cannot reach an iPhone without a Mac, has no URL mode, wipes the device each run,
allows 5 physical runs a day and is being shut down. Appium cannot drive an iPhone without a Mac-built, Apple-signed
WebDriverAgent. On Android, Appium (or plain `adb`) could replace your four taps, but only after you enable Developer
options and wireless debugging and keep a computer on the same Wi-Fi: more setup than the taps it saves, and an automated
tap would no longer show that a person saw the notification. The iPhone's Add to Home Screen, permission prompt and taps
remain yours; everything else is automated by the procedure above.
