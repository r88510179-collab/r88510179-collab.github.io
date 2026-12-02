// HTTP surface of the Commercial Pool Alerts sender (Fetch API: Request in, Response out; a Neon Function).
// Browsers never talk to it to enroll: devices and preferences go through the signed-in pool_platform_alerts_* RPCs.
//   GET  /v1/health                    liveness; no database access
//   POST /v1/dispatch                  run a cycle now; a signed-in pool runner (Neon Auth JWT) or the owner token.
//                                      Requests that arrive while this instance is already running a cycle share it.
//   POST /v1/test                      a signed-in member's test alert to one of THEIR OWN enrolled devices (Neon Auth
//                                      JWT, body {endpoint}); works while group sending is paused; answers what the push
//                                      service said ('accepted' is provider acceptance, not proof the phone showed it)
//   POST /v1/ack                       the device's receipt of a test alert or an owner's check (body {ack, event:
//                                      received|opened, repeat?}); no credential: ack was readable only by that device
//   POST /v1/cron                      Neon Function Trigger only (X-Neon-Trigger-Invocation-Id, stripped from clients)
//   GET  /v1/owner/status              owner token: counts and states
//   POST /v1/owner/pause | resume | retry-failed
//   GET  /v1/owner/devices             owner token: devices that asked for a device check (24 h): id, code, platform,
//                                      push service, times (the Maintenance Center turns ids into codes for the page)
//   POST /v1/owner/check               owner token: one check alert to one such device (body {subscriptionId, scenario:
//                                      test|release|repeat|correction}); works while group sending is paused; never retried
//   GET  /v1/owner/checks              owner token: checks of the last 48 hours with receipts and verdicts
//   POST /v1/owner/check-confirm       owner token: the owner's verdict for a check (body {checkId, result, note})
//   The four check routes and their fields are the Personal Pool's (nfl-pool/push/app.mjs), so the Maintenance Center
//   runs one acceptance procedure for both apps.
//   GET  /v1/status                    status token: the same counts, read-only
import {randomBytes} from 'node:crypto';
import {bearerToken, digestMatches, sha256Hex} from './auth.mjs';
import {runCycle} from './cycle.mjs';
import {SENDER_ROLE} from './config.mjs';
import {classify} from './push.mjs';

