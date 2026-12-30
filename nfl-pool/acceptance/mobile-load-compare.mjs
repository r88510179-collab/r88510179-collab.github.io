// Mobile load comparison (Chromium, synthetic data, no network): the same pages of two checkouts of Pool Center, loaded the same
// way on an emulated phone, so a change can be shown not to slow the first load. Every file is served from the checkout at the
// production origin through request interception; Neon (anonymous token, Data API) and the score feed are answered from a
// synthetic week of 14 games and a field of 600 stored entries (synthetic-week.mjs). Nothing leaves the machine and nothing
// private is used.
//
//   node nfl-pool/acceptance/mobile-load-compare.mjs --base <checkout-A> --candidate <checkout-B> [--runs 9] [--cpu 4]
//        [--rtt 100] [--down 9000] [--field 600] [--scenarios home-pre,home-live,picks-live] [--out result.json]
//
// A checkout is a directory that holds nfl-pool/ (for a previous commit: `git archive <sha> --prefix=before/ | tar -x -C /tmp`).
// SIMULATED, stated plainly: the phone is a viewport, a user agent and a CPU slowdown (Emulation.setCPUThrottlingRate); the link
// is modelled by delaying each response by one round trip plus its share of one shared downlink, so both checkouts see exactly
// the same network. Service workers are blocked so a first load is measured on its own. It is Chromium, not a device.
// Order and noise: each round loads every condition once in a rotating order, and the first round is discarded as a warm-up.
// "base-again" is the base checkout a second time (an A/A control): a difference smaller than the one between base and
// base-again is noise.
// Two moments are timed for the standings, because the two versions draw them differently. "On screen" is the first draw that
// shows a leader: a version from before data-pool-state draws every record as 0-0 at that point, one with it keeps a placeholder
// until the page has asked for the scores. "With the scores in" is the same moment for both: the page's own feed line has
// stopped saying Connecting or Updating, so the records are the week's. Compare versions by the second.
import {createRequire} from 'node:module';
import {existsSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {ORIGIN, serveSite} from './synthetic-week.mjs';

const require = createRequire(import.meta.url);
const {chromium} = require('playwright');
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
if (!arg('base') || !arg('candidate')) { console.error('usage: node nfl-pool/acceptance/mobile-load-compare.mjs --base <checkout> --candidate <checkout> [--runs 9] [--cpu 4] [--rtt 100] [--down 9000] [--field 600] [--scenarios home-pre,home-live,picks-live] [--out result.json]'); process.exit(2); }
const BASE = resolve(arg('base')), CANDIDATE = resolve(arg('candidate'));
const RUNS = Number(arg('runs', 9)), CPU = Number(arg('cpu', 4)), RTT = Number(arg('rtt', 100)), DOWN_KBPS = Number(arg('down', 9000)), FIELD = Number(arg('field', 600));
const OUT = arg('out', null), WANT = arg('scenarios', 'home-pre,home-live,picks-live').split(',');
for (const [name, dir] of [['--base', BASE], ['--candidate', CANDIDATE]]) if (!existsSync(join(dir, 'nfl-pool', 'index.html'))) { console.error(`${name} must be a checkout that holds nfl-pool/index.html (got ${dir})`); process.exit(2); }

const SCENARIOS = {
  'home-pre': {feed: 'pre', path: '/nfl-pool/?view=home', ready: ['standings', 'scored']},            // a week that has not started
  'home-live': {feed: 'live', path: '/nfl-pool/?view=home', ready: ['standings', 'scored']},          // finals, a game being played, one suspended, one postponed
  'picks-live': {feed: 'live', path: '/nfl-pool/?view=picks', ready: ['standings', 'scored', 'board']} // the Pick Board of the same week
};

// ---- Measuring. A condition is one checkout; a run is one cold load in a fresh context.
const probe = () => {
  const m = window.__perf = {fcp: 0, lcp: 0, cls: 0, longTasks: [], ready: {}};
  const watch = (type, fn) => { try { new PerformanceObserver(list => list.getEntries().forEach(fn)).observe({type, buffered: true}); } catch {} };
  watch('paint', e => { if (e.name === 'first-contentful-paint') m.fcp = e.startTime; });
  watch('largest-contentful-paint', e => { m.lcp = e.startTime; });
  watch('layout-shift', e => { if (!e.hadRecentInput) m.cls += e.value; });
  watch('longtask', e => { m.longTasks.push(e.duration); });
  // Either page: the one with a leader's name on Home (#leaderName), or the one where Your four, the race or Picks is drawn.
  const has = part => !!document.querySelector(part);
  const shown = () => (document.body?.dataset?.poolState ?? 'ready') === 'ready' && ((document.getElementById('leaderName')?.textContent || '').trim().replace('—', '') !== '' || has('#homeFour .sc-four') || has('#standFour .sc-four') || has('#picksGrid .pk-game'));
  const line = () => (document.getElementById('sync') || document.querySelector('.sc-line-says'))?.textContent.trim() || '';
  const tests = {
    standings: shown,
    scored: () => shown() && !/^(?:Connecting|Updating|Loading|Getting|$)/.test(line()),
    board: () => has('#picksBoard .pm-card') || has('#picksGrid .pk-game')
  };
  const check = () => { for (const [name, test] of Object.entries(tests)) if (m.ready[name] === undefined) { try { if (test()) m.ready[name] = performance.now(); } catch {} } };
  new MutationObserver(check).observe(document, {childList: true, subtree: true, characterData: true, attributes: true});
  const tick = () => { check(); requestAnimationFrame(tick); }; requestAnimationFrame(tick);
};
const median = a => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };
const quantile = (a, q) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : NaN; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function load(browser, tree, name) {
  const sc = SCENARIOS[name], context = await browser.newContext({viewport: {width: 390, height: 844}, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block',
    userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36'});
  const stats = {requests: 0, bytes: 0, appBytes: 0};
  let linkFree = 0;
  // One shared downlink: a response starts after one round trip or when the link is free, and holds it for its own bytes.
  const arrive = bytes => { const now = Date.now(), start = Math.max(now + RTT, linkFree), end = start + bytes * 8 / DOWN_KBPS; linkFree = end; return Math.max(0, end - now); };
  await serveSite(context, {root: tree, feed: sc.feed, field: FIELD, delay: bytes => sleep(arrive(bytes)), stats});
  const page = await context.newPage(), cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  await cdp.send('Emulation.setCPUThrottlingRate', {rate: CPU});
  await page.addInitScript(probe);
  // The four cards of a first visit stand over the newer page; both are timed as somebody who has seen them.
  await page.addInitScript(() => { try { localStorage.setItem('poolcenter.tour.v1', 'seen'); } catch {} });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message || e)));
  await page.goto(`${ORIGIN}${sc.path}`, {waitUntil: 'load', timeout: 120000});
  await page.waitForFunction(ready => ready.every(k => window.__perf.ready[k] !== undefined), sc.ready, {timeout: 120000, polling: 100});
  await sleep(1200); // let layout shifts and the last paint settle
  const result = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0], m = window.__perf;
    return {fcp: m.fcp, lcp: m.lcp, cls: m.cls, dcl: nav.domContentLoadedEventEnd, load: nav.loadEventEnd, standings: m.ready.standings ?? NaN, scored: m.ready.scored ?? NaN, board: m.ready.board ?? NaN,
      tbt: m.longTasks.reduce((n, d) => n + Math.max(0, d - 50), 0), longTasks: m.longTasks.length};
  });
  const perf = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x => [x.name, x.value]));
  await context.close();
  return {...result, script: perf.ScriptDuration * 1000, layout: perf.LayoutDuration * 1000, style: perf.RecalcStyleDuration * 1000, task: perf.TaskDuration * 1000,
    heapMB: perf.JSHeapUsedSize / 1048576, nodes: perf.Nodes, requests: stats.requests, bytes: stats.bytes, appBytes: stats.appBytes, errors: errors.length};
}

