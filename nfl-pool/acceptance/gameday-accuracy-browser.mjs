// Gameday accuracy, in a real Chromium (synthetic data, no network): what a person sees in each state of a week, on an emulated
// phone and at desktop width. The real files of a checkout are served at the production origin through request interception, and
// Neon, the score feed and the logos are answered from synthetic-week.mjs. For each state (not started; some games final and none
// being played; a game being played beside a suspended and a postponed one; a game last seen in progress that the page can no
// longer verify; every game final) it checks the top line, the football field on Home (its answer, how its places are to be read,
// and that nothing on it lies over anything), Standings, Games, Picks and the picture that is shared, that nothing is called live
// when nothing is, and that no word is cut off. The words are page-reads.mjs's STATES, which acceptance-reads.test.mjs holds to
// the same page in Node. Less motion is asked for, so the field is at rest; how it moves is live-field-browser.mjs's.
//
//   node nfl-pool/acceptance/gameday-accuracy-browser.mjs [--root <checkout>] [--screenshots <dir>] [--axe <axe.min.js>]
//
// --axe: a copy of axe-core's axe.min.js (not a dependency of this repository); when given, every state is also run through its
// WCAG 2 A/AA rules and must have no violation. Screenshots are for a person to look at; they are never part of a result.
// SIMULATED, stated plainly: a phone here is a viewport, a touch flag and a user agent in Chromium; no device, no Safari.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdirSync, readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {ORIGIN, FEEDS, serveSite} from './synthetic-week.mjs';
import {PARTS, READS, SCREENS, SHARED, STATES, fieldBoxes, fieldFaults, measure, saysLive} from './page-reads.mjs';

const require = createRequire(import.meta.url);
const {chromium} = require('playwright');
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const ROOT = resolve(arg('root', fileURLToPath(new URL('../../', import.meta.url))));
const SHOTS = arg('screenshots', null), AXE = arg('axe', null) ? readFileSync(resolve(arg('axe')), 'utf8') : null;
if (SHOTS) mkdirSync(SHOTS, {recursive: true});

