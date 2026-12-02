// Unit tests of the Commercial Pool Alerts sender: configuration guards, push policy, authentication, the HTTP surface
// and the delivery cycle (with an in-memory database stand-in). The database rules have their own SQL fixture
// (tests/fixtures/pool-alerts-db-fixture.sql); integration.test.mjs runs both together on a disposable PostgreSQL.
import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync, randomBytes, sign as edSign} from 'node:crypto';
import webpush from 'web-push';
import {loadConfig, parseOrigins} from './config.mjs';
import {allowedEndpoint, classify, parseRetryAfter, createPushSender, MAX_ATTEMPTS} from './push.mjs';
import {createJwtVerifier, sha256Hex} from './auth.mjs';
import {createApp} from './app.mjs';
import {runCycle} from './cycle.mjs';

const vapidKeys = webpush.generateVAPIDKeys();
const OWNER = randomBytes(32).toString('base64url'), STATUS = randomBytes(32).toString('base64url'), MONITOR = randomBytes(32).toString('base64url');
const ENV = {POOL_ALERTS_ENV: 'test', POOL_ALERTS_DATABASE_URL: 'postgresql://pool_platform_alerts_sender:x@127.0.0.1:5432/pool',
  NEON_AUTH_URL: 'https://ep-x.neonauth.c-1.us-east-2.aws.neon.tech/neondb/auth', APP_ORIGINS: 'https://pools.example.test',
  VAPID_PUBLIC_KEY: vapidKeys.publicKey, VAPID_PRIVATE_KEY: vapidKeys.privateKey, VAPID_SUBJECT: 'mailto:alerts@example.test',
  OWNER_TOKEN_SHA256: sha256Hex(OWNER), STATUS_TOKEN_SHA256: sha256Hex(STATUS), MONITOR_TOKEN_SHA256: sha256Hex(MONITOR), POOL_ALERTS_SENDING: 'enabled', POOL_ALERTS_VERSION: 'abc1234'};

test('configuration: only the sender role, plain https Auth, exact origins, real VAPID keys', () => {
  const cfg = loadConfig(ENV);
  assert.equal(cfg.jwksUrl, 'https://ep-x.neonauth.c-1.us-east-2.aws.neon.tech/neondb/auth/.well-known/jwks.json');
  assert.equal(cfg.authOrigin, 'https://ep-x.neonauth.c-1.us-east-2.aws.neon.tech');
  assert.equal(cfg.sendingAllowed, true);
  assert.equal(loadConfig({...ENV, POOL_ALERTS_SENDING: ''}).sendingAllowed, false);
  assert.equal(loadConfig({...ENV, POOL_ALERTS_VERSION: 'not a sha'}).version, 'unversioned');
  for (const [name, value, message] of [
    ['POOL_ALERTS_DATABASE_URL', 'postgresql://neondb_owner:x@h/db', /sender must connect as pool_platform_alerts_sender/],
    ['POOL_ALERTS_ENV', 'prod', /production, staging or test/],
    ['NEON_AUTH_URL', 'http://insecure.example/auth', /plain https/],
    ['NEON_AUTH_URL', 'https://x.example/auth?next=1', /plain https/],
    ['APP_ORIGINS', 'https://pools.example.test/', /exact https origin/],
    ['VAPID_PUBLIC_KEY', 'AAAA', /65-byte/],
    ['VAPID_PRIVATE_KEY', vapidKeys.publicKey, /32-byte/],
    ['VAPID_SUBJECT', 'alerts@example.test', /mailto: or https:/],
    ['OWNER_TOKEN_SHA256', 'ABC', /SHA-256/],
    ['MONITOR_TOKEN_SHA256', 'ABC', /SHA-256/],
    ['MONITOR_TOKEN_SHA256', ENV.OWNER_TOKEN_SHA256, /must differ from the owner and status digests/],
    ['MONITOR_TOKEN_SHA256', ENV.STATUS_TOKEN_SHA256, /must differ from the owner and status digests/]]) {
    assert.throws(() => loadConfig({...ENV, [name]: value}), message, name);
  }
  assert.equal(loadConfig({...ENV, MONITOR_TOKEN_SHA256: undefined}).monitorTokenSha256, null, 'the monitor digest is optional');
  assert.throws(() => loadConfig({...ENV, VAPID_SUBJECT: undefined}), /Missing required setting VAPID_SUBJECT/);
  assert.deepEqual(parseOrigins('https://a.example, https://b.example,https://a.example'), ['https://a.example', 'https://b.example']);
});

