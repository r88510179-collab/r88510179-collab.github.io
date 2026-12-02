// Opt-in end-to-end test of the sender on a disposable PostgreSQL: the real migration on the e2e fixture schema, members
// enrolling through the browser RPCs, and the delivery cycle connected as the real pool_platform_alerts_sender role.
// Set POOL_ALERTS_TEST_PG_CLUSTER to a superuser URL of a local throwaway cluster (127.0.0.1 or localhost only); the
// database pool_e2e_alerts_sender is dropped first and last. Pushes go to an in-memory stand-in, never to the network.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash, randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import pg from 'pg';
import webpush from 'web-push';
import {createDb, runCycle} from './cycle.mjs';

const CLUSTER = process.env.POOL_ALERTS_TEST_PG_CLUSTER;
const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DB = 'pool_e2e_alerts_sender';
const ALPHA = 'b0000000-0000-4000-8000-000000000001';

test('Pool Alerts end to end on PostgreSQL: enroll, announce, deliver, expire, retry, revoke', {skip: !CLUSTER && 'set POOL_ALERTS_TEST_PG_CLUSTER'}, async () => {
  const cluster = new URL(CLUSTER);
  assert(['127.0.0.1', 'localhost', '[::1]'].includes(cluster.hostname), 'refusing a PostgreSQL host that is not this machine');
  const env = {...process.env, PGHOST: cluster.hostname, PGPORT: cluster.port || '5432', PGUSER: decodeURIComponent(cluster.username),
    PGPASSWORD: decodeURIComponent(cluster.password)};
  const psql = (database, args) => execFileSync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-d', database, ...args], {env, stdio: ['ignore', 'ignore', 'pipe']});
  psql('postgres', ['-c', `DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`, '-c', `CREATE DATABASE ${DB}`]);
  for (const file of ['tests/e2e/final-results-e2e-db-fixture.sql', 'tests/fixtures/deployed/qa-submission-paths-20261112.sql',
    'tests/fixtures/commissioner-workspace-schema.sql', 'migrations/20261127_pool_alerts.sql']) psql(DB, ['-f', path.join(appDir, file)]);

  const vapid = webpush.generateVAPIDKeys(), password = randomBytes(24).toString('base64url');
  const ownerUrl = new URL(CLUSTER); ownerUrl.pathname = `/${DB}`;
  const owner = new pg.Pool({connectionString: ownerUrl.href, max: 2});
  await owner.query(`INSERT INTO neon_auth."user" VALUES ('bob','bob@e2e.invalid',true,false),('carol','carol@e2e.invalid',true,false)`);
  await owner.query(`UPDATE pool_platform_alerts.settings SET environment='test', vapid_public_key=$1`, [vapid.publicKey]);
  await owner.query(`ALTER ROLE pool_platform_alerts_sender LOGIN PASSWORD '${password}'`);
  const senderUrl = new URL(ownerUrl.href); senderUrl.username = 'pool_platform_alerts_sender'; senderUrl.password = password;
  const senderPool = new pg.Pool({connectionString: senderUrl.href, max: 3});
  const asMember = async (uid, sql, params) => {
    const c = await owner.connect();
    try {
      await c.query('BEGIN');
      await c.query('SET LOCAL ROLE authenticated');
      await c.query("SELECT set_config('test.uid', $1, true)", [uid]);
      const result = (await c.query(sql, params)).rows[0];
      await c.query('COMMIT');
      return result;
    } catch (error) { await c.query('ROLLBACK'); throw error; } finally { c.release(); }
  };
  const endpoint = name => `https://fcm.googleapis.com/fcm/send/${name}:APA91b${'x'.repeat(40)}`;
  const key = `B${'A'.repeat(86)}`;
  try {
    const db = createDb(senderPool);
    const identity = await db.identity();
    assert.deepEqual([identity.role, identity.environment, identity.privileged, identity.vapidPublicKey], ['pool_platform_alerts_sender', 'test', false, vapid.publicKey]);
    const sent = [];
    const script = {alice: [201], bob: [410], commish_alpha: [503, 201], carol: [201]};
    const send = async device => {
      const who = /send\/([a-z_]+):/.exec(device.endpoint)[1];
      sent.push({who, payload: device.payload, urgency: device.urgency});
      return {status: script[who].shift() ?? 201};
    };
    const cycle = trigger => runCycle({db, send, trigger, sendingAllowed: true});

    assert.equal((await cycle('cron')).summary.plan[0].baseline, true, 'the first cycle records the baseline');
    for (const uid of ['alice', 'bob', 'carol', 'commish_alpha']) {
      assert.deepEqual((await asMember(uid, 'SELECT public.pool_platform_alerts_register_device($1,$2,$3) AS v', [endpoint(uid), key, 'A'.repeat(22)])).v, {enrolled: true});
    }
    await owner.query(`UPDATE pool_platform_alerts.devices SET created_at = clock_timestamp() - interval '1 hour'`);
    await asMember('commish_alpha', 'SELECT public.pool_platform_alerts_post_announcement($1,$2,$3)', [ALPHA, 'Week 12 reminder', 'Picks lock Sunday.']);

    const paused = await cycle('dispatch');
    assert.deepEqual([paused.outcome, paused.summary.paused, sent.length], ['paused', 'database', 0], 'sending starts off in the database');
    assert.deepEqual(await db.setSending(true, 'integration'), {sendingEnabled: true});

    const first = await cycle('dispatch');
    assert.deepEqual(first.summary.outcomes, {sent: 1, expired: 1, retry: 1});
    assert.deepEqual(sent.map(s => s.who).sort(), ['alice', 'bob', 'commish_alpha'], 'Alpha members only; never Beta\'s carol');
    assert.deepEqual(sent[0].payload, {v: 1, kind: 'announcement', pool: 'e2e-alpha-pickem', name: 'E2E Alpha Pickem'});
    assert(sent.every(s => s.urgency === 'high'));
    const states = Object.fromEntries((await owner.query(`SELECT d.auth_user_id, d.state, d.last_error, d.next_attempt_at > clock_timestamp() + interval '20 seconds' AS later
      FROM pool_platform_alerts.deliveries d`)).rows.map(r => [r.auth_user_id, [r.state, r.last_error, r.later]]));
    assert.deepEqual(states, {alice: ['sent', null, false], bob: ['expired', 'gone-410', false], commish_alpha: ['retry', 'server-503', true]});
    assert.equal((await owner.query(`SELECT status FROM pool_platform_alerts.devices WHERE auth_user_id='bob'`)).rows[0].status, 'expired');

    // The retry comes due, but the commissioner lost the role in the meantime: it is closed, not sent.
    await owner.query(`UPDATE pool_platform_alerts.deliveries SET next_attempt_at = clock_timestamp() WHERE state = 'retry'`);
    await owner.query(`DELETE FROM public.pool_platform_memberships WHERE auth_user_id = 'commish_alpha'`);
    const before = sent.length;
    await cycle('cron');
    assert.equal(sent.length, before, 'a revoked member is never contacted again');
    assert.deepEqual((await owner.query(`SELECT state, last_error FROM pool_platform_alerts.deliveries WHERE auth_user_id='commish_alpha'`)).rows,
      [{state: 'cancelled', last_error: 'not-a-member'}]);

    const status = await db.status();
    assert.deepEqual(status.deliveries7d, {sent: 1, expired: 1, cancelled: 1});
    assert.equal(JSON.stringify(status).includes('fcm.googleapis'), false);
    const runs = (await owner.query('SELECT trigger, outcome FROM pool_platform_alerts.runs ORDER BY id')).rows;
    assert.deepEqual(runs.map(r => `${r.trigger}:${r.outcome}`), ['cron:paused', 'dispatch:paused', 'dispatch:partial', 'cron:ok']);
    await assert.rejects(senderPool.query('SELECT count(*) FROM pool_platform_alerts.devices'), /permission denied/);
    await assert.rejects(senderPool.query('SELECT payload FROM public.pool_platform_submissions'), /permission denied/);
  } finally {
    await senderPool.end();
    await owner.query('ALTER ROLE pool_platform_alerts_sender NOLOGIN PASSWORD NULL').catch(() => {});
    await owner.end();
    psql('postgres', ['-c', `DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`]);
  }
});