// ---- The run: every condition once a round, in a rotating order; round 0 is the warm-up.
const CONDITIONS = [['base', BASE], ['candidate', CANDIDATE], ['base-again', BASE]];
const METRICS = [['fcp', 'First Contentful Paint (ms)'], ['lcp', 'Largest Contentful Paint (ms)'], ['standings', 'Standings on screen (ms)'], ['scored', 'Standings with the scores in (ms)'], ['board', 'Pick Board on screen (ms)'], ['load', 'load event (ms)'],
  ['tbt', 'Total Blocking Time (ms)'], ['script', 'Script time (ms)'], ['layout', 'Layout time (ms)'], ['style', 'Style recalculation (ms)'], ['cls', 'Layout shift'], ['heapMB', 'JS heap (MB)'], ['requests', 'Requests'], ['bytes', 'Bytes transferred']];
const browser = await chromium.launch();
const data = {};
console.log(`mobile load comparison: ${RUNS} measured runs per condition after a warm-up, CPU ${CPU}x slower, ${RTT} ms round trip, ${DOWN_KBPS / 1000} Mbps shared downlink, field of ${FIELD}`);
for (const name of WANT) {
  if (!SCENARIOS[name]) { console.error(`unknown scenario ${name}`); process.exit(2); }
  data[name] = Object.fromEntries(CONDITIONS.map(([c]) => [c, []]));
  for (let round = 0; round <= RUNS; round++) {
    const order = CONDITIONS.map((_, i) => CONDITIONS[(i + round) % CONDITIONS.length]);
    for (const [cname, tree] of order) { const r = await load(browser, tree, name); if (round > 0) data[name][cname].push(r); }
    process.stdout.write(`  ${name}: round ${round}/${RUNS}\r`);
  }
  process.stdout.write('\n');
}
await browser.close();