test('push policy: only push-service hosts; what each answer means; bounded retries', () => {
  for (const ok of ['https://fcm.googleapis.com/fcm/send/abc', 'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/abc', 'https://wns2-par02p.notify.windows.com/w/?token=abc']) assert.equal(allowedEndpoint(ok), true, ok);
  for (const bad of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://evil.example/x',
    'https://fcm.googleapis.com.evil.example/x', 'https://user@fcm.googleapis.com/x', 'not a url']) assert.equal(allowedEndpoint(bad), false, bad);
  assert.deepEqual(classify(201, 1), {outcome: 'sent', error: null});
  assert.deepEqual(classify(410, 1), {outcome: 'expired', error: 'gone-410'});
  assert.deepEqual(classify(404, 1), {outcome: 'expired', error: 'gone-404'});
  assert.deepEqual(classify(403, 1), {outcome: 'failed', error: 'auth-403'});
  assert.deepEqual(classify(400, 1), {outcome: 'failed', error: 'rejected-400'});
  assert.deepEqual(classify(500, 1), {outcome: 'retry', error: 'server-500', delaySeconds: 30});
  assert.deepEqual(classify(0, 3), {outcome: 'retry', error: 'network', delaySeconds: 600});
  assert.deepEqual(classify(429, 2, 900), {outcome: 'retry', error: 'rate-limited', delaySeconds: 900});
  assert.deepEqual(classify(429, 2, 999999), {outcome: 'retry', error: 'rate-limited', delaySeconds: 3600});
  assert.deepEqual(classify(503, MAX_ATTEMPTS), {outcome: 'failed', error: 'server-503-exhausted'});
  assert.equal(parseRetryAfter('120'), 120);
  assert.equal(parseRetryAfter(new Date(Date.now() + 60000).toUTCString()) >= 59, true);
  assert.equal(parseRetryAfter('soon'), null);
});

test('push request: aes128gcm, VAPID-signed with the configured key, TTL, urgency and topic as the database planned', async () => {
  const {publicKey} = generateKeyPairSync('ec', {namedCurve: 'prime256v1'});
  const jwk = publicKey.export({format: 'jwk'});
  const p256dh = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]).toString('base64url');
  const calls = [];
  const client = {sendNotification: async (sub, body, options) => {
    calls.push(webpush.generateRequestDetails(sub, body, options));
    return {statusCode: 201};
  }};
  const send = createPushSender({subject: ENV.VAPID_SUBJECT, publicKey: vapidKeys.publicKey, privateKey: vapidKeys.privateKey}, {client});
  const result = await send({endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh, auth: randomBytes(16).toString('base64url')},
    {v: 1, kind: 'week_open', pool: 'p', name: 'Pool', season: 2026, week: 3}, {ttl: 3600, urgency: 'high', topic: 'a'.repeat(32)});
  assert.deepEqual(result, {status: 201});
  const [request] = calls;
  assert.equal(request.headers['Content-Encoding'], 'aes128gcm');
  assert.equal(request.headers.TTL, 3600);
  assert.equal(request.headers.Urgency, 'high');
  assert.equal(request.headers.Topic, 'a'.repeat(32));
  assert.match(request.headers.Authorization, new RegExp(`^vapid t=[^,]+, k=${vapidKeys.publicKey}$`));
  assert.equal(await send({endpoint: 'https://evil.example/x', p256dh, auth: 'x'}, {}, {}).then(r => r.status), 400, 'never contacts another host');
  assert.equal(calls.length, 1);
  const failing = createPushSender({subject: ENV.VAPID_SUBJECT, ...vapidKeys}, {client: {sendNotification: async () => {
    throw Object.assign(new Error('x'), {statusCode: 429, headers: {'retry-after': '90'}}); }}});
  assert.deepEqual(await failing({endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh, auth: 'x'}, {}, {}), {status: 429, retryAfter: 90});
  const offline = createPushSender({subject: ENV.VAPID_SUBJECT, ...vapidKeys}, {client: {sendNotification: async () => { throw new Error('ECONNRESET'); }}});
  assert.deepEqual(await offline({endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh, auth: 'x'}, {}, {}), {status: 0});
});

const AUTH_ORIGIN = 'https://ep-x.neonauth.c-1.us-east-2.aws.neon.tech';
const {publicKey: edPublic, privateKey: edPrivate} = generateKeyPairSync('ed25519');
const JWKS = {keys: [{...edPublic.export({format: 'jwk'}), kid: 'k1'}]};
function jwt(claims, {kid = 'k1', key = edPrivate} = {}) {
  const enc = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = `${enc({alg: 'EdDSA', kid, typ: 'JWT'})}.${enc(claims)}`;
  return `${head}.${edSign(null, Buffer.from(head), key).toString('base64url')}`;
}
const fetcher = async () => new Response(JSON.stringify(JWKS), {status: 200});
const verifyJwt = createJwtVerifier({jwksUrl: `${AUTH_ORIGIN}/x`, issuer: AUTH_ORIGIN, audience: AUTH_ORIGIN, fetcher});
const nowSeconds = () => Math.floor(Date.now() / 1000);
const good = (sub = 'commish') => ({iss: AUTH_ORIGIN, aud: AUTH_ORIGIN, sub, exp: nowSeconds() + 600, iat: nowSeconds()});