const failures = [];
let passed = 0;
const check = async (name, fn) => { try { await fn(); passed++; console.log(`  ok   ${name}`); } catch (error) { failures.push(`${name}: ${error?.message || error}`); console.log(`  FAIL ${name}\n       ${String(error?.message || error).split('\n')[0]}`); } };
const PHONE = {viewport: {width: 390, height: 844}, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36'};
const DESKTOP = {viewport: {width: 1280, height: 900}, deviceScaleFactor: 1};

// A page in a state of the week. phase: the feed can change under it (a refresh then picks the new one up).
async function open(browser, {feed, device = PHONE, theme = 'light'}) {
  const context = await browser.newContext({...device, serviceWorkers: 'block', colorScheme: theme, timezoneId: 'America/New_York', locale: 'en-US', reducedMotion: 'reduce'});
  await context.addInitScript(() => { try { localStorage.setItem('poolcenter.tour.v1', 'seen'); } catch {} });
  const phase = {feed};
  await serveSite(context, {root: ROOT, feed: () => FEEDS[phase.feed](), field: 120});
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(String(e.message || e)));
  await page.goto(`${ORIGIN}/nfl-pool/?view=home`, {waitUntil: 'load'});
  await page.waitForFunction(READS.ready, null, {timeout: 30000});
  // The field on Home lays itself out a frame after Home comes into sight (football-field.js, resize): it is awaited there.
  const laid = () => page.waitForFunction(READS.laid, null, {timeout: 8000});
  await laid();
  const go = async view => { for (const to of [SCREENS[view], view].filter(Boolean)) await page.locator(`[data-view-target="${to}"]:visible`).first().click(); assert.equal(await page.locator('body').getAttribute('data-view'), view); await page.waitForTimeout(250); if (view === 'home') await laid(); };
  const refresh = async next => { phase.feed = next; await go('games'); await page.click(PARTS.games.refresh); await page.waitForTimeout(1200); };
  return {context, page, errors, refresh, go};
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({path: join(SHOTS, `${name}.png`)}); };
async function axe(page, name) {
  if (!AXE) return;
  await page.addScriptTag({content: AXE});
  const result = await page.evaluate(() => axe.run(document, {runOnly: {type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']}}));
  assert.deepEqual(result.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).slice(0, 3).join(' | ')}`), [], `${name}: axe-core violations`);
}

const browser = await chromium.launch();
console.log(`Gameday accuracy browser pass (Chromium ${browser.version()}), files from ${ROOT}`);

// ---- Each state, as page-reads.mjs has it in words: on a phone in light, and at desktop width in dark.
for (const [device, theme, where] of [[PHONE, 'light', 'phone'], [DESKTOP, 'dark', 'desktop, dark']]) for (const [name, want] of Object.entries(STATES)) {
  await check(`${name}, ${where}: the top line, the field on Home, Standings, Games and Picks say this state of the week and no other`, async () => {
    const {context, page, errors, refresh, go} = await open(browser, {feed: name === 'duplicate' ? 'live' : name, device, theme});
    if (name === 'duplicate') await refresh('duplicate');
    const screen = async view => {
      await go(view);
      if (!want.live) assert.deepEqual(saysLive(await page.evaluate(() => document.body.innerText)), [], `${view}: nothing is called live`);
      assert.deepEqual((await page.evaluate(measure)).bad, [], view);
      await shot(page, `${view}-${name}-${device === PHONE ? 'phone' : 'desktop'}`); await axe(page, `${view}, ${name}`);
    };
    await screen('home');
    assert.match(await page.evaluate(READS.status), want.status); assert.equal(await page.evaluate(READS.live), want.live); assert.equal(await page.evaluate(READS.progress), want.progress);
    const field = await page.evaluate(READS.field); assert.deepEqual([field.answer, field.stands, field.tour, field.balls.length], [...want.field, 'off', 4], 'the field on Home');
    assert.deepEqual(fieldFaults(await page.evaluate(fieldBoxes)), [], 'the field on Home');
    await screen('standings');
    const stand = await page.evaluate(READS.stand); assert.equal(stand.zone, want.stand[0]); assert.match(stand.first, want.stand[1]); assert.match(stand.note, want.stand[2]); assert.match(stand.why, want.stand[3]);
    await screen('games');
    const games = await page.evaluate(READS.games); assert.deepEqual([games.now.length, games.soon, games.final, games.live], [...want.games, want.live]);
    await screen('picks');
    assert.deepEqual(await page.evaluate(READS.picks), {names: ['D.C.', 'JC', 'DJS', 'Thaddeus'], groups: want.picks});
    assert.deepEqual(errors, []); await context.close();
  });
}

// ---- The picture that is shared says the same state, in the words of its card.
for (const [name, words] of Object.entries(SHARED)) await check(`${name}, shared: the card says so`, async () => {
  const {context, page, errors, go} = await open(browser, {feed: name});
  await go('share'); await page.click(PARTS.share.standings);
  await page.waitForSelector('.share-dialog[open] .share-image:not([hidden])', {timeout: 20000});
  const alt = await page.getAttribute('.share-image', 'alt');
  assert.match(alt, words); if (!STATES[name].live) assert.doesNotMatch(alt, /\bLIVE\b/);
  assert.deepEqual((await page.evaluate(measure)).bad, []);
  await shot(page, `share-${name}`); assert.deepEqual(errors, []); await context.close();
});

await browser.close();
console.log(`\n${passed} passed, ${failures.length} failed${AXE ? ' (axe-core WCAG 2 A/AA run on every state)' : ' (axe-core not run: pass --axe <axe.min.js>)'}`);
if (failures.length) { console.error(`\n${failures.join('\n')}`); process.exit(1); }
