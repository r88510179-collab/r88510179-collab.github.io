// Commercial Pool Alerts monitor, unit level: no network. Health/status answers, recovery with the monitor token only,
// least privilege and the one-issue alerting are played against stand-ins (token derivation: release-lib.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {TARGETS, scheduleGapMs, assess, signature, planIssue, issueBody, checkAll, manageIssue, summary} from './monitor.mjs';
import {TARGETS as RELEASE_TARGETS} from './release-targets.mjs';
import {deriveToken} from './release-lib.mjs';

const NOW = Date.parse('2026-11-27T06:47:00Z');
const ago = min => new Date(NOW - min * 60000).toISOString();
const production = TARGETS.find(t => t.environment === 'production'), staging = TARGETS.find(t => t.environment === 'staging');
const healthy = environment => ({status: 200, data: {service: 'pool-platform-alerts', environment, version: 'abc1234', sendingConfigured: true, monitorTokenConfigured: true}});
// The Commercial status report (pool_platform_alerts.status()): devices, lastRuns, problems7d, oldestWaiting.
const report = (environment, extra = {}) => ({status: 200, data: {environment, sendingEnabled: true, devices: {active: 4}, problems7d: {}, oldestWaiting: null,
  lastRuns: [{trigger: 'cron', startedAt: ago(4), outcome: 'ok'}], lastOkRunAt: ago(4), lastCronRunAt: ago(4), eventsWaiting: 0, expiredDevices7d: 0, ...extra}});
const alerts = r => r.problems.filter(p => p.severity === 'alert').map(p => p.code);
const KEY = Buffer.alloc(32, 6).toString('base64url');

test('targets: the Commercial senders of release-targets.mjs, with their schedules', () => {
  assert.deepEqual(TARGETS.map(t => `${t.app}/${t.environment}`), ['commercial/production', 'commercial/staging']);
  for (const t of TARGETS) {
    assert.equal(t.url, RELEASE_TARGETS[t.environment].sender.url, 'one source for the sender URLs');
    assert.match(t.url, /^https:\/\/br-[a-z0-9-]+-poolalerts\.compute\.c-\d+\.us-east-2\.aws\.neon\.tech$/);
  }
  assert.equal(scheduleGapMs(production.cron), 1800000);
  assert.equal(scheduleGapMs(staging.cron), 3600000);
});

test('healthy, paused before activation, or not deployed yet: nothing needs the owner', () => {
  assert.deepEqual(alerts(assess(production, {health: healthy('production'), status: report('production')}, NOW)), []);
  const paused = assess(production, {health: healthy('production'), status: report('production', {sendingEnabled: false})}, NOW);
  assert.deepEqual(alerts(paused), []);
  assert(paused.problems.some(p => p.code === 'group-sending-paused' && p.severity === 'info'));
  const missing = assess(production, {health: {status: 404, data: null}, status: null}, NOW);
  assert.equal(missing.deployed, false);
  assert.deepEqual(alerts(missing), []);
  assert.deepEqual(assess(production, {health: healthy('production'), status: null}, NOW).problems.map(p => p.code), ['status-not-checked']);
});

test('each failure is detected; production needs the owner, staging only warns', () => {
  const h = healthy('production');
  const cases = [
    [{health: {status: 503, data: null}}, 'health-unavailable'],
    [{health: healthy('staging'), status: report('staging')}, 'environment-changed'],
    [{health: h, status: {status: 401, data: null}}, 'monitor-token-refused'],
    [{health: h, status: {status: 503, data: {error: 'environment-guard'}}}, 'status-unavailable'],
    [{health: h, status: report('production', {lastRuns: [{trigger: 'cron', startedAt: ago(4), outcome: 'error'}]})}, 'last-run-failed'],
    [{health: h, status: report('production', {problems7d: {'auth-403': 3}})}, 'push-key-refused'],
    [{health: h, status: report('production', {lastCronRunAt: ago(100)})}, 'scheduled-run-missed'],
    [{health: h, status: report('production', {eventsWaiting: 2, lastOkRunAt: ago(90)})}, 'publications-waiting'],
    [{health: h, status: report('production', {oldestWaiting: ago(150)})}, 'deliveries-delayed'],
    [{health: h, status: report('production', {expiredDevices7d: 5, devices: {active: 1}})}, 'many-subscriptions-expired']];
  for (const [answers, code] of cases) assert(alerts(assess(production, answers, NOW)).includes(code), code);
  assert.match(assess(production, {health: {...h, data: {...h.data, monitorTokenConfigured: false}}, status: {status: 401}}, NOW).problems[0].message, /no monitor token yet/);
  const s = assess(staging, {health: healthy('staging'), status: report('staging', {problems7d: {'auth-401': 1}, oldestWaiting: ago(300),
    lastRuns: [{trigger: 'cron', startedAt: ago(30), outcome: 'error'}]})}, NOW);
  assert.deepEqual(alerts(s), [], 'staging never opens the issue');
  assert.deepEqual(s.problems.filter(p => p.severity === 'warn').map(p => p.code).sort(), ['deliveries-delayed', 'last-run-failed', 'push-key-refused'], 'but every problem is shown');
});