test('signed-in caller: Ed25519 signature, issuer, audience, expiry and subject', async () => {
  assert.deepEqual(await verifyJwt(jwt(good())), {sub: 'commish'});
  assert.equal(await verifyJwt(jwt({...good(), iss: `${AUTH_ORIGIN}/neondb/auth`})), null, 'issuer');
  assert.equal(await verifyJwt(jwt({...good(), aud: 'https://other.example'})), null, 'audience');
  assert.equal(await verifyJwt(jwt({...good(), exp: nowSeconds() - 1})), null, 'expired');
  assert.equal(await verifyJwt(jwt({...good(), sub: ''})), null, 'subject');
  assert.equal(await verifyJwt(jwt(good(), {key: generateKeyPairSync('ed25519').privateKey})), null, 'signature');
  assert.equal(await verifyJwt(jwt(good(), {kid: 'unknown'})), null, 'key id');
  assert.equal(await verifyJwt('a.b'), null);
  const [h, p] = jwt(good()).split('.');
  assert.equal(await verifyJwt(`${h}.${p}.`), null, 'unsigned');
});

function fakeDb(overrides = {}) {
  const calls = [];
  const db = {
    calls,
    identity: async () => ({role: 'pool_platform_alerts_sender', privileged: false, environment: 'test', vapidPublicKey: vapidKeys.publicKey, sendingEnabled: true}),
    plan: async () => { calls.push('plan'); return {baseline: false, events: 0, more: false}; },
    lease: async () => { calls.push('lease'); return []; },
    complete: async (...args) => { calls.push(['complete', ...args]); return true; },
    startRun: async trigger => { calls.push(['start', trigger]); return 7; },
    finishRun: async (...args) => { calls.push(['finish', args[1]]); },
    housekeeping: async () => { calls.push('housekeeping'); return {}; },
    isDispatcher: async user => user === 'commish',
    status: async () => ({devices: {active: 2}}),
    setSending: async enabled => ({sendingEnabled: enabled}),
    retryFailed: async () => 0,
    ackCheck: async () => false,
    ...overrides
  };
  return db;
}
const request = (path, {method = 'GET', token, origin, headers = {}} = {}) => new Request(`https://sender.example${path}`, {method,
  headers: {...(token ? {Authorization: `Bearer ${token}`} : {}), ...(origin ? {Origin: origin} : {}), ...headers}});

test('HTTP surface: who may run a cycle, see status or change the switch', async () => {
  const cfg = loadConfig(ENV);
  const db = fakeDb();
  const app = createApp({cfg, db, send: async () => ({status: 201}), verifyJwt});
  const health = await (await app.fetch(request('/v1/health'))).json();
  assert.deepEqual([health.environment, health.version, health.sendingConfigured], ['test', 'abc1234', true]);
  assert.equal((await app.fetch(request('/v1/dispatch', {method: 'POST'}))).status, 401);
  assert.equal((await app.fetch(request('/v1/dispatch', {method: 'POST', token: jwt(good('alice'))}))).status, 401, 'a participant may not');
  const ok = await app.fetch(request('/v1/dispatch', {method: 'POST', token: jwt(good('commish')), origin: 'https://pools.example.test'}));
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('access-control-allow-origin'), 'https://pools.example.test');
  assert.equal((await ok.json()).outcome, 'ok');
  assert.equal((await app.fetch(request('/v1/dispatch', {method: 'POST', token: OWNER}))).status, 200, 'owner token');
  assert.equal((await app.fetch(request('/v1/dispatch', {method: 'OPTIONS', origin: 'https://evil.example'}))).status, 403);
  assert.equal((await app.fetch(request('/v1/cron', {method: 'POST'}))).status, 401, 'cron needs the trigger header');
  assert.equal((await app.fetch(request('/v1/cron', {method: 'POST', headers: {'X-Neon-Trigger-Invocation-Id': 't1'}}))).status, 200);
  assert(db.calls.includes('housekeeping'), 'the hourly cycle tidies up');
  assert.equal((await app.fetch(request('/v1/owner/status', {token: STATUS}))).status, 401, 'the status token is read-only');
  assert.equal((await app.fetch(request('/v1/owner/status', {token: jwt(good('commish'))}))).status, 401, 'a commissioner is not the owner');
  assert.deepEqual(await (await app.fetch(request('/v1/owner/pause', {method: 'POST', token: OWNER}))).json(), {sendingEnabled: false});
  assert.equal((await app.fetch(request('/v1/owner/status', {method: 'POST', token: OWNER}))).status, 405);
  assert.deepEqual((await (await app.fetch(request('/v1/status', {token: STATUS}))).json()).devices, {active: 2});
  assert.equal((await app.fetch(request('/v1/status', {token: OWNER}))).status, 401);
  assert.equal((await app.fetch(request('/nope'))).status, 404);
  // The monitor token: health checks and a safe dispatch only.
  assert.equal((await app.fetch(request('/v1/status', {token: MONITOR}))).status, 200, 'the monitor reads status');
  assert.equal((await app.fetch(request('/v1/dispatch', {method: 'POST', token: MONITOR}))).status, 200, 'the monitor may ask for the scheduled cycle');
  for (const [path, method] of [['/v1/owner/pause', 'POST'], ['/v1/owner/resume', 'POST'], ['/v1/owner/retry-failed', 'POST'], ['/v1/owner/status', 'GET']]) {
    assert.equal((await app.fetch(request(path, {method, token: MONITOR}))).status, 401, `the monitor token never opens ${path}`);
  }
  assert.equal((await (await app.fetch(request('/v1/health'))).json()).monitorTokenConfigured, true);
});