// The device-test follow-up (migrations/20261128_pool_alerts_device_tests.sql) end to end: the HTTP app connected as the
// real sender role, a member testing their own phone while group sending is paused, the phone's receipt, and the
// database's limits. Then the device-check follow-up (20261129): the member asks to be checked, the owner's four checks
// (test, release, repeat, correction) through the Personal Pool's routes, the phone's receipts, and the owner's verdict.
// The JWT check itself is covered by sender.test.mjs; here a stand-in maps tokens to accounts.
test('Pool Alerts device tests and owner checks end to end on PostgreSQL: own device only, paused group sending, receipts, limits', {skip: !CLUSTER && 'set POOL_ALERTS_TEST_PG_CLUSTER'}, async () => {
  const {createApp} = await import('./app.mjs');
  const {loadConfig} = await import('./config.mjs');
  const cluster = new URL(CLUSTER);
  assert(['127.0.0.1', 'localhost', '[::1]'].includes(cluster.hostname), 'refusing a PostgreSQL host that is not this machine');
  const DBT = 'pool_e2e_alerts_device_tests';
  const env = {...process.env, PGHOST: cluster.hostname, PGPORT: cluster.port || '5432', PGUSER: decodeURIComponent(cluster.username),
    PGPASSWORD: decodeURIComponent(cluster.password)};
  const psql = (database, args) => execFileSync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-d', database, ...args], {env, stdio: ['ignore', 'ignore', 'pipe']});
  psql('postgres', ['-c', `DROP DATABASE IF EXISTS ${DBT} WITH (FORCE)`, '-c', `CREATE DATABASE ${DBT}`]);
  for (const file of ['tests/e2e/final-results-e2e-db-fixture.sql', 'tests/fixtures/deployed/qa-submission-paths-20261112.sql',
    'tests/fixtures/commissioner-workspace-schema.sql', 'migrations/20261127_pool_alerts.sql', 'migrations/20261128_pool_alerts_device_tests.sql',
    'migrations/20261129_pool_alerts_device_checks.sql']) psql(DBT, ['-f', path.join(appDir, file)]);
  const vapid = webpush.generateVAPIDKeys(), password = randomBytes(24).toString('base64url');
  const ownerUrl = new URL(CLUSTER); ownerUrl.pathname = `/${DBT}`;
  const owner = new pg.Pool({connectionString: ownerUrl.href, max: 2});
  await owner.query(`INSERT INTO neon_auth."user" VALUES ('bob','bob@e2e.invalid',true,false)`);
  await owner.query(`UPDATE pool_platform_alerts.settings SET environment='test', vapid_public_key=$1`, [vapid.publicKey]);
  await owner.query(`ALTER ROLE pool_platform_alerts_sender LOGIN PASSWORD '${password}'`);
  const senderUrl = new URL(ownerUrl.href); senderUrl.username = 'pool_platform_alerts_sender'; senderUrl.password = password;
  const senderPool = new pg.Pool({connectionString: senderUrl.href, max: 3});
  const asMember = async (uid, sql, params) => {
    const c = await owner.connect();
    try {
      await c.query('BEGIN'); await c.query('SET LOCAL ROLE authenticated'); await c.query("SELECT set_config('test.uid', $1, true)", [uid]);
      const result = (await c.query(sql, params)).rows[0]; await c.query('COMMIT'); return result;
    } catch (error) { await c.query('ROLLBACK'); throw error; } finally { c.release(); }
  };
  const endpoint = name => `https://fcm.googleapis.com/fcm/send/${name}:APA91b${'x'.repeat(40)}`;
  const ALICE_TOKEN = `alice.${'a'.repeat(30)}.signed`, BOB_TOKEN = `bob.${'b'.repeat(30)}.signed`, OWNER_TOKEN = randomBytes(32).toString('base64url');
  try {
    const cfg = loadConfig({POOL_ALERTS_ENV: 'test', POOL_ALERTS_DATABASE_URL: senderUrl.href, NEON_AUTH_URL: 'https://ep-x.neonauth.c-1.us-east-2.aws.neon.tech/neondb/auth',
      APP_ORIGINS: 'https://pools.example.test', VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, VAPID_SUBJECT: 'mailto:alerts@example.test',
      POOL_ALERTS_SENDING: 'enabled', OWNER_TOKEN_SHA256: createHash('sha256').update(OWNER_TOKEN).digest('hex')});
    const pushes = [];
    const app = createApp({cfg, db: createDb(senderPool), verifyJwt: async token => ({[ALICE_TOKEN]: {sub: 'alice'}, [BOB_TOKEN]: {sub: 'bob'}})[token] ?? null,
      send: async (device, payload) => { pushes.push({device, payload}); return {status: 201}; }});
    const post = (route, body, token) => app.fetch(new Request(`https://sender.example${route}`, {method: 'POST',
      headers: {'Content-Type': 'application/json', ...(token ? {Authorization: `Bearer ${token}`} : {})}, body: JSON.stringify(body)}));
    await asMember('alice', 'SELECT public.pool_platform_alerts_register_device($1,$2,$3) AS v', [endpoint('alice'), `B${'A'.repeat(86)}`, 'A'.repeat(22)]);
    assert.equal((await owner.query('SELECT sending_enabled FROM pool_platform_alerts.settings')).rows[0].sending_enabled, false, 'group sending is paused');

    const first = await post('/v1/test', {endpoint: endpoint('alice')}, ALICE_TOKEN);
    assert.deepEqual([first.status, await first.json()], [200, {outcome: 'accepted', status: 201}]);
    assert.equal(pushes.length, 1);
    assert.equal(pushes[0].device.endpoint, endpoint('alice'));
    const ack = pushes[0].payload.ack;
    for (const event of ['received', 'opened']) assert.equal((await post('/v1/ack', {ack, event})).status, 200);
    const row = (await owner.query('SELECT state, last_status, sent_at IS NOT NULL AS sent, received_at IS NOT NULL AS received, opened_at IS NOT NULL AS opened, ack_sha256 FROM pool_platform_alerts.tests')).rows;
    assert.deepEqual(row.map(({ack_sha256, ...r}) => r), [{state: 'sent', last_status: 201, sent: true, received: true, opened: true}]);
    assert.notEqual(row[0].ack_sha256, ack, 'the receipt value itself is never stored');

    const again = await post('/v1/test', {endpoint: endpoint('alice')}, ALICE_TOKEN);
    assert.deepEqual([again.status, await again.json()], [429, {outcome: 'rate-limited'}], 'one test a minute per device');
    const notHers = await post('/v1/test', {endpoint: endpoint('alice')}, BOB_TOKEN);
    assert.deepEqual([notHers.status, await notHers.json()], [404, {outcome: 'not-enrolled'}], 'another account cannot test her phone');
    assert.equal(pushes.length, 1, 'refusals contact no push service');

    const status = await createDb(senderPool).status();
    assert.deepEqual([status.tests7d.requested, status.tests7d.sent, status.tests7d.received, status.tests7d.opened], [1, 1, 1, 1]);
    assert.equal(JSON.stringify(status).includes('fcm.googleapis'), false);
    await assert.rejects(senderPool.query('SELECT count(*) FROM pool_platform_alerts.tests'), /permission denied/);

    // ------------------------------------------------------------------------------- the owner's device checks (20261129)
    const ownerCall = (route, body) => app.fetch(new Request(`https://sender.example${route}`, {method: body ? 'POST' : 'GET',
      headers: {Authorization: `Bearer ${OWNER_TOKEN}`, ...(body ? {'Content-Type': 'application/json'} : {})}, body: body ? JSON.stringify(body) : undefined}));
    assert.deepEqual(await (await ownerCall('/v1/owner/devices')).json(), {devices: []}, 'nobody asked yet');
    const asked = await asMember('alice', 'SELECT public.pool_platform_alerts_request_check($1, $2) AS v', [endpoint('alice'), 'android']);
    const {devices} = await (await ownerCall('/v1/owner/devices')).json();
    assert.equal(devices.length, 1);
    assert.deepEqual([devices[0].code, devices[0].platform, devices[0].pushService, devices[0].status], [asked.v.code, 'android', 'fcm', 'active'],
      'the owner sees the code her phone shows, its platform and push service');
    const before = pushes.length;
    const answers = {};
    for (const scenario of ['test', 'release', 'repeat', 'correction']) {
      const r = await ownerCall('/v1/owner/check', {subscriptionId: devices[0].id, scenario});
      answers[scenario] = [r.status, await r.json()];
      await owner.query(`UPDATE pool_platform_alerts.checks SET created_at = created_at - interval '5 seconds'`);
    }
    assert.deepEqual(Object.values(answers).map(([status, a]) => [status, a.outcome, a.status]), Array(4).fill([200, 'accepted', 201]), 'all four while group sending is paused');
    const sentChecks = pushes.slice(before).map(p => p.payload);
    assert.deepEqual(sentChecks.map(p => p.kind), ['test', 'results_final', 'results_final', 'results_corrected']);
    assert.deepEqual(Object.keys(sentChecks[0]).sort(), ['ack', 'kind', 'v'], 'a test check names nothing');
    assert.equal(sentChecks[1].pool, 'e2e-alpha-pickem', 'a release names the pool she plays in');
    assert.deepEqual({...sentChecks[2], ack: null}, {...sentChecks[1], ack: null}, 'a repeat is exactly the release');
    assert.equal(new Set(sentChecks.map(p => p.ack)).size, 4, 'each check has its own one-time value');
    // The phone shows each (the repeat replacing the release it had already shown) and its owner taps all but the repeat.
    for (const [i, p] of sentChecks.entries()) {
      assert.equal((await post('/v1/ack', {ack: p.ack, event: 'received', repeat: i === 2})).status, 200);
      if (i !== 2) assert.equal((await post('/v1/ack', {ack: p.ack, event: 'opened'})).status, 200);
    }
    const {checks} = await (await ownerCall('/v1/owner/checks')).json();
    assert.deepEqual(checks.map(c => [c.scenario, c.state, c.last_status, !!c.received_at, c.received_repeat, !!c.opened_at, c.platform, c.pushService]).reverse(), [
      ['test', 'sent', 201, true, false, true, 'android', 'fcm'], ['release', 'sent', 201, true, false, true, 'android', 'fcm'],
      ['repeat', 'sent', 201, true, true, false, 'android', 'fcm'], ['correction', 'sent', 201, true, false, true, 'android', 'fcm']]);
    assert.equal(JSON.stringify(checks).match(/fcm\.googleapis|alice|e2e-alpha/), null, 'the owner\'s list holds no endpoint, account or pool');
    const verdict = await ownerCall('/v1/owner/check-confirm', {checkId: checks[0].id, result: 'pass', note: 'auto: received and opened'});
    assert.deepEqual(await verdict.json(), {confirmed: {id: checks[0].id, received: true, opened: true}});
    const notMine = await ownerCall('/v1/owner/check', {subscriptionId: '00000000-0000-4000-8000-000000000000', scenario: 'test'});
    assert.deepEqual([notMine.status, await notMine.json()], [404, {error: 'device-not-enrolled'}], 'only a device that asked');
    await assert.rejects(senderPool.query('SELECT count(*) FROM pool_platform_alerts.checks'), /permission denied/);
    assert.equal((await owner.query('SELECT sending_enabled FROM pool_platform_alerts.settings')).rows[0].sending_enabled, false, 'group sending is still paused');
  } finally {
    await senderPool.end();
    await owner.query('ALTER ROLE pool_platform_alerts_sender NOLOGIN PASSWORD NULL').catch(() => {});
    await owner.end();
    psql('postgres', ['-c', `DROP DATABASE IF EXISTS ${DBT} WITH (FORCE)`]);
    // The sender role is cluster-wide: leave none behind for the next suite (release.spec.mjs, release-neon-owner.spec.mjs).
    psql('postgres', ['-c', 'DROP ROLE IF EXISTS pool_platform_alerts_sender']);
  }
});