export const BUDGETS = Object.freeze({dispatch: 60000, cron: 240000, owner: 60000});
// A test alert: no pool, week, name or text. Short-lived (an old test is noise) and shown at once.
export const TEST_PUSH = Object.freeze({ttl: 600, urgency: 'high', topic: 'pool-alerts-test'});
// An owner's device check: shown at once, short-lived, and never collapsed into another message at the push service (no
// topic), so an exact repeat reaches the device as a second message, which is what a repeat check proves.
export const CHECK_PUSH = Object.freeze({ttl: 600, urgency: 'high'});
export const CHECK_SCENARIOS = Object.freeze(['test', 'release', 'repeat', 'correction']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CHECK_REFUSALS = Object.freeze({device_not_enrolled: [404, 'device-not-enrolled'], check_rate_limited: [429, 'try-again-later'],
  no_pool_for_check: [409, 'no-pool-for-check'], alerts_not_configured: [503, 'not-configured'], invalid_check_request: [400, 'bad-request']});
const MAX_BODY = 4096;
const ACK = /^[A-Za-z0-9_-]{22}$/;
const ENDPOINT_MAX = 2048;
// Best-effort per-instance limits on the routes a browser reaches; the database's limits are the real ones.
const PER_MINUTE = Object.freeze({test: 20, ack: 240});
const DB_REFUSALS = Object.freeze({device_not_enrolled: [404, 'not-enrolled'], test_rate_limited: [429, 'rate-limited'],
  alerts_not_configured: [503, 'not-configured'], invalid_test_request: [400, 'bad-request']});

async function readBody(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')) return null;
  if (Number(request.headers.get('content-length') || 0) > MAX_BODY) return null;
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BODY) return null;
  try { const value = JSON.parse(text); return value && typeof value === 'object' && !Array.isArray(value) ? value : null; } catch { return null; }
}
const json = (status, body, headers = {}) => new Response(JSON.stringify(body), {status, headers: {
  'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers}});

export function createApp({cfg, db, send, verifyJwt, now = () => Date.now(), budgets = BUDGETS, log = () => {}}) {
  let guardedAt = 0, lastCycle = null, running = null, budget = {minute: -1, test: 0, ack: 0};
  const overLimit = kind => {
    const minute = Math.floor(now() / 60000);
    if (budget.minute !== minute) budget = {minute, test: 0, ack: 0};
    return ++budget[kind] > PER_MINUTE[kind];
  };
  const cors = origin => cfg.origins.includes(origin) ? {'Access-Control-Allow-Origin': origin, Vary: 'Origin',
    'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '600'}
    : {Vary: 'Origin'};

  // The database must be the one this sender was deployed for, reached as the sender role, with the same VAPID key.
  async function guard() {
    if (now() - guardedAt < 600000) return;
    const id = await db.identity();
    const problems = [];
    if (id?.role !== SENDER_ROLE) problems.push('role');
    if (id?.privileged) problems.push('privileged');
    if (id?.environment !== cfg.environment) problems.push('environment');
    if (id?.vapidPublicKey !== cfg.vapid.publicKey) problems.push('vapid-key');
    if (problems.length) throw Object.assign(new Error(`environment guard: ${problems.join(',')}`), {code: 'environment-guard'});
    guardedAt = now();
  }
  async function cycle(trigger) {
    await guard();
    const result = await runCycle({db, send, trigger, sendingAllowed: cfg.sendingAllowed, budgetMs: budgets[trigger] ?? 60000, now});
    lastCycle = {at: new Date(now()).toISOString(), trigger, outcome: result.outcome};
    log(`cycle ${trigger} ${result.outcome} run=${result.runId} attempts=${result.summary.attempts} ${JSON.stringify(result.summary.outcomes)}`);
    return result;
  }
  const report = result => ({outcome: result.outcome, run: result.runId, paused: result.summary.paused ?? null,
    sent: result.summary.outcomes.sent || 0, retrying: result.summary.outcomes.retry || 0,
    failed: (result.summary.outcomes.failed || 0) + (result.summary.outcomes.expired || 0)});
  // Dispatches that arrive while this instance runs a cycle share that cycle: a burst of commissioner actions wakes the
  // database once, and nothing is ever sent twice (the database hands each delivery out once per lease anyway).
  function sharedDispatch() {
    running ||= cycle('dispatch').finally(() => { running = null; });
    return running;
  }
  async function testAlert(request) {
    const token = bearerToken(request);
    const caller = token ? await verifyJwt(token).catch(() => null) : null;
    if (!caller) return json(401, {error: 'not-authorized'});
    const body = await readBody(request);
    const endpoint = typeof body?.endpoint === 'string' && body.endpoint.length <= ENDPOINT_MAX ? body.endpoint : null;
    if (!endpoint) return json(400, {error: 'bad-request'});
    if (!cfg.sendingAllowed) return json(409, {outcome: 'sending-not-configured'});
    if (overLimit('test')) return json(429, {outcome: 'rate-limited'}, {'Retry-After': '60'});
    await guard();
    const ack = randomBytes(16).toString('base64url');
    let lease;
    try { lease = await db.leaseTest(caller.sub, endpoint, sha256Hex(ack)); }
    catch (error) {
      const refusal = DB_REFUSALS[Object.keys(DB_REFUSALS).find(code => String(error?.message || '').includes(code))];
      if (refusal) return json(refusal[0], {outcome: refusal[1]});
      throw error;
    }
    if (!lease) return json(404, {outcome: 'not-enrolled'});
    const answer = await send({endpoint: lease.endpoint, p256dh: lease.p256dh, auth: lease.auth}, {v: 1, kind: 'test', ack}, TEST_PUSH);
    // A test is never retried: the member is waiting for this one answer.
    const result = classify(answer.status, Number.MAX_SAFE_INTEGER, answer.retryAfter);
    const outcome = result.outcome === 'retry' ? 'failed' : result.outcome;
    await db.completeTest(lease.test_id, lease.lease_token, outcome, answer.status, result.error).catch(error => log(`test record failed: ${String(error?.code || 'internal').slice(0, 40)}`));
    log(`test ${outcome} ${answer.status}`);
    return json(200, {outcome: outcome === 'sent' ? 'accepted' : outcome, status: answer.status});
  }
  // One owner-run check alert to one device that asked for it. The database chooses what it names (a pool that member
  // belongs to and wants results from) and refuses anything else; this signs, sends once and records the answer.
  async function ownerCheck(request) {
    const body = await readBody(request);
    if (!body || typeof body.subscriptionId !== 'string' || !UUID.test(body.subscriptionId) || !CHECK_SCENARIOS.includes(body.scenario)) {
      return json(400, {error: 'subscription-id-and-scenario-required'});
    }
    if (!cfg.sendingAllowed) return json(409, {error: 'sending-not-configured'});
    const ack = randomBytes(16).toString('base64url');
    let lease;
    try { lease = await db.leaseCheck(body.subscriptionId, body.scenario, sha256Hex(ack), 'owner-token'); }
    catch (error) {
      const refusal = CHECK_REFUSALS[Object.keys(CHECK_REFUSALS).find(code => String(error?.message || '').includes(code))];
      if (refusal) return json(refusal[0], {error: refusal[1]});
      throw error;
    }
    if (!lease) return json(404, {error: 'device-not-enrolled'});
    const payload = lease.payload && typeof lease.payload === 'object' ? lease.payload : {v: 1, kind: 'test'};
    const answer = await send({endpoint: lease.endpoint, p256dh: lease.p256dh, auth: lease.auth}, {...payload, ack}, CHECK_PUSH);
    const result = classify(answer.status, Number.MAX_SAFE_INTEGER, answer.retryAfter);
    const outcome = result.outcome === 'retry' ? 'failed' : result.outcome;
    await db.completeCheck(lease.check_id, lease.lease_token, outcome, answer.status, result.error).catch(error => log(`check record failed: ${String(error?.code || 'internal').slice(0, 40)}`));
    log(`check ${body.scenario} ${outcome} ${answer.status}`);
    const identity = Number.isInteger(payload.week) ? {season: payload.season, week: payload.week, revision: payload.revision} : {};
    return json(200, {check: Number(lease.check_id), outcome: outcome === 'sent' ? 'accepted' : outcome, status: answer.status, ...identity});
  }
  async function ownerConfirm(request) {
    const body = await readBody(request);
    const checkId = Number(body?.checkId);
    if (!body || !Number.isSafeInteger(checkId) || checkId < 1 || !['pass', 'fail'].includes(body.result)) return json(400, {error: 'check-and-result-required'});
    const note = typeof body.note === 'string' ? body.note.slice(0, 200) : null;
    const confirmed = await db.confirmCheck(checkId, body.result, note, 'owner-token');
    return confirmed ? json(200, {confirmed}) : json(404, {error: 'check-not-found'});
  }
  async function deviceReceipt(request) {
    const body = await readBody(request);
    if (!body || typeof body.ack !== 'string' || !ACK.test(body.ack) || !['received', 'opened'].includes(body.event)
        || (body.repeat !== undefined && typeof body.repeat !== 'boolean')) return json(400, {error: 'bad-request'});
    if (overLimit('ack')) return json(429, {error: 'try-again-later'}, {'Retry-After': '60'});
    await guard();
    // An owner's check first, else a member's own test: the value matches at most one of them.
    const digest = sha256Hex(body.ack);
    if (await db.ackCheck(digest, body.event, body.event === 'received' ? body.repeat === true : null) !== true) await db.ackTest(digest, body.event);
    // The same answer whether or not the value matched a test: the route tells a caller nothing.
    return json(200, {ok: true});
  }

  async function handle(request) {
    const url = new URL(request.url), path = url.pathname.replace(/\/+$/, '') || '/', origin = request.headers.get('origin');
    const headers = cors(origin);
    if (request.method === 'OPTIONS') return cfg.origins.includes(origin) ? new Response(null, {status: 204, headers}) : json(403, {error: 'origin-not-allowed'});
    if (request.method === 'GET' && path === '/v1/health') {
      return json(200, {service: 'pool-platform-alerts', environment: cfg.environment, version: cfg.version,
        sendingConfigured: cfg.sendingAllowed, ownerTokenConfigured: !!cfg.ownerTokenSha256, statusTokenConfigured: !!cfg.statusTokenSha256,
        monitorTokenConfigured: !!cfg.monitorTokenSha256, lastCycle});
    }
    if (request.method === 'POST' && path === '/v1/cron') {
      if (!request.headers.get('x-neon-trigger-invocation-id')) return json(401, {error: 'not-a-trigger-call'});
      const result = await cycle('cron');
      return json(result.outcome === 'error' ? 503 : 200, report(result), result.outcome === 'error' ? {'Retry-After': '300'} : {});
    }
    if (request.method === 'POST' && path === '/v1/dispatch') {
      const token = bearerToken(request);
      // The owner token, or the monitor's token (it may only ask for this same cycle), or a commissioner's sign-in.
      let allowed = !!token && ((!!cfg.ownerTokenSha256 && digestMatches(token, cfg.ownerTokenSha256))
        || (!!cfg.monitorTokenSha256 && digestMatches(token, cfg.monitorTokenSha256)));
      if (!allowed && token) {
        const caller = await verifyJwt(token).catch(() => null);
        if (caller) { await guard(); allowed = await db.isDispatcher(caller.sub) === true; }
      }
      if (!allowed) return json(401, {error: 'not-authorized'}, headers);
      return json(200, report(await sharedDispatch()), headers);
    }
    if (request.method === 'POST' && path === '/v1/test') return testAlert(request);
    if (request.method === 'POST' && path === '/v1/ack') return deviceReceipt(request);
    if (path.startsWith('/v1/owner/')) {
      if (!cfg.ownerTokenSha256 || !digestMatches(bearerToken(request), cfg.ownerTokenSha256)) return json(401, {error: 'not-authorized'});
      await guard();
      if (path === '/v1/owner/status') {
        if (request.method !== 'GET') return json(405, {error: 'method-not-allowed'});
        return json(200, {sendingConfigured: cfg.sendingAllowed, version: cfg.version, lastCycle, ...(await db.status())});
      }
      if (path === '/v1/owner/devices' || path === '/v1/owner/checks') {
        if (request.method !== 'GET') return json(405, {error: 'method-not-allowed'});
        return path === '/v1/owner/devices' ? json(200, {devices: await db.checkCandidates() ?? []}) : json(200, {checks: await db.recentChecks() ?? []});
      }
      if (request.method !== 'POST') return json(405, {error: 'method-not-allowed'});
      if (path === '/v1/owner/check') return ownerCheck(request);
      if (path === '/v1/owner/check-confirm') return ownerConfirm(request);
      if (path === '/v1/owner/pause') return json(200, await db.setSending(false, 'owner-token'));
      if (path === '/v1/owner/resume') return json(200, await db.setSending(true, 'owner-token'));
      if (path === '/v1/owner/retry-failed') {
        const reset = await db.retryFailed();
        return json(200, {reset, ...(reset ? report(await cycle('owner')) : {outcome: 'nothing-to-retry'})});
      }
      return json(404, {error: 'not-found'});
    }
    if (request.method === 'GET' && path === '/v1/status') {
      const reader = bearerToken(request);
      const allowed = (!!cfg.statusTokenSha256 && digestMatches(reader, cfg.statusTokenSha256)) || (!!cfg.monitorTokenSha256 && digestMatches(reader, cfg.monitorTokenSha256));
      if (!allowed) return json(401, {error: 'not-authorized'});
      await guard();
      return json(200, {environment: cfg.environment, version: cfg.version, sendingConfigured: cfg.sendingAllowed, lastCycle, ...(await db.status())});
    }
    return json(404, {error: 'not-found'}, headers);
  }

  return {
    async fetch(request) {
      try { return await handle(request); }
      catch (error) {
        const guardFailure = error?.code === 'environment-guard';
        log(`request failed: ${guardFailure ? error.message : String(error?.code || 'internal').slice(0, 60)}`);
        return json(guardFailure ? 503 : 500, {error: guardFailure ? 'environment-guard' : 'internal'});
      }
    },
    get lastCycle() { return lastCycle; }
  };
}