test('test alert: only a signed-in member, only through the database, while paused; the answer is the push service\'s', async () => {
  const cfg = loadConfig(ENV);
  const leases = [], completes = [], acks = [], sent = [];
  const db = fakeDb({
    identity: async () => ({role: 'pool_platform_alerts_sender', privileged: false, environment: 'test', vapidPublicKey: vapidKeys.publicKey, sendingEnabled: false}),
    leaseTest: async (user, endpoint, ackSha) => {
      leases.push([user, endpoint, ackSha]);
      if (endpoint === 'https://fcm.googleapis.com/fcm/send/not-mine') throw Object.assign(new Error('device_not_enrolled'), {code: 'P0001'});
      if (endpoint === 'https://fcm.googleapis.com/fcm/send/busy') throw Object.assign(new Error('test_rate_limited'), {code: 'P0001'});
      return {test_id: 41, lease_token: 'lease-1', endpoint, p256dh: 'p', auth: 'a'};
    },
    completeTest: async (...args) => { completes.push(args); return true; },
    ackTest: async (...args) => { acks.push(args); return true; }
  });
  const answers = {'https://fcm.googleapis.com/fcm/send/mine': 201, 'https://fcm.googleapis.com/fcm/send/gone': 410, 'https://fcm.googleapis.com/fcm/send/down': 503};
  const app = createApp({cfg, db, send: async (device, payload, options) => { sent.push([device, payload, options]); return {status: answers[device.endpoint]}; }, verifyJwt});
  const post = (path, body, token) => app.fetch(new Request(`https://sender.example${path}`, {method: 'POST',
    headers: {'Content-Type': 'application/json', ...(token ? {Authorization: `Bearer ${token}`} : {})}, body: JSON.stringify(body)}));

  assert.equal((await post('/v1/test', {endpoint: 'https://fcm.googleapis.com/fcm/send/mine'})).status, 401, 'signed in only');
  assert.equal((await post('/v1/test', {endpoint: 'https://fcm.googleapis.com/fcm/send/mine'}, OWNER)).status, 401, 'the owner token is not a member');
  assert.equal((await post('/v1/test', {}, jwt(good('alice')))).status, 400);
  const ok = await post('/v1/test', {endpoint: 'https://fcm.googleapis.com/fcm/send/mine'}, jwt(good('alice')));
  assert.deepEqual([ok.status, await ok.json()], [200, {outcome: 'accepted', status: 201}], 'works while group sending is paused');
  assert.deepEqual(leases[0].slice(0, 2), ['alice', 'https://fcm.googleapis.com/fcm/send/mine'], 'the database decides, for the signed-in account');
  const [device, payload, options] = sent[0];
  assert.deepEqual(Object.keys(payload).sort(), ['ack', 'kind', 'v'], 'a test names no pool, week, person or text');
  assert.equal(payload.kind, 'test');
  assert.match(payload.ack, /^[A-Za-z0-9_-]{22}$/);
  assert.equal(leases[0][2], sha256Hex(payload.ack), 'only the digest of the receipt value is stored');
  assert.deepEqual(options, {ttl: 600, urgency: 'high', topic: 'pool-alerts-test'});
  assert.deepEqual(device, {endpoint: 'https://fcm.googleapis.com/fcm/send/mine', p256dh: 'p', auth: 'a'});
  assert.deepEqual(completes[0], [41, 'lease-1', 'sent', 201, null]);
  assert.deepEqual(await (await post('/v1/test', {endpoint: 'https://fcm.googleapis.com/fcm/send/gone'}, jwt(good('alice')))).json(), {outcome: 'expired', status: 410});
  assert.deepEqual(completes[1].slice(2), ['expired', 410, 'gone-410'], 'a gone device is expired');
  assert.deepEqual(await (await post('/v1/test', {endpoint: 'https://fcm.googleapis.com/fcm/send/down'}, jwt(good('alice')))).json(), {outcome: 'failed', status: 503});
  assert.deepEqual(completes[2].slice(2), ['failed', 503, 'server-503-exhausted'], 'a test is never retried');
  const notMine = await post('/v1/test', {endpoint: 'https://fcm.googleapis.com/fcm/send/not-mine'}, jwt(good('alice')));
  assert.deepEqual([notMine.status, await notMine.json()], [404, {outcome: 'not-enrolled'}]);
  const busy = await post('/v1/test', {endpoint: 'https://fcm.googleapis.com/fcm/send/busy'}, jwt(good('alice')));
  assert.deepEqual([busy.status, await busy.json()], [429, {outcome: 'rate-limited'}]);

  const off = createApp({cfg: loadConfig({...ENV, POOL_ALERTS_SENDING: ''}), db, send: async () => assert.fail('sent while switched off'), verifyJwt});
  const refused = await off.fetch(new Request('https://sender.example/v1/test', {method: 'POST',
    headers: {'Content-Type': 'application/json', Authorization: `Bearer ${jwt(good('alice'))}`}, body: JSON.stringify({endpoint: 'https://fcm.googleapis.com/fcm/send/mine'})}));
  assert.deepEqual([refused.status, await refused.json()], [409, {outcome: 'sending-not-configured'}], 'the deployment switch still applies');

  // Receipts: any well-formed value gets the same answer; only its digest reaches the database.
  const value = payload.ack;
  assert.deepEqual([(await post('/v1/ack', {ack: value, event: 'received'})).status, (await post('/v1/ack', {ack: value, event: 'opened'})).status], [200, 200]);
  assert.deepEqual(acks, [[sha256Hex(value), 'received'], [sha256Hex(value), 'opened']]);
  for (const bad of [{ack: value, event: 'deleted'}, {ack: 'short', event: 'received'}, {ack: value}, []]) assert.equal((await post('/v1/ack', bad)).status, 400, JSON.stringify(bad));
  const notJson = await app.fetch(new Request('https://sender.example/v1/ack', {method: 'POST', headers: {'Content-Type': 'text/plain'}, body: JSON.stringify({ack: value, event: 'received'})}));
  assert.equal(notJson.status, 400);
  assert.equal(acks.length, 2, 'malformed receipts never reach the database');
});

