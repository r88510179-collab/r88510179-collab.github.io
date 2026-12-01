// Gameday accuracy, in a real Chromium (synthetic data, no network): the corrected game and week states as a person sees and
// hears them, on an emulated phone and at desktop width. The real files of a checkout are served at the production origin
// through request interception, and Neon, the score feed and the logos are answered from synthetic-week.mjs. For each state of a
// week (not started; some games final and none being played; a game being played beside a suspended and a postponed one; a
// game last seen in progress that the page can no longer verify; every game final) it checks what the feed line, Home, the
// Pick Board (its cards, spoken names, filters and counts) and the Share dialog say, and that nothing is wider than the screen.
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
async function open(browser, {feed, view = 'home', device = PHONE, theme = 'light'}) {
  const context = await browser.newContext({...device, serviceWorkers: 'block', colorScheme: theme});
  const phase = {feed};
  await serveSite(context, {root: ROOT, feed: () => FEEDS[phase.feed](), field: 120});
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(String(e.message || e)));
  await page.goto(`${ORIGIN}/nfl-pool/?view=${view}`, {waitUntil: 'load'});
  await page.waitForFunction(() => document.body.dataset.poolState === 'ready' && (document.getElementById('leaderName')?.textContent || '').replace('—', '').trim() !== '', null, {timeout: 30000});
  if (view === 'picks' && device === PHONE) await page.waitForSelector('#picksBoard .pm-card', {state: 'attached', timeout: 15000});
  const refresh = async next => { phase.feed = next; await page.evaluate(() => document.getElementById('refresh').click()); await page.waitForTimeout(600); await page.waitForFunction(() => /^(?:Updated|INCOMPLETE|DELAYED)/.test(document.getElementById('sync').textContent), null, {timeout: 15000}); };
  return {context, page, errors, refresh, phase};
}
const text = (page, selector) => page.evaluate(sel => document.querySelector(sel)?.textContent.trim() ?? null, selector);
const visible = page => page.evaluate(() => document.body.innerText);
// Nothing on the page may call a week or a game live when it is not: the capital word, anywhere a person can read it. The one
// line that may read LIVE is the label of the Live figure (the page upper-cases it), which counts the games being played and
// says 0 when there are none; the footer's "ESPN live scoreboard" names a source and is lower case.
const LIVE_WORD = /\bLIVE\b/;
const liveLines = text => text.split('\n').filter(line => LIVE_WORD.test(line) && line.trim() !== 'LIVE');
const pick = (page, n) => page.evaluate(i => { const c = document.querySelector(`#picksBoard .pm-card[data-game="${i}"]`); return c ? {label: c.getAttribute('aria-label'), kind: c.className.match(/pm-kind-(\w+)/)?.[1], pill: c.querySelector('.pm-status')?.textContent, moment: c.querySelector('.pm-moment')?.textContent ?? null, flags: [...c.querySelectorAll('.pm-flag')].map(f => f.textContent)} : null; }, n);
const shown = page => page.evaluate(() => [...document.querySelectorAll('#picksBoard .pm-card')].map(c => Number(c.dataset.game)));
const counts = page => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-picks-count]')].map(b => [b.dataset.picksCount, b.textContent])));
const noOverflow = page => page.evaluate(() => ({scroll: document.documentElement.scrollWidth, width: window.innerWidth}));
const shot = async (page, name) => { if (SHOTS) await page.screenshot({path: join(SHOTS, `${name}.png`)}); };
async function axe(page, name) {
  if (!AXE) return;
  await page.addScriptTag({content: AXE});
  const result = await page.evaluate(() => axe.run(document, {runOnly: {type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']}}));
  assert.deepEqual(result.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).slice(0, 3).join(' | ')}`), [], `${name}: axe-core violations`);
}

const browser = await chromium.launch();
console.log(`Gameday accuracy browser pass (Chromium ${browser.version()}), files from ${ROOT}`);

// ---- A week that has not started.
await check('not started: the feed line is about the feed, the week says NOT STARTED, nothing is called live, no rank is claimed', async () => {
  const {context, page, errors} = await open(browser, {feed: 'pre'});
  assert.match(await text(page, '#sync'), /^Updated (?:just now|\d+s ago)$/);
  assert.equal(await text(page, '[data-dash-contest="pickem"] .dash-status'), 'NOT STARTED');
  assert.equal(await text(page, '#dash-standings-title'), 'Standings');
  assert.equal(await text(page, '#leaderNote'), 'No game is final yet. Standings count final results only.');
  assert.deepEqual([await text(page, '#finals'), await text(page, '#liveCount')], ['0/14', '0']);
  assert.deepEqual(liveLines(await visible(page)), [], 'no visible LIVE but the label of a Live figure that says 0');
  assert.doesNotMatch(await text(page, '#homeStandings'), /1ST POSSIBLE|Top \d+%|field lead|Best-case/);
  const {scroll, width} = await noOverflow(page); assert(scroll <= width, `nothing wider than the screen (${scroll} > ${width})`);
  await shot(page, 'home-not-started'); await axe(page, 'home, not started');
  assert.deepEqual(errors, []); await context.close();
});
await check('not started, on the Pick Board: every game is upcoming and none is live', async () => {
  const {context, page, errors} = await open(browser, {feed: 'pre', view: 'picks'});
  assert.deepEqual(await counts(page), {all: '14', final: '0', live: '0', upcoming: '14'});
  assert.equal((await shown(page)).length, 14);
  for (const i of [0, 6, 13]) assert.deepEqual((({kind, pill}) => [kind, pill])(await pick(page, i)), ['upcoming', 'UPCOMING']);
  assert.deepEqual(liveLines(await visible(page)), []);
  await shot(page, 'picks-not-started'); await axe(page, 'picks, not started'); assert.deepEqual(errors, []); await context.close();
});
await check('not started, shared: the card says NOT STARTED', async () => {
  const {context, page, errors} = await open(browser, {feed: 'pre'});
  await page.waitForSelector('[data-share-card="pickem"]:not([hidden])', {state: 'attached', timeout: 15000});
  await page.click('.dash-share-summary'); await page.click('[data-share-card="pickem"]');
  await page.waitForSelector('.share-dialog[open] .share-image:not([hidden])', {timeout: 20000});
  const alt = await page.getAttribute('.share-image', 'alt');
  assert.match(alt, /NOT STARTED — 0 of 14 games final/); assert.doesNotMatch(alt, /IN PROGRESS|\bLIVE\b/);
  await shot(page, 'share-not-started'); assert.deepEqual(errors, []); await context.close();
});

// ---- Some games final and none being played: the week is in progress; the standings are live, the leader has a rank.
await check('between games: IN PROGRESS, Live Standings, the Live figure is 0, the leader sentence gives two facts', async () => {
  const {context, page, errors} = await open(browser, {feed: 'between'});
  assert.equal(await text(page, '[data-dash-contest="pickem"] .dash-status'), 'IN PROGRESS');
  assert.equal(await text(page, '#dash-standings-title'), 'Live Standings');
  assert.equal(await text(page, '#liveCount'), '0');
  assert.match(await text(page, '#leaderNote'), /^(?:\d+ tracked entries tied · )?Overall (?:#|T-)\d+ of 124 · (?:best case (?:#|T-)\d+ · up to \d+ wins|ELIMINATED · max \d+ wins, best case (?:#|T-)\d+|TB PENDING · best case (?:#|T-)\d+, tiebreak not projected)\.$/);
  assert.doesNotMatch(await text(page, '#leaderNote'), /Top \d+%|at the field lead|1ST POSSIBLE/);
  assert.match(await text(page, '#sync'), /^Updated /);
  await shot(page, 'home-between-games'); await axe(page, 'home, between games'); assert.deepEqual(errors, []); await context.close();
});

// ---- A game being played beside a suspended one and a postponed one.
await check('a suspended and a postponed game: INCOMPLETE, the Live figure counts the one game being played and names the rest', async () => {
  const {context, page, errors} = await open(browser, {feed: 'live'});
  assert.match(await text(page, '#sync'), /^INCOMPLETE · Updated (?:just now|\d+s ago) · 2 warnings$/, 'one warning for each halted game');
  assert.equal(await text(page, '[data-dash-contest="pickem"] .dash-status'), 'INCOMPLETE');
  assert.equal(await text(page, '#dash-standings-title'), 'Standings');
  assert.deepEqual([await text(page, '#liveCount'), await text(page, '#liveNote')], ['1', '1 halted']);
  assert.match(await text(page, '[data-dash-contest="pickem"] .dash-contest-facts'), /Games 5\/14 final · 1 live · 1 halted/);
  await shot(page, 'home-halted'); await axe(page, 'home, halted'); assert.deepEqual(errors, []); await context.close();
});
await check('the Pick Board says a halted game by its own word, aloud and drawn; no kickoff; never live or upcoming; filters and counts follow', async () => {
  const {context, page, errors} = await open(browser, {feed: 'live', view: 'picks'});
  assert.deepEqual(await counts(page), {all: '14', final: '5', live: '1', upcoming: '6'}, 'the game being played; the suspended and the postponed are in neither count');
  const played = await pick(page, 5), suspended = await pick(page, 6), postponed = await pick(page, 7);
  assert.deepEqual([played.label, played.kind, played.pill], ['GB at CHI, LIVE', 'live', 'LIVE']);
  assert.deepEqual([suspended.label, suspended.kind, suspended.pill, suspended.flags, suspended.moment], ['DET at MIN, SUSPENDED', 'halted', 'SUSPENDED', ['NOT GRADED'], null]);
  assert.deepEqual([postponed.label, postponed.kind, postponed.pill, postponed.flags, postponed.moment], ['ATL at NO, POSTPONED', 'halted', 'POSTPONED', ['NOT GRADED'], null]);
  assert.match(await text(page, '[data-picks-note]'), /^All 4 entries · 14 of 14 games · 2 HALTED shown in every status filter$/);
  await page.click('[data-picks-status="live"]');
  assert.deepEqual((await shown(page)).filter(i => i >= 5 && i <= 7), [5, 6, 7], 'Live: the game being played, then the two that are not');
  assert.equal((await shown(page)).length, 3, 'and nothing that is final or still to come');
  await page.click('[data-picks-status="upcoming"]');
  assert.deepEqual((await shown(page)).includes(5), false, 'Upcoming never lists the game being played'); assert.equal((await shown(page)).includes(7), true);
  await page.click('[data-picks-status="final"]'); assert.deepEqual((await shown(page)).filter(i => i >= 5 && i <= 7), [6, 7], 'Final: the two halted games ride along, the live one does not');
  await page.click('[data-picks-status="all"]');
  const {scroll, width} = await noOverflow(page); assert(scroll <= width, `nothing wider than the screen (${scroll} > ${width})`);
  await shot(page, 'picks-halted'); await axe(page, 'picks, halted'); assert.deepEqual(errors, []); await context.close();
});
await check('shared with a halted game: the card says INCOMPLETE and says the game apart', async () => {
  const {context, page, errors} = await open(browser, {feed: 'live'});
  await page.waitForSelector('[data-share-card="pickem"]:not([hidden])', {state: 'attached', timeout: 15000});
  await page.click('.dash-share-summary'); await page.click('[data-share-card="pickem"]');
  await page.waitForSelector('.share-dialog[open] .share-image:not([hidden])', {timeout: 20000});
  const alt = await page.getAttribute('.share-image', 'alt');
  assert.match(alt, /INCOMPLETE — .*5 of 14 games final · 1 in progress · 1 halted/); assert.doesNotMatch(alt, /\bLIVE\b|2 in progress/);
  assert.deepEqual(errors, []); await context.close();
});

// ---- A game last seen in progress that the feed then reports twice.
await check('a game the page can no longer verify is NOT VERIFIED, not LIVE, on the board and in the Live figure', async () => {
  const {context, page, errors, refresh} = await open(browser, {feed: 'live', view: 'picks'});
  await refresh('duplicate');
  const bad = await pick(page, 6);
  assert.deepEqual([bad.label, bad.kind, bad.pill], ['DET at MIN, NOT VERIFIED', 'unverified', 'NOT VERIFIED']);
  assert.equal(await text(page, '#liveCount'), '1', 'one game is being played');
  const c = await counts(page); assert.equal(c.live, '1');
  assert.match(await text(page, '[data-picks-note]'), /^All 4 entries · 14 of 14 games · 2 HALTED\/NOT VERIFIED shown in every status filter$/, 'the postponed game and the one that cannot be verified, each named');
  await shot(page, 'picks-unverified'); assert.deepEqual(errors, []); await context.close();
});

// ---- A week that is over.
await check('every game final: FINAL, Final Standings, nothing live, the leader sentence says the final place', async () => {
  const {context, page, errors} = await open(browser, {feed: 'final'});
  assert.equal(await text(page, '[data-dash-contest="pickem"] .dash-status'), 'FINAL');
  assert.equal(await text(page, '#dash-standings-title'), 'Final Standings');
  assert.match(await text(page, '#sync'), /^Updated (?:just now|\d+s ago)$/, 'the feed line still says only that the feed is fresh');
  assert.equal(await text(page, '#liveCount'), '0');
  assert.match(await text(page, '#leaderNote'), /Overall (?:#|T-)\d+ of 124 · (?:FIELD WINNER|ELIMINATED · max \d+ wins, best case (?:#|T-)\d+)\.$|^\d+ tracked entries tied · /);
  assert.deepEqual(liveLines(await visible(page)), [], 'no visible LIVE but the label of a Live figure that says 0');
  await shot(page, 'home-final'); await axe(page, 'home, final'); assert.deepEqual(errors, []); await context.close();
});

// ---- Desktop and the dark theme: the same words, the same layout.
await check('desktop, dark: Home says the same, and the standings table and the chip stay inside the page', async () => {
  const {context, page, errors} = await open(browser, {feed: 'live', device: DESKTOP, theme: 'dark'});
  assert.equal(await text(page, '[data-dash-contest="pickem"] .dash-status'), 'INCOMPLETE');
  assert.deepEqual([await text(page, '#liveCount'), await text(page, '#liveNote')], ['1', '1 halted']);
  const {scroll, width} = await noOverflow(page); assert(scroll <= width, `nothing wider than the screen (${scroll} > ${width})`);
  await shot(page, 'home-halted-desktop-dark'); await axe(page, 'desktop dark, halted'); assert.deepEqual(errors, []); await context.close();
});

await browser.close();
console.log(`\n${passed} passed, ${failures.length} failed${AXE ? ' (axe-core WCAG 2 A/AA run on every state)' : ' (axe-core not run: pass --axe <axe.min.js>)'}`);
if (failures.length) { console.error(`\n${failures.join('\n')}`); process.exit(1); }