// ---- The report: medians, the 90th percentile, and what separates the checkouts against what separates base from itself.
const fmt = (v, d = 0) => Number.isFinite(v) ? v.toFixed(d) : '—';
const report = {settings: {runs: RUNS, cpuSlowdown: CPU, rttMs: RTT, downKbps: DOWN_KBPS, field: FIELD}, scenarios: {}};
const lines = [];
for (const name of WANT) {
  lines.push('', `### ${name}`, '', '| metric | base median | candidate median | Δ candidate − base | base again − base (noise) | candidate p90 | base p90 |', '|---|---:|---:|---:|---:|---:|---:|');
  report.scenarios[name] = {};
  const errors = Object.values(data[name]).flat().reduce((n, r) => n + r.errors, 0);
  for (const [key, label] of METRICS) {
    const col = c => data[name][c].map(r => r[key]).filter(Number.isFinite);
    const [b, c, a] = [col('base'), col('candidate'), col('base-again')], d = key === 'cls' ? 4 : key === 'heapMB' ? 1 : 0;
    if (!b.length && !c.length) continue;
    const row = {base: median(b), candidate: median(c), baseAgain: median(a), baseP90: quantile(b, 0.9), candidateP90: quantile(c, 0.9)};
    report.scenarios[name][key] = row;
    lines.push(`| ${label} | ${fmt(row.base, d)} | ${fmt(row.candidate, d)} | ${fmt(row.candidate - row.base, d)} | ${fmt(row.baseAgain - row.base, d)} | ${fmt(row.candidateP90, d)} | ${fmt(row.baseP90, d)} |`);
  }
  lines.push('', `Page errors during these loads: ${errors}.`);
  report.scenarios[name].pageErrors = errors;
}
console.log(lines.join('\n'));
if (OUT) writeFileSync(OUT, JSON.stringify(report, null, 2));