test('device checks: owner token only, the Personal Pool\'s routes and fields, the database decides, sent once, while paused', async () => {
  const cfg = loadConfig(ENV);
  const DEVICE = '6f1c2d3e-4b5a-4c6d-8e7f-0a1b2c3d4e5f';
  const leases = [], completes = [], confirms = [], sent = [], checkAcks = [], testAcks = [];
  const release = {v: 1, kind: 'results_final', pool: 'alpha-pickem', name: 'Alpha Pickem', season: 2026, week: 9, revision: 2};
  const db = fakeDb({
    identity: async () => ({role: 'pool_platform_alerts_sender', privileged: false, environment: 'test', vapidPublicKey: vapidKeys.publicKey, sendingEnabled: false}),
    checkCandidates: async () => [{id: DEVICE, code: '7BBP-SBWX', platform: 'android', pushService: 'fcm', status: 'active'}],
    recentChecks: async () => [{id: 5, code: '7BBP-SBWX', platform: 'android', pushService: 'fcm', scenario: 'release', state: 'sent'}],
    leaseCheck: async (id, scenario, ackSha, actor) => {
      leases.push([id, scenario, ackSha, actor]);
      if (id !== DEVICE) throw Object.assign(new Error('device_not_enrolled'), {code: 'P0001'});
      if (scenario === 'correction' && leases.length > 6) throw Object.assign(new Error('check_rate_limited'), {code: 'P0001'});
      if (scenario === 'repeat' && leases.some(l => l[1] === 'nopool')) throw Object.assign(new Error('no_pool_for_check'), {code: 'P0001'});
      return {check_id: '12', lease_token: 'lease-c', endpoint: 'https://fcm.googleapis.com/fcm/send/phone', p256dh: 'p', auth: 'a',
        payload: scenario === 'test' ? {v: 1, kind: 'test'} : scenario === 'correction' ? {...release, kind: 'results_corrected'} : release};
    },
    completeCheck: async (...args) => { completes.push(args); return true; },
    confirmCheck: async (...args) => { confirms.push(args); return args[0] === 12 ? {id: 12, received: true, opened: true} : null; },
    ackCheck: async (...args) => { checkAcks.push(args); return args[0] === sha256Hex(sent[0]?.[1]?.ack ?? ''); },
    ackTest: async (...args) => { testAcks.push(args); return true; }
  });
  const app = createApp({cfg, db, send: async (device, payload, options) => { sent.push([device, payload, options]); return {status: 201}; }, verifyJwt});
  const call = (path, {method = 'GET', token = OWNER, body} = {}) => app.fetch(new Request(`https://sender.example${path}`, {method,
    headers: {...(token ? {Authorization: `Bearer ${token}`} : {}), ...(body ? {'Content-Type': 'application/json'} : {})}, body: body ? JSON.stringify(body) : undefined}));

  for (const token of [null, STATUS, MONITOR, jwt(good('commish'))]) {
    assert.equal((await call('/v1/owner/devices', {token})).status, 401, 'devices: owner token only');
    assert.equal((await call('/v1/owner/check', {method: 'POST', token, body: {subscriptionId: DEVICE, scenario: 'test'}})).status, 401, 'check: owner token only');
  }
  assert.deepEqual(await (await call('/v1/owner/devices')).json(), {devices: [{id: DEVICE, code: '7BBP-SBWX', platform: 'android', pushService: 'fcm', status: 'active'}]});
  assert.deepEqual((await (await call('/v1/owner/checks')).json()).checks[0].scenario, 'release');
  assert.equal((await call('/v1/owner/devices', {method: 'POST', body: {}})).status, 405);
  for (const body of [{}, {subscriptionId: DEVICE}, {subscriptionId: 'nope', scenario: 'test'}, {subscriptionId: DEVICE, scenario: 'reboot'}]) {
    assert.equal((await call('/v1/owner/check', {method: 'POST', body})).status, 400, JSON.stringify(body));
  }
  const test = await call('/v1/owner/check', {method: 'POST', body: {subscriptionId: DEVICE, scenario: 'test'}});
  assert.deepEqual([test.status, await test.json()], [200, {check: 12, outcome: 'accepted', status: 201}], 'works while group sending is paused');
  assert.deepEqual(Object.keys(sent[0][1]).sort(), ['ack', 'kind', 'v'], 'a test check names nothing');
  assert.equal(leases[0][2], sha256Hex(sent[0][1].ack), 'only the digest of the one-time value is stored');
  assert.equal(leases[0][3], 'owner-token');
  assert.deepEqual(sent[0][2], {ttl: 600, urgency: 'high'}, 'no topic: an exact repeat is not collapsed at the push service');
  const rel = await (await call('/v1/owner/check', {method: 'POST', body: {subscriptionId: DEVICE, scenario: 'release'}})).json();
  assert.deepEqual(rel, {check: 12, outcome: 'accepted', status: 201, season: 2026, week: 9, revision: 2});
  assert.deepEqual({...sent[1][1], ack: 'x'}, {...release, ack: 'x'}, 'the payload is exactly what the database built, plus the one-time value');
  await call('/v1/owner/check', {method: 'POST', body: {subscriptionId: DEVICE, scenario: 'repeat'}});
  assert.deepEqual({...sent[2][1], ack: 'x'}, {...sent[1][1], ack: 'x'}, 'a repeat is exactly the release');
  assert.notEqual(sent[2][1].ack, sent[1][1].ack, 'with its own one-time value');
  assert.equal((await (await call('/v1/owner/check', {method: 'POST', body: {subscriptionId: DEVICE, scenario: 'correction'}})).json()).outcome, 'accepted');
  assert.equal(sent[3][1].kind, 'results_corrected');
  assert.deepEqual(completes.map(c => c.slice(2)), Array(4).fill(['sent', 201, null]));
  const other = await call('/v1/owner/check', {method: 'POST', body: {subscriptionId: '00000000-0000-4000-8000-000000000000', scenario: 'test'}});
  assert.deepEqual([other.status, await other.json()], [404, {error: 'device-not-enrolled'}], 'only a device that asked');
  leases.push([null, 'nopool']);
  const noPool = await call('/v1/owner/check', {method: 'POST', body: {subscriptionId: DEVICE, scenario: 'repeat'}});
  assert.deepEqual([noPool.status, await noPool.json()], [409, {error: 'no-pool-for-check'}]);
  const busy = await call('/v1/owner/check', {method: 'POST', body: {subscriptionId: DEVICE, scenario: 'correction'}});
  assert.deepEqual([busy.status, await busy.json()], [429, {error: 'try-again-later'}]);
  const sends = sent.length;
  const down = createApp({cfg, db: {...db, leaseCheck: async () => ({check_id: 13, lease_token: 'l', endpoint: 'https://fcm.googleapis.com/fcm/send/x', p256dh: 'p', auth: 'a', payload: {v: 1, kind: 'test'}})},
    send: async () => ({status: 503}), verifyJwt});
  const failed = await down.fetch(new Request('https://sender.example/v1/owner/check', {method: 'POST', headers: {Authorization: `Bearer ${OWNER}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({subscriptionId: DEVICE, scenario: 'test'})}));
  assert.deepEqual(await failed.json(), {check: 13, outcome: 'failed', status: 503}, 'a check is never retried');
  assert.deepEqual(completes.at(-1).slice(2), ['failed', 503, 'server-503-exhausted']);
  const off = createApp({cfg: loadConfig({...ENV, POOL_ALERTS_SENDING: ''}), db, send: async () => assert.fail('sent while switched off'), verifyJwt});
  const refused = await off.fetch(new Request('https://sender.example/v1/owner/check', {method: 'POST', headers: {Authorization: `Bearer ${OWNER}`, 'Content-Type': 'application/json'},
    body: JSON.stringify({subscriptionId: DEVICE, scenario: 'test'})}));
  assert.deepEqual([refused.status, await refused.json()], [409, {error: 'sending-not-configured'}], 'the deployment switch still applies');
  assert.equal(sent.length, sends);

  // Verdicts.
  assert.deepEqual(await (await call('/v1/owner/check-confirm', {method: 'POST', body: {checkId: 12, result: 'pass', note: 'auto: received and opened'}})).json(),
    {confirmed: {id: 12, received: true, opened: true}});
  assert.deepEqual(confirms[0], [12, 'pass', 'auto: received and opened', 'owner-token']);
  assert.equal((await call('/v1/owner/check-confirm', {method: 'POST', body: {checkId: 99, result: 'fail'}})).status, 404);
  for (const body of [{checkId: 12}, {checkId: 0, result: 'pass'}, {checkId: 12, result: 'maybe'}]) {
    assert.equal((await call('/v1/owner/check-confirm', {method: 'POST', body})).status, 400, JSON.stringify(body));
  }

  // Receipts: a check's value goes to the check (with whether it repeated); any other value to the member tests.
  const post = body => app.fetch(new Request('https://sender.example/v1/ack', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)}));
  assert.equal((await post({ack: sent[0][1].ack, event: 'received', repeat: true})).status, 200);
  assert.equal((await post({ack: sent[0][1].ack, event: 'opened'})).status, 200);
  assert.deepEqual(checkAcks, [[sha256Hex(sent[0][1].ack), 'received', true], [sha256Hex(sent[0][1].ack), 'opened', null]]);
  assert.deepEqual(testAcks, [], 'a check receipt is not a test receipt');
  assert.equal((await post({ack: 'A'.repeat(22), event: 'received'})).status, 200);
  assert.deepEqual(checkAcks.at(-1), [sha256Hex('A'.repeat(22)), 'received', false], 'no repeat flag reads as a first showing');
  assert.deepEqual(testAcks, [[sha256Hex('A'.repeat(22)), 'received']], 'an unmatched value is tried as a member\'s test');
  assert.equal((await post({ack: 'A'.repeat(22), event: 'received', repeat: 'yes'})).status, 400, 'repeat is a boolean or absent');
});

test('dispatch: requests that arrive during a running cycle share it', async () => {
  let release, starts = 0;
  const gate = new Promise(resolve => { release = resolve; });
  const db = fakeDb({startRun: async () => { starts++; await gate; return 9; }});
  const app = createApp({cfg: loadConfig(ENV), db, send: async () => ({status: 201}), verifyJwt});
  const both = [app.fetch(request('/v1/dispatch', {method: 'POST', token: OWNER})), app.fetch(request('/v1/dispatch', {method: 'POST', token: jwt(good('commish'))}))];
  await new Promise(resolve => setTimeout(resolve, 20));
  release();
  const answers = await Promise.all(both.map(async r => (await r).json()));
  assert.equal(starts, 1, 'one cycle for both');
  assert.deepEqual(answers.map(a => a.run), [9, 9]);
  await (await app.fetch(request('/v1/dispatch', {method: 'POST', token: OWNER}))).json();
  assert.equal(starts, 2, 'a later request starts a new cycle');
});

test('environment guard: another environment, role or VAPID key refuses every database action', async () => {
  for (const wrong of [{environment: 'production'}, {role: 'neondb_owner'}, {privileged: true}, {vapidPublicKey: webpush.generateVAPIDKeys().publicKey}]) {
    const db = fakeDb({identity: async () => ({role: 'pool_platform_alerts_sender', privileged: false, environment: 'test',
      vapidPublicKey: vapidKeys.publicKey, sendingEnabled: true, ...wrong})});
    const app = createApp({cfg: loadConfig(ENV), db, send: async () => ({status: 201}), verifyJwt});
    const response = await app.fetch(request('/v1/dispatch', {method: 'POST', token: OWNER}));
    assert.equal(response.status, 503, JSON.stringify(wrong));
    assert.deepEqual(await response.json(), {error: 'environment-guard'});
    assert.equal(db.calls.includes('plan'), false, JSON.stringify(wrong));
  }
});

test('cycle: answers are recorded per delivery; the switches stop sending; a failed record never stops the batch', async () => {
  const batch = [
    {delivery_id: 1, lease_token: 'a', attempt: 1, endpoint: 'e1', payload: {v: 1}, ttl: 60, urgency: 'high', topic: 't'},
    {delivery_id: 2, lease_token: 'b', attempt: 1, endpoint: 'e2', payload: {v: 1}, ttl: 60, urgency: 'high', topic: 't'},
    {delivery_id: 3, lease_token: 'c', attempt: 5, endpoint: 'e3', payload: {v: 1}, ttl: 60, urgency: 'high', topic: 't'},
    {delivery_id: 4, lease_token: 'd', attempt: 2, endpoint: 'e4', payload: {v: 1}, ttl: 60, urgency: 'high', topic: 't'}];
  let leased = false;
  const db = fakeDb({lease: async () => { if (leased) return []; leased = true; return batch; },
    complete: async (...args) => { db.calls.push(['complete', ...args]); if (args[0] === 4) throw new Error('connection lost'); return true; }});
  const answers = {e1: {status: 201}, e2: {status: 410}, e3: {status: 503}, e4: {status: 500}};
  const result = await runCycle({db, send: async d => answers[d.endpoint], trigger: 'dispatch', sendingAllowed: true, now: () => 1000});
  const completes = db.calls.filter(c => c[0] === 'complete').map(c => c.slice(1, 6)).sort((x, y) => x[0] - y[0]);
  assert.deepEqual(completes, [[1, 'a', 'sent', 201, null], [2, 'b', 'expired', 410, 'gone-410'], [3, 'c', 'failed', 503, 'server-503-exhausted'],
    [4, 'd', 'retry', 500, 'server-500']]);
  assert.equal(db.calls.find(c => c[0] === 'complete' && c[1] === 4)[6], new Date(1000 + 120000).toISOString(), 'second attempt waits two minutes');
  assert.deepEqual([result.outcome, result.summary.attempts, result.summary.errors], ['partial', 4, ['complete:internal']]);

  const off = fakeDb();
  assert.equal((await runCycle({db: off, send: async () => assert.fail('sent while off'), trigger: 'dispatch', sendingAllowed: false})).summary.paused, 'deployment');
  assert.equal(off.calls.includes('lease'), false);
  const paused = fakeDb({identity: async () => ({sendingEnabled: false})});
  assert.equal((await runCycle({db: paused, send: async () => assert.fail('sent while paused'), trigger: 'cron', sendingAllowed: true})).outcome, 'paused');
  assert(paused.calls.includes('plan'), 'a paused cycle still records what happened');
  const broken = fakeDb({plan: async () => { throw Object.assign(new Error('x'), {code: '57014'}); }});
  const failed = await runCycle({db: broken, send: async () => ({status: 201}), trigger: 'cron', sendingAllowed: true});
  assert.deepEqual([failed.outcome, failed.summary.errors], ['error', ['57014']]);
  assert.deepEqual(broken.calls.find(c => c[0] === 'finish'), ['finish', 'error'], 'every run is closed');
});

test('owner tool: keys are well formed; every command uses the owner token on its route', async () => {
  const {main} = await import('./ops.mjs');
  const out = [];
  assert.equal(await main(['keys'], {}, line => out.push(line)), 0);
  const keys = JSON.parse(out[0]);
  assert.equal(Buffer.from(keys.VAPID_PUBLIC_KEY, 'base64url').length, 65);
  assert.equal(keys.OWNER_TOKEN_SHA256, sha256Hex(keys.ownerToken));
  assert.equal(keys.STATUS_TOKEN_SHA256, sha256Hex(keys.statusToken));
  assert.notEqual(keys.ownerToken, keys.statusToken);
  const seen = [];
  const fetcher = async (url, init = {}) => { seen.push([init.method || 'GET', url, init.headers?.Authorization]); return new Response('{"ok":true}', {status: 200}); };
  const env = {POOL_ALERTS_URL: 'https://br-x-poolalerts.compute.example', POOL_ALERTS_OWNER_TOKEN: OWNER};
  for (const command of ['health', 'status', 'notify', 'pause', 'resume', 'retry-failed']) assert.equal(await main([command], env, () => {}, fetcher), 0, command);
  assert.deepEqual(seen.map(s => `${s[0]} ${new URL(s[1]).pathname} ${s[2] ? 'owner' : '-'}`), ['GET /v1/health -', 'GET /v1/owner/status owner',
    'POST /v1/dispatch owner', 'POST /v1/owner/pause owner', 'POST /v1/owner/resume owner', 'POST /v1/owner/retry-failed owner']);
  await assert.rejects(main(['status'], {POOL_ALERTS_URL: 'http://example.com', POOL_ALERTS_OWNER_TOKEN: OWNER}, () => {}, fetcher), /https origin/);
  await assert.rejects(main(['status'], {POOL_ALERTS_URL: env.POOL_ALERTS_URL}, () => {}, fetcher), /OWNER_TOKEN is required/);
  await assert.rejects(main(['explode'], env, () => {}, fetcher), /Unknown command/);
});