function senders(answers, seen) {
  return async (url, init = {}) => {
    const u = new URL(url), target = TARGETS.find(t => u.origin === t.url);
    seen.push({target: target?.environment ?? u.host, path: u.pathname, method: init.method || 'GET', auth: init.headers?.Authorization ?? null});
    const answer = answers(target, u.pathname);
    return new Response(answer.data === undefined ? '' : JSON.stringify(answer.data), {status: answer.status});
  };
}

test('recovery: one dispatch with the monitor token, then a fresh read; status uses the same token; without the monitor key only health', async () => {
  const seen = [];
  let dispatched = false;
  const fetcher = senders((target, path) => {
    if (target?.environment !== 'production') return {status: 404};
    if (path === '/v1/health') return healthy('production');
    if (path === '/v1/dispatch') { dispatched = true; return {status: 200, data: {outcome: 'ok'}}; }
    return report('production', dispatched ? {} : {eventsWaiting: 3, lastOkRunAt: ago(70)});
  }, seen);
  const results = await checkAll({env: {POOL_ALERTS_MONITOR_KEY: KEY}, fetcher, now: () => NOW});
  const prod = results.find(r => r.environment === 'production');
  assert.deepEqual(alerts(prod), []);
  assert.deepEqual(prod.recovery, ['dispatch answered 200 (ok)']);
  const calls = seen.filter(s => s.target === 'production');
  assert.deepEqual(calls.map(c => `${c.method} ${c.path}`), ['GET /v1/health', 'GET /v1/status', 'POST /v1/dispatch', 'GET /v1/health', 'GET /v1/status']);
  const token = deriveToken(KEY, {app: 'commercial', environment: 'production', purpose: 'monitor'});
  assert.deepEqual([calls[1].auth, calls[2].auth, calls[4].auth], Array(3).fill(`Bearer ${token}`));
  assert.equal(calls[0].auth, null);
  assert(!summary(results, {action: 'none'}).includes(token) && !summary(results, {action: 'none'}).includes(KEY), 'no token in the summary');
  const bare = [];
  await checkAll({env: {}, fetcher: senders(() => healthy('production'), bare), now: () => NOW});
  assert(bare.every(s => s.path === '/v1/health' && s.auth === null), 'no key: health only, no token, no dispatch');
});

test('least privilege: a control key or Neon API key given to the monitor by mistake is never used; the workflow holds the monitor key only', async () => {
  const seen = [];
  await checkAll({env: {POOL_ALERTS_CONTROL_KEY: KEY, NEON_API_KEY: 'neon-admin-key-not-for-the-monitor'}, fetcher: senders(t => healthy(t?.environment), seen), now: () => NOW});
  assert(seen.every(s => s.path === '/v1/health' && s.auth === null), 'health only: nothing derived from the control key, no call to Neon');
  const workflow = readFileSync(new URL('../../.github/workflows/commercial-pool-alerts-monitor.yml', import.meta.url), 'utf8');
  assert.match(workflow, /POOL_ALERTS_MONITOR_KEY: \$\{\{ secrets\.POOL_ALERTS_MONITOR_KEY \}\}/);
  assert(!/POOL_ALERTS_CONTROL_KEY|NEON_API_KEY|COMMERCIAL_RELEASE_NEON_API_KEY/.test(workflow.replace(/^\s*#.*$/gm, '')), 'nothing else');
});

test('one issue per incident: created once, unchanged problems are not repeated, changes update it, recovery closes it', async () => {
  const sick = [{app: 'commercial', environment: 'production', problems: [{code: 'last-run-failed', severity: 'alert', message: 'failed'}]}];
  const sig = signature(sick);
  assert.equal(sig, 'commercial/production:last-run-failed');
  const body = issueBody(sick, sig, NOW);
  assert.match(body, /commercial-pool-alerts-monitor\.yml/);
  assert.deepEqual(planIssue({number: 3, body}, sig), {action: 'none'});
  assert.deepEqual(planIssue({number: 3, body}, 'commercial/production:last-run-failed commercial/production:scheduled-run-missed'), {action: 'update'});
  const issues = [];
  const github = async (url, init = {}) => {
    const method = init.method || 'GET';
    if (method === 'GET') return new Response(JSON.stringify(issues.filter(i => i.state === 'open')), {status: 200});
    const b = JSON.parse(init.body);
    if (method === 'POST' && new URL(url).pathname.endsWith('/issues')) { issues.push({number: 3, state: 'open', ...b}); return new Response('{}', {status: 201}); }
    if (method === 'PATCH') Object.assign(issues[0], b);
    return new Response('{}', {status: 200});
  };
  const env = {GITHUB_REPOSITORY: 'owner/private-repo', GITHUB_TOKEN: 'gh-token'};
  assert.equal((await manageIssue({results: sick, env, fetcher: github, now: () => NOW})).action, 'create');
  assert.equal((await manageIssue({results: sick, env, fetcher: github, now: () => NOW})).action, 'none');
  assert.equal((await manageIssue({results: [{app: 'commercial', environment: 'production', problems: []}], env, fetcher: github, now: () => NOW})).action, 'close');
  assert.equal(issues[0].state, 'closed');
});
